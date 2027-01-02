/**
 * What `schedule:` of a pipeline may say, and the timer a made module runs on.
 *
 * The times are read here, once, and the module gets them as data. A time that is not read is an
 * error when the pipeline is parsed, for a job that never runs says nothing by itself.
 */

/** When a pipeline runs. With `eitherDay` a day counts if its date or its weekday fits. */
export interface PipelineTimes {
  minutes: number[];
  hours: number[];
  dates: number[];
  months: number[];
  /** 0 is Sunday. */
  weekdays: number[];
  eitherDay: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const LONGEST = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const HOW =
  'Write five parts: minute, hour, day, month, weekday. "0 3 * * *" is every day at 3:00, and "manual" is only when it is started.';

/** One of the five parts as the numbers it stands for, or what is wrong with it. */
function readPart(
  written: string,
  what: string,
  least: number,
  most: number,
  names: string[] = []
): number[] | string {
  const wrong = `"${written}" is not a ${what}: it goes from ${least} to ${most}`;
  const number = (word: string) => {
    const named = names.indexOf(word.toLowerCase());
    if (named >= 0) return named + least;
    return /^\d{1,2}$/.test(word) ? Number(word) : NaN;
  };
  const found = new Set<number>();
  for (const piece of written.split(',')) {
    const [range, step, ...more] = piece.split('/');
    const every = step === undefined ? 1 : /^\d{1,2}$/.test(step) ? Number(step) : 0;
    if (more.length || every < 1) return wrong;
    // 7 is Sunday for the second time, so a star ends at 6.
    const ends =
      range === '*' ? [least, names === WEEKDAYS ? 6 : most] : range.split('-').map(number);
    if (step !== undefined && ends.length === 1) ends.push(most);
    const [from, to = from] = ends;
    if (ends.length > 2 || !(from >= least && to <= most && from <= to)) return wrong;
    if (step !== undefined && from + every > to)
      return `"${piece}" takes steps of ${every}, and from ${from} to ${to} there is no second one, so it would only mean the ${what} ${from}`;
    for (let i = from; i <= to; i += every) found.add(i);
  }
  return [...found].sort((a, b) => a - b);
}

/** The times, `'manual'` if it only runs when it is started, or why it is not read. */
export function readSchedule(
  written: unknown
): { times: PipelineTimes } | { times: 'manual' } | { error: string } {
  const no = (why: string) => ({
    error: `The schedule ${JSON.stringify(written)} is not read: ${why}`,
  });
  if (typeof written !== 'string') return no(`put it in quotes. ${HOW}`);
  if (written.trim() === 'manual') return { times: 'manual' };
  const parts = written.trim().split(/\s+/);
  if (parts.length !== 5) return no(HOW);

  const minutes = readPart(parts[0], 'minute', 0, 59);
  const hours = readPart(parts[1], 'hour', 0, 23);
  const dates = readPart(parts[2], 'day of the month', 1, 31);
  const months = readPart(parts[3], 'month', 1, 12, MONTHS);
  const weekdays = readPart(parts[4], 'weekday', 0, 7, WEEKDAYS);
  for (const part of [minutes, hours, dates, months, weekdays])
    if (typeof part === 'string') return no(`${part}. ${HOW}`);

  const times = { minutes, hours, dates, months } as PipelineTimes;
  // Sunday is 0 and 7.
  times.weekdays = [...new Set((weekdays as number[]).map((day) => day % 7))].sort();
  times.eitherDay = !parts[2].startsWith('*') && !parts[4].startsWith('*');
  if (!times.eitherDay && !times.months.some((month) => times.dates[0] <= LONGEST[month - 1]))
    return no('no month in it has that day, so it would never run.');
  return { times };
}

/** The times of a pipeline that has some. Throws on a schedule that is not read. */
export function timesOf(schedule: string | undefined): PipelineTimes | undefined {
  if (schedule === undefined) return undefined;
  const read = readSchedule(schedule);
  if ('error' in read) throw new Error(read.error);
  return read.times === 'manual' ? undefined : read.times;
}

/** The trigger for APScheduler, whose own reading of a cron text counts weekdays from Monday. */
export function triggerPython(times: PipelineTimes): string {
  const list = (from: (number | string)[], all: number) =>
    JSON.stringify(from.length === all ? '*' : from.join(','));
  const at = `minute=${list(times.minutes, 60)}, hour=${list(times.hours, 24)}, month=${list(times.months, 12)}`;
  const date = `day=${list(times.dates, 31)}`;
  const weekday = `day_of_week=${list(
    times.weekdays.map((day) => WEEKDAYS[day]),
    7
  )}`;
  return times.eitherDay
    ? `OrTrigger([CronTrigger(${at}, ${date}), CronTrigger(${at}, ${weekday})])`
    : `CronTrigger(${at}, ${date}, ${weekday})`;
}

export const TIMER_IMPORTS_JS = `import * as timerFiles from 'node:fs';
import { fileURLToPath as timerPath } from 'node:url';`;

/**
 * The timer of a made module. It keeps a record next to the module, so that a time that passed
 * while nothing ran is found at the next start, and by \`--check\` while the timer is off.
 */
export const TIMER_RUNTIME_JS = `
// Every time after \`from\`, up to \`to\`, at which the pipeline is to run, by this computer's clock.
// An hour the clock skips in spring runs when the clock has moved. An hour that comes twice in
// autumn runs once, unless the pipeline runs every hour.
function* dueTimes(times, from, to) {
  const MINUTE = 60000;
  const dayFits = (d) => {
    const date = times.dates.includes(d.getUTCDate());
    const weekday = times.weekdays.includes(d.getUTCDay());
    return times.months.includes(d.getUTCMonth() + 1) && (times.eitherDay ? date || weekday : date && weekday);
  };
  // What the clock on the wall shows, kept as if it were UTC.
  const wall = (at) => {
    const d = new Date(at);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  };
  const fits = (shown) => {
    const d = new Date(shown);
    return dayFits(d) && times.hours.includes(d.getUTCHours()) && times.minutes.includes(d.getUTCMinutes());
  };
  let at = Math.floor(from / MINUTE) * MINUTE + MINUTE;
  while (at <= to) {
    const shown = wall(at);
    const d = new Date(at);
    if (!dayFits(new Date(shown))) {
      at = Math.max(at + MINUTE, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime());
      continue;
    }
    const first = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()).getTime();
    const again = first < at;
    let due = fits(shown) && (!again || times.hours.length === 24);
    for (let skipped = shown - MINUTE; !due && skipped > wall(at - MINUTE); skipped -= MINUTE) due = fits(skipped);
    if (due) yield at;
    at += MINUTE;
  }
}

// The start of the computer and of the process with this number, for the number alone may belong to
// another program later. Only Linux tells it.
function processMark(pid) {
  try {
    const stat = timerFiles.readFileSync('/proc/' + pid + '/stat', 'utf8');
    const boot = timerFiles.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
    return boot + ' ' + stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch {
    return undefined;
  }
}

function pipelineTimer({ name, schedule, times, file, run, now = Date.now, markOf = processMark }) {
  const MINUTE = 60000;
  // A run that starts later than this is a missed one. It is reported, and not made up for.
  const LATE = 5 * MINUTE;
  const YEARS = 9 * 366 * 24 * 60 * MINUTE;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let record;
  let running;

  const pad = (n) => String(n).padStart(2, '0');
  const clock = (at) => {
    const d = new Date(at);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const tell = (due) =>
    due.length === 1 ? 'the run of ' + clock(due[0]) + ' did not happen'
    : due.length + ' runs did not happen, from ' + clock(due[0]) + ' to ' + clock(due[due.length - 1]);
  const next = (from) => dueTimes(times, from, from + YEARS).next().value;

  const write = () => {
    timerFiles.writeFileSync(file + '.new', JSON.stringify(record, null, 2) + '\\n', { mode: 0o600 });
    timerFiles.renameSync(file + '.new', file);
    timerFiles.utimesSync(file, now() / 1000, now() / 1000);
  };
  const save = () => {
    try {
      write();
    } catch (error) {
      console.error('[timer] ALERT record: ' + name + ': cannot write ' + file + ', so a missed run may not be seen: ' + error.message);
    }
  };
  const alert = (kind, message) => {
    record.problem = { kind, message, at: now() };
    record.alerts = [...record.alerts, { kind, message, at: clock(now()) }].slice(-50);
    console.error('[timer] ALERT ' + kind + ': ' + name + ': ' + message);
    save();
  };
  const read = () => {
    let text;
    try {
      text = timerFiles.readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    }
    const found = JSON.parse(text);
    if (!Number.isFinite(found?.handled) || !Number.isFinite(found.seen) || !Array.isArray(found.alerts))
      throw new Error('it is not a record of this timer');
    return found;
  };
  /**
   * Whether the timer that wrote the record still runs, or nothing if that is not known yet: then
   * look again, and give what was seen before. A timer that runs touches the file every ten seconds.
   */
  const alive = (found, before) => {
    if (!found.pid || found.pid === process.pid) return false;
    const touched = timerFiles.statSync(file).mtimeMs;
    if (Math.abs(now() - touched) > 3 * MINUTE) return false;
    try {
      process.kill(found.pid, 0);
    } catch (error) {
      if (error.code !== 'EPERM') return false;
    }
    const mark = markOf(found.pid);
    if (mark && found.mark) return mark === found.mark;
    return before?.pid === found.pid && before.touched !== touched ? true : undefined;
  };
  const lookAgain = (found, look) => {
    const before = { pid: found.pid, touched: timerFiles.statSync(file).mtimeMs };
    return new Promise((resolve) => setTimeout(resolve, 1000)).then(() => look(before));
  };
  // A clock that went back may have been right before. Once it is past a time it showed then, what
  // was counted then holds again.
  const passed = (found, at) =>
    at - found.seen > 2 * MINUTE ? (found.behind ?? []).filter((was) => at >= was.seen - 2 * MINUTE) : [];
  const countsFrom = (found, at) => Math.max(found.handled, ...passed(found, at).map((was) => was.handled));

  const begin = (due) => {
    const started = now();
    record.running = { due, started };
    save();
    console.log('[timer] ' + name + ': run of ' + clock(due) + ' started');
    const done = (good) => {
      running = undefined;
      record.running = null;
      if (good) {
        record.lastGood = { due, started, finished: now() };
        if (record.problem && record.problem.at <= started) record.problem = null;
        console.log('[timer] ' + name + ': run of ' + clock(due) + ' finished');
      }
      save();
    };
    running = Promise.resolve()
      .then(run)
      .then(
        () => done(true),
        (error) => {
          console.error(error);
          alert('failed', 'the run of ' + clock(due) + ' failed: ' + (error?.message ?? error));
          done(false);
        }
      );
  };

  const tick = () => {
    const at = now();
    if (at < record.seen - 2 * MINUTE) {
      const was = record.seen;
      record.behind = [...record.behind, { handled: record.handled, seen: was }].slice(-20);
      record.handled = Math.min(record.handled, at);
      record.seen = at;
      alert('clock', 'the clock went back from ' + clock(was) + ' to ' + clock(at) + ', so a run may come twice');
    } else {
      const was = record.seen;
      const again = passed(record, at).length > 0;
      record.handled = countsFrom(record, at);
      record.behind = record.behind.filter((was) => at < was.seen - 2 * MINUTE);
      record.seen = at;
      if (again)
        alert('clock', 'the clock went forward from ' + clock(was) + ' to ' + clock(at) + ', so runs are counted from ' + clock(record.handled) + ' again');
    }
    const due = [...dueTimes(times, record.handled, at)];
    if (due.length) {
      const last = due[due.length - 1];
      const inTime = !running && at - last <= LATE;
      const missed = inTime ? due.slice(0, -1) : due;
      record.handled = last;
      if (missed.length)
        alert(
          'missed',
          tell(missed) +
            (running ? ', because the run of ' + clock(record.running.due) + ' was still going' : ', because the timer was not running then')
        );
      if (inTime) begin(last);
    }
    try {
      timerFiles.utimesSync(file, at / 1000, at / 1000);
    } catch {
      save();
    }
    return running;
  };

  const start = (before) => {
    let found;
    let broken;
    try {
      found = read();
    } catch (error) {
      broken = error;
      timerFiles.renameSync(file, file + '.broken');
    }
    const runs = found && alive(found, before);
    if (found && runs === undefined) {
      if (!before) console.log('[timer] ' + name + ': process ' + found.pid + ' has the number of the last timer. Waiting up to three minutes to see whether it is that timer');
      return lookAgain(found, start);
    }
    if (runs)
      throw new Error('The timer of ' + name + ' already runs, as process ' + found.pid + '. A second one would run everything twice.');
    const same = found && found.schedule === schedule && found.zone === zone;
    record = {
      pipeline: name,
      schedule,
      zone,
      pid: process.pid,
      mark: markOf(process.pid),
      handled: same ? found.handled : now(),
      seen: same ? found.seen : now(),
      behind: same ? (found.behind ?? []) : [],
      running: null,
      lastGood: found?.lastGood ?? null,
      problem: found?.problem ?? null,
      alerts: found?.alerts ?? [],
    };
    // A timer that cannot keep a record would miss a run in silence, so it does not start.
    write();
    console.log('[timer] ' + name + ': "' + schedule + '" by the clock of ' + zone + ', next ' + clock(next(now())) + ', record in ' + file);
    if (broken) alert('record', 'the record could not be read (' + broken.message + '), so a run missed before now is not known');
    else if (!found) console.log('[timer] ' + name + ': no earlier record, so this is taken as the first start');
    else if (!same) console.log('[timer] ' + name + ': the schedule or the time zone changed, so it counts from now');
    if (found?.running) alert('cut-off', 'the run of ' + clock(found.running.due) + ' was cut off before it finished');
    const loop = () => {
      tick();
      setTimeout(loop, Math.min(10000, MINUTE - (now() % MINUTE) + 5));
    };
    loop();
  };

  /** What is wrong, seen from outside. Nothing if all is well. */
  const check = (before) => {
    let found;
    try {
      found = read();
    } catch (error) {
      return ['the record in ' + file + ' could not be read: ' + error.message];
    }
    if (!found) return ['the timer was never started: there is no record in ' + file];
    const runs = alive(found, before);
    if (runs === undefined) return lookAgain(found, check);
    const wrong = [];
    if (found.schedule !== schedule || found.zone !== zone)
      wrong.push('the timer was started with "' + found.schedule + '" in ' + found.zone + ', and not with "' + schedule + '" in ' + zone);
    if (!runs) wrong.push('the timer is not running');
    if (!runs && found.running) wrong.push('the run of ' + clock(found.running.due) + ' was cut off before it finished');
    const due = [...dueTimes(times, countsFrom(found, now()), now() - LATE)];
    if (due.length) wrong.push(tell(due));
    if (found.problem) wrong.push(found.problem.message);
    return wrong;
  };

  /** The module as a command: the timer, or \`--once\`, or \`--check\`. */
  const command = async (args, ready = () => {}) => {
    try {
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--state' && args[i + 1]) file = args[++i];
        else if (args[i] !== '--once' && args[i] !== '--check')
          throw new Error('"' + args[i] + '" is not known. Use --once, --check or --state FILE, or nothing to start the timer.');
      }
      if (args.includes('--check')) {
        const wrong = await check();
        for (const one of wrong) console.error('[timer] ALERT check: ' + name + ': ' + one);
        if (wrong.length) process.exitCode = 1;
        else console.log('[timer] ' + name + ': all runs happened, next ' + clock(next(now())));
      } else if (args.includes('--once')) await run();
      else {
        ready();
        await start();
      }
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  };

  return { start, tick, check, command };
}`;

/** The timer's own part of a module: what it runs, when, and where the record is. */
export function timerJs(name: string, schedule: string, times: PipelineTimes, run: string): string {
  return `const timer = pipelineTimer({
  name: ${JSON.stringify(name)},
  schedule: ${JSON.stringify(schedule.trim())},
  times: ${JSON.stringify(times)},
  file: timerPath(import.meta.url) + '.timer.json',
  run: ${run},
});`;
}
