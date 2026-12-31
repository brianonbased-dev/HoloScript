import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseArgs } from '../args';
import { hsRunExitCode, runHsFile } from '../hs/run-command';
import { formatHsTestReport, hsTestSucceeded, runHsTests } from '../hs/test-command';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(testDir, '../..');
const repoRoot = path.resolve(packageRoot, '../..');
const cliSource = path.join(packageRoot, 'src/cli.ts');
const tsxCli = path.join(repoRoot, 'node_modules/tsx/dist/cli.mjs');

interface CliResult {
  code: number | null;
  output: string;
}

function runCli(args: string[], cwd = repoRoot): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [tsxCli, cliSource, ...args],
      { cwd, timeout: 25_000 },
      (_error, stdout, stderr) => resolve({ code: child.exitCode, output: stdout + stderr })
    );
  });
}

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'hs-commands-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const write = (name: string, source: string): string => {
  const file = path.join(folder, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, source);
  return file;
};

const FUEL_RULE = `export function runtime_minutes(fuel_pct: i32): i32 {
  if (fuel_pct < 15) { return 0 }
  return fuel_pct * 2
}
`;
const BROKEN_FUEL_RULE = FUEL_RULE.replace('fuel_pct < 15', 'fuel_pct < 5');
const FUEL_CHECKS = `import { runtime_minutes } from "./fuel.hs"
export function test_low_fuel_stops(): bool { return runtime_minutes(14) == 0 }
export function test_enough_fuel_runs(): bool { return runtime_minutes(15) == 30 }
`;

describe('holoscript run on typed .hs', () => {
  it('fails loudly when nothing ran', async () => {
    const nonsense = write('nonsense.hs', 'hello there general words\n');
    const noMain = write('no-main.hs', FUEL_RULE);
    const results = await Promise.all([runCli(['run', nonsense]), runCli(['run', noMain])]);
    for (const { code, output } of results) {
      expect(code).toBe(1);
      expect(output).toContain('nothing ran');
      expect(output).not.toMatch(/success/i);
    }
    expect(results[1].output).toContain('it declares runtime_minutes');
  });

  it('fails when the general runtime knows no node in the file', async () => {
    const { code, output } = await runCli([
      'run',
      write('plain.hsplus', 'object B { geometry: "cube" }\n'),
    ]);
    expect(code).toBe(1);
    expect(output).toContain('Status: FAILED');
  });

  it('runs main and reports what it returned', async () => {
    const { code, output } = await runCli([
      'run',
      write('ok.hs', `${FUEL_RULE}function main(): i32 { return runtime_minutes(20) - 40 }`),
    ]);
    expect(output).toContain('Ran main(). It returned 0.');
    expect(code).toBe(0);
  });

  it.each([
    [0, 0],
    [3, 3],
    [256, 1],
    [-1, 255],
  ])('turns a returned %i into exit code %i', async (value, exitCode) => {
    const report = await runHsFile(write('code.hs', `function main(): i32 { return ${value} }`));
    expect(report).toMatchObject({ ran: true, value });
    expect(hsRunExitCode(report)).toBe(exitCode);
  });

  it('stops a file that never ends, and says why', async () => {
    const report = await runHsFile(
      write('spin.hs', 'function main(): i32 { while (true) { let a: i32 = 1 } return 0 }'),
      { maxSteps: 1000 }
    );
    expect(report).toMatchObject({ ran: false, reason: 'stopped after 1000 steps' });
    expect(hsRunExitCode(report)).toBe(1);
  });
});

describe('holoscript test', () => {
  it('goes red when a rule breaks, and green when it is whole', async () => {
    const file = write('fuel.test.hs', FUEL_CHECKS);
    write('fuel.hs', FUEL_RULE);
    const whole = await runHsTests(file);
    expect(whole).toMatchObject({ passed: 2, failed: 0, couldNotRun: 0 });

    write('fuel.hs', BROKEN_FUEL_RULE);
    const broken = await runHsTests(file);
    expect(broken.checks.map(({ name, verdict }) => [name, verdict])).toEqual([
      ['test_low_fuel_stops', 'failed'],
      ['test_enough_fuel_runs', 'passed'],
    ]);
    expect(hsTestSucceeded(broken)).toBe(false);
  });

  it('never shows a check it could not run as passed, and still runs the others', async () => {
    const file = write(
      'mixed.test.hs',
      `function label(): string { return "too " + "cold" }
       export function test_joins_text(): bool { return label() == "too cold" }
       export function test_plain(): bool { return true }`
    );
    const report = await runHsTests(file);
    expect(report.checks.map(({ name, verdict }) => [name, verdict])).toEqual([
      ['test_joins_text', 'could-not-run'],
      ['test_plain', 'passed'],
    ]);
    expect(hsTestSucceeded(report)).toBe(false);
  });

  it('does not count a check inside a comment', async () => {
    const file = write(
      'comments.test.hs',
      `// export function test_line(): bool { return false }
/* export function test_block(): bool { return false } */
export function test_real(): bool { return true }`
    );
    const report = await runHsTests(file);
    expect(report.checks.map(({ name }) => name)).toEqual(['test_real']);
  });

  it('fails a check that returns 256', async () => {
    const file = write('wide.test.hs', 'export function test_wide(): i32 { return 256 }');
    expect((await runHsTests(file)).checks).toEqual([
      { file, name: 'test_wide', verdict: 'failed', reason: 'returned 256; 0 passes' },
    ]);
  });

  it.each([
    ['is not exported', 'function test_x(): bool { return true }', 'not exported'],
    ['takes inputs', 'export function test_x(a: i32): bool { return true }', 'takes no inputs'],
    ['returns text', 'export function test_x(): string { return "yes" }', '`bool` or `i32`'],
    ['states no result', 'export function test_x() { return true }', '`bool` or `i32`'],
  ])('reports a check that %s', async (_what, source, reason) => {
    const report = await runHsTests(write('odd.test.hs', source));
    expect(report.checks).toHaveLength(1);
    expect(report.checks[0].verdict).toBe('could-not-run');
    expect(report.checks[0].reason).toContain(reason);
  });

  it('is not clean when there was nothing to test', async () => {
    const empty = await runHsTests(folder);
    expect(hsTestSucceeded(empty)).toBe(false);
    expect(formatHsTestReport(empty)).toContain('nothing was tested');

    const noChecks = await runHsTests(write('fuel.hs', FUEL_RULE));
    expect(noChecks).toMatchObject({ passed: 0, couldNotRun: 1 });
  });

  it('keeps the older form, a main that returns 0', async () => {
    write('good.test.hs', 'function main(): i32 { return 0 }');
    write('wide.test.hs', 'function main(): i32 { return 256 }');
    const report = await runHsTests(folder);
    expect(report.checks.map(({ verdict }) => verdict)).toEqual(['passed', 'failed']);
  });

  it('gives each check a fresh engine', async () => {
    const file = write(
      'fresh.test.hs',
      `function count(): i32 { var n: i32 = 0 n = n + 1 return n }
       export function test_first(): bool { return count() == 1 }
       export function test_second(): bool { return count() == 1 }`
    );
    expect((await runHsTests(file)).passed).toBe(2);
  });

  it('explains a file that cannot be linked', async () => {
    write('fuel.hs', FUEL_RULE.replace('export ', ''));
    const hidden = await runHsTests(write('fuel.test.hs', FUEL_CHECKS));
    expect(hidden.checks[0].reason).toContain('write `export` in front of it');

    const missing = await runHsTests(
      write(
        'gone.test.hs',
        'import { x } from "./gone.hs"\nexport function test_x(): bool { return x() }'
      )
    );
    expect(missing.checks[0].reason).toContain('imports `gone.hs`, which was not found');

    const outside = await runHsTests(
      write(
        'deep/out.test.hs',
        'import { x } from "../fuel.hs"\nexport function test_x(): bool { return x() }'
      )
    );
    expect(outside.checks[0].reason).toContain('escapes the project folder');
  });

  it.skipIf(process.platform === 'win32')('does not follow a link out of the folder', async () => {
    write('fuel.hs', FUEL_RULE);
    const file = write('inner/fuel.test.hs', FUEL_CHECKS);
    symlinkSync(path.join(folder, 'fuel.hs'), path.join(folder, 'inner/fuel.hs'));
    expect((await runHsTests(file)).checks[0].reason).toContain('points outside the folder');
  });

  it('prints named results and exits with the verdict', async () => {
    write('fuel.hs', BROKEN_FUEL_RULE);
    write('fuel.test.hs', FUEL_CHECKS);
    const [all, one] = await Promise.all([
      runCli(['test', folder]),
      runCli(['test', folder, '--filter', 'enough']),
    ]);
    expect(all.code).toBe(1);
    expect(all.output).toContain('FAILED        test_low_fuel_stops: returned false');
    expect(all.output).toContain('passed        test_enough_fuel_runs');
    expect(all.output).toContain('1 passed, 1 failed, 0 could not run');
    expect(one.code).toBe(0);
    expect(one.output).toContain('1 passed, 0 failed, 0 could not run');
  });

  it('is a command only as the first word', () => {
    expect(parseArgs(['test', 'build'])).toMatchObject({ command: 'test', input: 'build' });
    expect(parseArgs(['add', 'test'])).toMatchObject({ command: 'add', packages: ['test'] });
    expect(parseArgs(['run', 'test'])).toMatchObject({ command: 'run', input: 'test' });
  });
});

describe.skipIf(process.platform === 'win32')('the second engine', () => {
  /** A stand-in for HoloTest that gives the verdicts it is told to. */
  const engineSaying = (
    cases: Array<{ check: string; status: string; exit_code: number | null }>
  ) => {
    const report = {
      cases: cases.map(({ check, ...rest }) => ({
        name: `fuel.test.hs::${check}`,
        source: path.join(folder, 'fuel.test.hs'),
        diagnostic: null,
        ...rest,
      })),
    };
    const file = write(
      'holotest',
      `#!${process.execPath}\nconsole.log(${JSON.stringify(JSON.stringify(report))})\n`
    );
    chmodSync(file, 0o755);
    return file;
  };
  const files = () => {
    write('fuel.hs', FUEL_RULE);
    return write('fuel.test.hs', FUEL_CHECKS);
  };

  it('confirms a verdict both engines give', async () => {
    const secondEngine = engineSaying([
      { check: 'test_low_fuel_stops', status: 'passed', exit_code: 0 },
      { check: 'test_enough_fuel_runs', status: 'compile_error', exit_code: null },
    ]);
    const report = await runHsTests(files(), { secondEngine });
    expect(report.secondEngine).toMatchObject({ agreed: 1, disagreed: 0, notCovered: 1 });
    expect(hsTestSucceeded(report)).toBe(true);
  });

  it('never calls a check passed when the engines disagree', async () => {
    const secondEngine = engineSaying([
      { check: 'test_low_fuel_stops', status: 'failed', exit_code: 1 },
      { check: 'test_enough_fuel_runs', status: 'passed', exit_code: 0 },
    ]);
    const report = await runHsTests(files(), { secondEngine });
    expect(report.checks[0]).toMatchObject({ verdict: 'could-not-run' });
    expect(report.checks[0].reason).toContain('portable says passed, native says failed');
    expect(hsTestSucceeded(report)).toBe(false);
  });

  it('is not clean when the engine that was asked for does not answer', async () => {
    const report = await runHsTests(files(), { secondEngine: path.join(folder, 'missing') });
    expect(report.secondEngine?.error).toContain('did not start');
    expect(hsTestSucceeded(report)).toBe(false);
  });
});

describe('holoscript parse on .hs', () => {
  const parse = (file: string) => runCli(['parse', file]);

  it('refuses what the defining reader refuses', async () => {
    const wrongType = write('bad.hs', 'function f(): i32 { return "text" }');
    const { code, output } = await parse(wrongType);
    expect(code).toBe(1);
    expect(output).toContain('HS-TYPE-RETURN-001');
  });

  it('accepts what the defining reader accepts', async () => {
    const { code, output } = await parse('examples/native/aggregate-reborrow-exit-five.hs');
    expect(output).toContain('Validation successful');
    expect(code).toBe(0);
  });

  it('answers on a file that used to hang', async () => {
    // `runCli` stops a hung command and reports no exit code. Most of the time here is compiling
    // the CLI from source; the installed command answers in well under a second.
    const { code } = await parse('packages/cli/src/__tests__/fixtures/scene-that-hung.hs');
    expect(code).not.toBeNull();
  });
});

describe('the examples that decide', () => {
  // Worked out by hand from the case that each file's `main` describes.
  it.each([
    ['novel-use-cases/01-quantum-materials-arena', 2],
    ['novel-use-cases/02-scifi-future-vision', 1],
    ['novel-use-cases/03-water-scarcity-swarm', 2],
    ['novel-use-cases/04-ethical-ai-sandbox', 2],
    ['novel-use-cases/05-robot-training-metaverse', 2],
    ['novel-use-cases/06-neurodiverse-therapy', 4],
    ['novel-use-cases/07-wildfire-response-swarm', 3],
    ['novel-use-cases/08-healthspan-twin', 2],
    ['novel-use-cases/09-scifi-cocreation-metaverse', 1],
    ['novel-use-cases/10-urban-planning-governance', 3],
    ['novel-use-cases/11-sensory-therapy-worlds', 1],
    ['novel-use-cases/12-heritage-revival-museum', 1],
    ['novel-use-cases/13-disaster-robotics-swarm', 80],
    ['language-reference/comparison-01-simple-scene', 1],
    ['language-reference/comparison-02-interactive-game', 10],
    ['three-format-showcase/smart-gallery', 60],
  ])('%s answers %i', async (name, answer) => {
    const result = await runHsFile(path.join(repoRoot, `examples/${name}.hs`));
    expect(result).toMatchObject({ value: answer });
  });
});
