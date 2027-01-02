/**
 * `schedule:` of a pipeline: what it may say, when it is due, and that a run that was missed,
 * failed or cut off is told. The timer is the one in a made module, on a clock the test sets.
 */
import { spawn, spawnSync } from 'node:child_process';
import * as timerFiles from 'node:fs';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compilePipelineSourceToNode,
  compilePipelineSourceToPython,
} from '../../compiler/PipelineNodeCompiler';
import { checkPipeline } from '../../validation/PipelineCheck';
import { compilePipelineSourceToNode as compileWithParserTarget } from '../PipelineCompiler';
import { parsePipeline } from '../PipelineParser';
import { readSchedule, TIMER_RUNTIME_JS, timesOf, type PipelineTimes } from '../PipelineSchedule';

const pipeline = (schedule: string, path = 'in.json') => `pipeline "Job" {
  ${schedule}
  source In {
    type: "filesystem"
    path: ${JSON.stringify(path)}
    format: "json"
  }
  transform T {
    a -> a
  }
  sink Out {
    type: "stdout"
  }
}`;

interface Timer {
  start(): Promise<void> | undefined;
  tick(): Promise<void> | undefined;
  check(): string[] | Promise<string[]>;
}
const { dueTimes, pipelineTimer } = new Function(
  'timerFiles',
  `${TIMER_RUNTIME_JS}\nreturn { dueTimes, pipelineTimer };`
)(timerFiles) as {
  dueTimes(times: PipelineTimes, from: number, to: number): Iterable<number>;
  pipelineTimer(options: Record<string, unknown>): Timer;
};

const at = (text: string) => new Date(text).getTime();
const MINUTE = 60_000;

let dir: string;
let said: string[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pipeline-timer-'));
  said = [];
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  vi.spyOn(console, 'error').mockImplementation((line) => void said.push(String(line)));
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('what a schedule may say', () => {
  it.each([
    ['0 3 * * *', { minutes: [0], hours: [3] }],
    ['*/20 9-11 * * *', { minutes: [0, 20, 40], hours: [9, 10, 11] }],
    ['5,1-2 0 1 jan MON', { minutes: [1, 2, 5], months: [1], weekdays: [1], eitherDay: true }],
    ['0 0 * * 7', { weekdays: [0], eitherDay: false }],
    ['0 0 * * 5-7', { weekdays: [0, 5, 6] }],
    ['10/25 0 * * *', { minutes: [10, 35] }],
    ['*/59 0 * * 5/2', { minutes: [0, 59], weekdays: [0, 5] }],
    ['0 0 29 2 *', { dates: [29], months: [2] }],
  ])('reads %s', (text, times) => {
    expect(readSchedule(text)).toMatchObject({ times });
  });

  it.each([
    '61 * * * *',
    '0 24 * * *',
    '0 0 0 * *',
    '0 0 * 13 *',
    '0 0 * * 8',
    '*/0 * * * *',
    '*/90 * * * *',
    '0 */36 * * *',
    '0 */24 * * *',
    '0 0 * * */7',
    '50/15 * * * *',
    '5-1 * * * *',
    '1-2-3 * * * *',
    '*/5/2 * * * *',
    '1, * * * *',
    '-5 * * * *',
    '0 3 * *',
    '0 0 3 * * *',
    '0 0 31 2 *',
    '0 0 30 feb *',
    '@daily',
    'nonsense',
    '',
  ])('refuses "%s" in both compilers, in Python and in the check', (text) => {
    const source = pipeline(`schedule: "${text}"`);
    for (const made of [
      compilePipelineSourceToNode(source),
      compilePipelineSourceToPython(source),
      compileWithParserTarget(source),
    ]) {
      expect(made.success).toBe(false);
      expect(made.errors?.join()).toContain('schedule');
    }
    expect(checkPipeline(source)).toContainEqual(
      expect.objectContaining({ severity: 'error', line: 2 })
    );
  });

  it('says what a step that is too large would have meant', () => {
    expect(readSchedule('0 */36 * * *')).toMatchObject({
      error: expect.stringContaining('it would only mean the hour 0'),
    });
  });

  it('refuses a schedule that is no text, where it was passed over', () => {
    expect(parsePipeline(pipeline('schedule: 5')).errors[0]?.message).toContain('put it in quotes');
  });
});

describe('when it is due', () => {
  const due = (text: string, from: string, to: string) =>
    [...dueTimes(timesOf(text)!, at(from), at(to))].map((time) => {
      const d = new Date(time);
      return `${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;
    });

  it('counts after the start and up to the end', () => {
    expect(due('0 3 * * *', '2027-01-01T03:00', '2027-01-03T03:00')).toEqual([
      '1-2 3:0',
      '1-3 3:0',
    ]);
  });
  it('takes either day if both are given, and both if one is a star', () => {
    // The 4th of January 2027 is a Monday.
    expect(due('0 0 6 * mon', '2027-01-01T00:00', '2027-01-12T00:00')).toEqual([
      '1-4 0:0',
      '1-6 0:0',
      '1-11 0:0',
    ]);
    expect(due('0 0 */2 * mon', '2027-01-01T00:00', '2027-01-12T00:00')).toEqual(['1-11 0:0']);
  });
  it('finds a leap day years ahead', () => {
    expect(due('0 0 29 2 *', '2027-01-01T00:00', '2029-01-01T00:00')).toEqual(['2-29 0:0']);
  });

  it('runs once on the days the clock is changed', () => {
    const script = join(dir, 'due.mjs');
    writeFileSync(
      script,
      `${TIMER_RUNTIME_JS}
const [times, from, to] = JSON.parse(process.argv[2]);
console.log(JSON.stringify([...dueTimes(times, Date.parse(from), Date.parse(to))].map((t) => new Date(t).toISOString())));`
    );
    const inNewYork = (text: string, from: string, to: string) =>
      JSON.parse(
        spawnSync(process.execPath, [script, JSON.stringify([timesOf(text), from, to])], {
          env: { ...process.env, TZ: 'America/New_York' },
          encoding: 'utf8',
        }).stdout
      );
    // 2:30 is not there on March 14: the clock goes from 1:59 to 3:00, which is 7:00 in UTC.
    const spring = ['2027-03-14T05:00:00Z', '2027-03-15T04:00:00Z'] as const;
    expect(inNewYork('30 2 * * *', ...spring)).toEqual(['2027-03-14T07:00:00.000Z']);
    // 1:30 is there twice on November 7, at 5:30 and 6:30 in UTC.
    const autumn = ['2027-11-07T04:00:00Z', '2027-11-08T05:00:00Z'] as const;
    expect(inNewYork('30 1 * * *', ...autumn)).toEqual(['2027-11-07T05:30:00.000Z']);
    expect(inNewYork('0 * * * *', ...autumn)).toHaveLength(25);
  });
});

describe('the timer', () => {
  let clock: number;
  let runs: number;
  let work: () => unknown;
  /** What this computer tells of a process besides its number. */
  let marks: Record<number, string>;
  const file = () => join(dir, 'job.timer.json');
  const record = () => JSON.parse(readFileSync(file(), 'utf8'));
  const timer = (schedule = '0 3 * * *') =>
    pipelineTimer({
      name: 'Job',
      schedule,
      times: timesOf(schedule),
      file: file(),
      now: () => clock,
      markOf: (pid: number) => marks[pid],
      run: () => {
        runs++;
        return work();
      },
    });
  const alerts = () => said.filter((line) => line.includes('ALERT'));

  beforeEach(() => {
    clock = at('2027-01-01T02:59:30');
    runs = 0;
    work = () => {};
    marks = { [process.pid]: 'this', [process.ppid]: 'other' };
  });
  /** The record as the timer in another process would have left it. */
  const writtenBy = (mark?: string) => {
    writeFileSync(file(), JSON.stringify({ ...record(), pid: process.ppid, mark }));
    timerFiles.utimesSync(file(), clock / 1000, clock / 1000);
  };

  it('runs at its time, once, and not at the start', async () => {
    const job = timer();
    job.start();
    expect(runs).toBe(0);
    clock = at('2027-01-01T03:00:01');
    await job.tick();
    await job.tick();
    clock += MINUTE;
    await job.tick();
    expect(runs).toBe(1);
    expect(alerts()).toEqual([]);
    expect(record()).toMatchObject({ problem: null, running: null });
    expect(record().lastGood.due).toBe(at('2027-01-01T03:00'));
  });

  it('tells of runs missed while it was off, does not make up for them, and says so until one is good', async () => {
    timer().start();
    clock = at('2027-01-03T12:00');
    const job = timer();
    job.start();
    expect(runs).toBe(0);
    expect(alerts().join()).toContain(
      '3 runs did not happen, from 2027-01-01 03:00 to 2027-01-03 03:00'
    );
    expect(record().problem.kind).toBe('missed');
    clock = at('2027-01-04T03:00');
    await job.tick();
    expect(runs).toBe(1);
    expect(record().problem).toBeNull();
    expect(record().alerts).toHaveLength(1);
  });

  it('tells of runs missed while the computer slept, and runs the one that is due now', async () => {
    const job = timer('*/10 * * * *');
    job.start();
    clock = at('2027-01-01T03:31');
    await job.tick();
    expect(runs).toBe(1);
    expect(alerts().join()).toContain(
      '3 runs did not happen, from 2027-01-01 03:00 to 2027-01-01 03:20'
    );
  });

  it('takes a run that would start more than five minutes late for missed', async () => {
    const job = timer();
    job.start();
    clock = at('2027-01-01T03:05:01');
    await job.tick();
    expect(runs).toBe(0);
    expect(alerts().join()).toContain('the run of 2027-01-01 03:00 did not happen');
  });

  it('tells of a failed run, and runs the next one', async () => {
    work = () => Promise.reject(new Error('disk is full'));
    const job = timer();
    job.start();
    clock = at('2027-01-01T03:00');
    await job.tick();
    expect(alerts().join()).toContain('the run of 2027-01-01 03:00 failed: disk is full');
    expect(record().problem.kind).toBe('failed');
    expect(record().lastGood).toBeNull();
    work = () => {};
    clock = at('2027-01-02T03:00');
    await job.tick();
    expect(runs).toBe(2);
    expect(record().problem).toBeNull();
  });

  it('does not start a run while the last still goes, and tells of it', async () => {
    let finish = () => {};
    work = () => new Promise<void>((resolve) => (finish = resolve));
    const job = timer('* * * * *');
    job.start();
    clock = at('2027-01-01T03:00');
    const first = job.tick();
    await Promise.resolve();
    clock += MINUTE;
    void job.tick();
    expect(runs).toBe(1);
    expect(alerts().join()).toContain('the run of 2027-01-01 03:00 was still going');
    finish();
    await first;
    // The run that went on did not put right the one it stood in the way of.
    expect(record().problem.kind).toBe('missed');
    clock += MINUTE;
    void job.tick();
    await Promise.resolve();
    expect(runs).toBe(2);
  });

  it('tells of a run that was cut off', async () => {
    work = () => new Promise(() => {});
    const job = timer();
    job.start();
    clock = at('2027-01-01T03:00');
    void job.tick();
    await Promise.resolve();
    clock += MINUTE;
    expect((timer().check() as string[]).join()).toContain('was cut off');
    timer().start();
    expect(alerts().join()).toContain('the run of 2027-01-01 03:00 was cut off');
    expect(runs).toBe(1);
  });

  it('goes on after the clock went back, and tells of it', async () => {
    const job = timer();
    job.start();
    clock = at('2027-01-05T12:00');
    await job.tick();
    clock = at('2027-01-02T02:59');
    await job.tick();
    expect(alerts().join()).toContain('the clock went back');
    clock = at('2027-01-02T03:00');
    await job.tick();
    expect(runs).toBe(1);
  });

  it('tells of a record that cannot be read, and keeps it', () => {
    for (const broken of ['{ "handled": 12', '{}', 'null']) {
      writeFileSync(file(), broken);
      said = [];
      expect((timer().check() as string[]).join()).toContain('could not be read');
      timer().start();
      expect(alerts().join()).toContain('the record could not be read');
      expect(readFileSync(`${file()}.broken`, 'utf8')).toBe(broken);
    }
  });

  it('does not start if it cannot keep a record, and tells of it later', async () => {
    const nowhere = pipelineTimer({
      name: 'Job',
      schedule: '0 3 * * *',
      times: timesOf('0 3 * * *'),
      file: join(dir, 'gone', 'job.json'),
      run: () => {},
    });
    expect(() => nowhere.start()).toThrow('ENOENT');
    const job = timer();
    job.start();
    rmSync(dir, { recursive: true });
    clock = at('2027-01-01T03:00');
    await job.tick();
    expect(runs).toBe(1);
    expect(alerts().join()).toContain('cannot write');
  });

  it('does not start beside one that runs', () => {
    timer().start();
    writtenBy('other');
    expect(() => timer().start()).toThrow('already runs');
    clock += 10 * MINUTE;
    expect(() => timer().start()).not.toThrow();
  });

  it('starts at once if the number of the last timer belongs to another program now', () => {
    timer().start();
    writtenBy('before the restart');
    expect(timer().check()).toEqual(['the timer is not running']);
    timer().start();
    expect(record().pid).toBe(process.pid);
    expect(record().mark).toBe('this');
  });

  describe('where a process has nothing but its number', () => {
    beforeEach(() => {
      timer().start();
      vi.clearAllTimers();
      marks = {};
      writtenBy();
    });
    const seconds = async (count: number, touch: boolean) => {
      for (let i = 1; i <= count; i++) {
        clock += 1000;
        if (touch && i % 10 === 0) timerFiles.utimesSync(file(), clock / 1000, clock / 1000);
        await vi.advanceTimersByTimeAsync(1000);
      }
    };

    it('waits, and starts if the record is not touched', async () => {
      const started = timer().start();
      const checked = timer().check();
      await seconds(170, false);
      expect(record().pid).toBe(process.ppid);
      await seconds(12, false);
      await started;
      expect(record().pid).toBe(process.pid);
      expect(await checked).toEqual(['the timer is not running']);
    });
    it('does not start if it is', async () => {
      const started = expect(timer().start()).rejects.toThrow('already runs');
      const checked = timer().check();
      await seconds(12, true);
      await started;
      expect(await checked).toEqual([]);
      expect(record().pid).toBe(process.ppid);
    });
  });

  it('does not take runs for missed that happened before the clock went back', async () => {
    const job = timer();
    job.start();
    for (const day of ['01', '02', '03']) {
      clock = at(`2027-01-${day}T03:00`);
      await job.tick();
    }
    expect(alerts()).toEqual([]);
    clock = at('2026-12-04T12:00');
    await job.tick();
    // A restart while the clock is wrong does not lose it, and neither does a second time back.
    timer().start();
    clock = at('2026-12-01T12:00');
    const again = timer();
    again.start();
    said = [];
    clock = at('2027-01-03T12:00');
    writtenBy('other');
    expect(timer().check()).toEqual([expect.stringContaining('the clock went back')]);
    await again.tick();
    expect(alerts()).toEqual([expect.stringContaining('the clock went forward')]);
    expect(record().behind).toEqual([]);
    clock = at('2027-01-05T12:00');
    await again.tick();
    expect(alerts().join()).toContain(
      '2 runs did not happen, from 2027-01-04 03:00 to 2027-01-05 03:00'
    );
  });

  it('still tells of missed runs if it was the later time that was wrong', async () => {
    const job = timer();
    clock = at('2027-06-01T12:00');
    job.start();
    clock = at('2027-01-01T12:00');
    await job.tick();
    said = [];
    clock = at('2027-01-03T12:00');
    await job.tick();
    expect(alerts().join()).toContain('2 runs did not happen');
  });

  it('counts from now if the schedule is changed', () => {
    timer().start();
    clock = at('2027-01-03T12:00');
    timer('0 4 * * *').start();
    expect(alerts()).toEqual([]);
  });

  describe('looked at from outside', () => {
    const running = () => writtenBy('other');
    it('is well while it runs', () => {
      timer().start();
      running();
      expect(timer().check()).toEqual([]);
    });
    it('is not if it was never started, is off, has missed a run, or has another schedule', () => {
      expect((timer().check() as string[]).join()).toContain('never started');
      timer().start();
      running();
      expect((timer('0 4 * * *').check() as string[]).join()).toContain(
        'was started with "0 3 * * *"'
      );
      clock += 4 * MINUTE;
      expect(timer().check()).toEqual(['the timer is not running']);
      clock = at('2027-01-01T03:06');
      expect((timer().check() as string[]).join()).toContain(
        'the run of 2027-01-01 03:00 did not happen'
      );
    });
    it('is not after a run that failed', async () => {
      work = () => Promise.reject(new Error('no'));
      const job = timer();
      job.start();
      clock = at('2027-01-01T03:00');
      await job.tick();
      running();
      expect(timer().check()).toEqual(['the run of 2027-01-01 03:00 failed: no']);
    });
  });
});

describe('a made module', () => {
  const make = (source: string, name = 'job.mjs', compile = compilePipelineSourceToNode) => {
    const made = compile(source);
    expect(made.errors ?? []).toEqual([]);
    writeFileSync(join(dir, name), made.code!);
    writeFileSync(join(dir, 'in.json'), '[{"a":"ran"}]');
    return join(dir, name);
  };
  const node = (args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, args, {
      cwd: dir,
      encoding: 'utf8',
      timeout: 40_000,
    });
    return { status, stdout, stderr };
  };

  it.each([
    ['the compiler', compilePipelineSourceToNode],
    ['the parser target', compileWithParserTarget as typeof compilePipelineSourceToNode],
  ])(
    'from %s keeps time by itself, runs once with --once, and is checked',
    async (_name, compile) => {
      // The parser target reads a folder and not a file, so this takes a list.
      const source = pipeline('schedule: "0 3 * * *"').replace(
        /source In \{[^}]*\}/,
        'source In {\n    type: "list"\n    items: [{ a: "ran" }]\n  }'
      );
      const file = make(source, 'job.mjs', compile);
      expect(readFileSync(file, 'utf8')).not.toContain('node-cron');
      const once = node([file, '--once']);
      expect(once.status).toBe(0);
      expect(once.stdout).toContain('ran');
      expect(node([file, '--check'])).toMatchObject({
        status: 1,
        stderr: expect.stringContaining('never started'),
      });
      expect(node([file, '--chekc'])).toMatchObject({
        status: 1,
        stderr: expect.stringContaining('"--chekc" is not known'),
      });

      const timer = spawn(process.execPath, [file], { cwd: dir });
      try {
        let out = '';
        await new Promise<void>((resolve, reject) => {
          timer.stdout.on('data', (data) => (out += data).includes('first start') && resolve());
          timer.on('exit', () => reject(new Error(`it stopped: ${out}`)));
        });
        expect(out).not.toContain('ran');
        expect(node([file, '--check'])).toMatchObject({ status: 0 });
        expect(node([file])).toMatchObject({
          status: 1,
          stderr: expect.stringContaining('already runs'),
        });
      } finally {
        timer.removeAllListeners('exit');
        await new Promise((resolve) => timer.on('exit', resolve) && timer.kill());
      }
      expect(node([file, '--check'])).toMatchObject({
        status: 1,
        stderr: expect.stringContaining('the timer is not running'),
      });
    },
    180_000
  );

  it('starts after a restart though another program has the number it had', async () => {
    const file = make(pipeline('schedule: "0 3 * * *"'));
    const first = spawn(process.execPath, [file], { cwd: dir });
    await new Promise<void>((resolve) =>
      first.stdout.on('data', (data) => String(data).includes('first start') && resolve())
    );
    await new Promise((resolve) => first.on('exit', resolve) && first.kill());
    // This test itself is a live process, and no timer.
    const record = JSON.parse(readFileSync(`${file}.timer.json`, 'utf8'));
    writeFileSync(`${file}.timer.json`, JSON.stringify({ ...record, pid: process.pid }));
    const second = spawn(process.execPath, [file], { cwd: dir });
    let out = '';
    await new Promise<void>((resolve, reject) => {
      second.stdout.on('data', (data) => (out += data).includes(', next ') && resolve());
      second.on('exit', () => reject(new Error(`it stopped: ${out}`)));
    });
    second.removeAllListeners('exit');
    await new Promise((resolve) => second.on('exit', resolve) && second.kill());
  }, 240_000);

  it('fails with --once if the run fails', () => {
    const file = make(pipeline('schedule: "0 3 * * *"', 'not-there.json'));
    expect(node([file, '--once']).status).toBe(1);
  });

  it('does not start if it may not read what it needs, and not only at night', () => {
    const file = make(pipeline('schedule: "0 3 * * *"', '${env.NOT_ALLOWED}'));
    expect(node([file])).toMatchObject({
      status: 1,
      stderr: expect.stringContaining('--allow-env NOT_ALLOWED'),
    });
    expect(existsSync(`${file}.timer.json`)).toBe(false);
  });

  it.each(['', 'schedule: "manual"'])('runs once and ends with %j, by a link too', (schedule) => {
    const file = make(pipeline(schedule), 'a job.mjs');
    symlinkSync(file, join(dir, 'link.mjs'));
    for (const path of [file, join(dir, 'link.mjs')])
      expect(node([path])).toMatchObject({ status: 0, stdout: expect.stringContaining('ran') });
    expect(readFileSync(file, 'utf8')).not.toContain('pipelineTimer');
  });

  it('in Python has the same days, and runs once if it is manual', () => {
    const python = (schedule: string) =>
      compilePipelineSourceToPython(pipeline(`schedule: "${schedule}"`)).code;
    expect(python('0 3 * * 1-5')).toContain(
      'CronTrigger(minute="0", hour="3", month="*", day="*", day_of_week="mon,tue,wed,thu,fri")'
    );
    expect(python('0 3 1 * 0')).toContain(
      'OrTrigger([CronTrigger(minute="0", hour="3", month="*", day="1"), CronTrigger(minute="0", hour="3", month="*", day_of_week="sun")])'
    );
    expect(python('manual')).toContain('    await run_pipeline()\n');
  });
});
