/**
 * `holoscript test`: find the checks in `.test.hs` files, run each one, and name its result.
 *
 * A check is an exported `test_*` function with no inputs that returns `bool` (true passes) or
 * `i32` (0 passes). Every check ends in exactly one of three ways, and one that could not run is
 * never counted as a pass.
 */

import * as fs from 'fs';
import * as path from 'path';

import {
  describeSkipped,
  HsFileError,
  openHsFile,
  runHsProgram,
  type HsFile,
  type HsFunction,
} from './engine';
import { askHoloTest, findHoloTest } from './second-engine';

export type HsVerdict = 'passed' | 'failed' | 'could-not-run';

export interface HsCheckResult {
  file: string;
  /** The check's function name, or `null` when the whole file could not run. */
  name: string | null;
  verdict: HsVerdict;
  reason?: string;
}

export interface HsTestReport {
  schema: 'holoscript.hs-test.v1';
  files: string[];
  checks: HsCheckResult[];
  skipped: Array<{ file: string; part: string }>;
  passed: number;
  failed: number;
  couldNotRun: number;
  /** Present when the native engine was asked too. */
  secondEngine?: HsSecondEngineReport;
}

export interface HsSecondEngineReport {
  path: string;
  /** Checks both engines judged, with the same verdict. */
  agreed: number;
  /** Checks both engines judged differently. Each one is reported as could not run. */
  disagreed: number;
  /** Checks only the portable engine could judge. */
  notCovered: number;
  /** Why the second engine as a whole gave no answer. */
  error?: string;
}

export interface HsTestOptions {
  filter?: string;
  json?: boolean;
  maxSteps?: number;
  /** Path to HoloTest. Without it, one that is installed is used. */
  secondEngine?: string;
}

export const HS_TEST_SUFFIX = '.test.hs';

/** `.test.hs` files under `root`, in a stable order. A file named directly is taken as it is. */
export function findHsTestFiles(root: string): string[] {
  if (fs.statSync(root).isFile()) return [root];
  const found: string[] = [];
  const visit = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const target = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) visit(target);
      } else if (entry.isFile() && entry.name.endsWith(HS_TEST_SUFFIX)) {
        found.push(target);
      }
    }
  };
  visit(root);
  return found.sort();
}

const RETURNS_VERDICT = new Set(['bool', 'Boolean', 'i32']);

/** Why a function named like a check is not one, or `null` when it is. */
function whyNotACheck(candidate: HsFunction): string | null {
  if (candidate.params > 0) return 'a check takes no inputs';
  if (!candidate.returnType || !RETURNS_VERDICT.has(candidate.returnType)) {
    return 'a check must say it returns `bool` or `i32`';
  }
  if (!candidate.exported) return 'it is not exported; write `export function`';
  return null;
}

function selectChecks(file: string, source: HsFile): { names: string[]; refused: HsCheckResult[] } {
  const names: string[] = [];
  const refused: HsCheckResult[] = [];
  for (const candidate of source.functions) {
    if (!candidate.name.startsWith('test_')) continue;
    const reason = whyNotACheck(candidate);
    if (reason === null) names.push(candidate.name);
    // A private function with inputs is a helper, not a check that someone expects to run.
    else if (candidate.exported || candidate.params === 0) {
      refused.push({ file, name: candidate.name, verdict: 'could-not-run', reason });
    }
  }
  // The older form: a `.test.hs` file whose `main` returns 0 when everything holds.
  if (names.length === 0 && refused.length === 0 && file.endsWith(HS_TEST_SUFFIX)) {
    const main = source.functions.find((candidate) => candidate.name === 'main');
    if (main && main.params === 0 && main.returnType === 'i32') names.push('main');
  }
  return { names, refused };
}

/** Turn what a check returned into a verdict. Only an exact `true` or an exact `0` passes. */
export function judgeHsCheck(
  returnType: string,
  value: unknown
): Omit<HsCheckResult, 'file' | 'name'> {
  if (returnType === 'i32') {
    if (typeof value !== 'number') {
      return {
        verdict: 'could-not-run',
        reason: `returned ${JSON.stringify(value)}, not a number`,
      };
    }
    return value === 0
      ? { verdict: 'passed' }
      : { verdict: 'failed', reason: `returned ${value}; 0 passes` };
  }
  if (typeof value !== 'boolean') {
    return {
      verdict: 'could-not-run',
      reason: `returned ${JSON.stringify(value)}, not true or false`,
    };
  }
  return value ? { verdict: 'passed' } : { verdict: 'failed', reason: 'returned false' };
}

async function testFile(file: string, options: HsTestOptions, report: HsTestReport): Promise<void> {
  let source: HsFile;
  try {
    source = await openHsFile(file);
  } catch (error) {
    if (!(error instanceof HsFileError)) throw error;
    report.checks.push({ file, name: null, verdict: 'could-not-run', reason: error.describe() });
    return;
  }
  for (const part of source.skipped) {
    const where =
      part.path === path.basename(file) ? file : path.join(path.dirname(file), part.path);
    report.skipped.push({ file: where, part: describeSkipped(part) });
  }

  const { names, refused } = selectChecks(file, source);
  if (names.length === 0 && refused.length === 0) {
    report.checks.push({
      file,
      name: null,
      verdict: 'could-not-run',
      reason: 'the file has no checks; a check is `export function test_name(): bool`',
    });
    return;
  }
  const wanted = (name: string): boolean => !options.filter || name.includes(options.filter);
  report.checks.push(...refused.filter((check) => wanted(check.name ?? '')));
  for (const program of source.compile(names.filter(wanted))) {
    const check = { file, name: program.function };
    if (!program.bytecode) {
      report.checks.push({ ...check, verdict: 'could-not-run', reason: program.error.message });
      continue;
    }
    const outcome = await runHsProgram(program.bytecode, options.maxSteps);
    if (outcome.status === 'stopped') {
      report.checks.push({ ...check, verdict: 'could-not-run', reason: outcome.reason });
      continue;
    }
    const returnType =
      source.functions.find((candidate) => candidate.name === program.function)?.returnType ?? '';
    report.checks.push({ ...check, ...judgeHsCheck(returnType, outcome.value) });
  }
}

export async function runHsTests(root: string, options: HsTestOptions = {}): Promise<HsTestReport> {
  const report: HsTestReport = {
    schema: 'holoscript.hs-test.v1',
    files: findHsTestFiles(root),
    checks: [],
    skipped: [],
    passed: 0,
    failed: 0,
    couldNotRun: 0,
  };
  for (const file of report.files) await testFile(file, options, report);
  const holotest = findHoloTest(options.secondEngine);
  if (holotest) report.secondEngine = askSecondEngine(holotest, report);
  const count = (verdict: HsVerdict): number =>
    report.checks.filter((check) => check.verdict === verdict).length;
  report.passed = count('passed');
  report.failed = count('failed');
  report.couldNotRun = count('could-not-run');
  return report;
}

/**
 * Ask the native engine about every check. Where both engines have an answer and the answers
 * differ, one of them is wrong, so the check has no verdict that can be trusted.
 */
function askSecondEngine(holotest: string, report: HsTestReport): HsSecondEngineReport {
  const second: HsSecondEngineReport = { path: holotest, agreed: 0, disagreed: 0, notCovered: 0 };
  for (const file of report.files) {
    const checks = report.checks.filter((check) => check.file === file && check.name !== null);
    if (checks.length === 0) continue;
    let opinions: ReturnType<typeof askHoloTest>;
    try {
      opinions = askHoloTest(holotest, file);
    } catch (error) {
      return { ...second, error: error instanceof Error ? error.message : String(error) };
    }
    for (const check of checks) {
      const native = opinions.get(check.name ?? '');
      if (check.verdict === 'could-not-run') {
        if (native && native.verdict !== 'could-not-run') {
          check.reason = `${check.reason} (the native engine ran it: ${native.verdict})`;
        }
      } else if (!native || native.verdict === 'could-not-run') {
        second.notCovered += 1;
      } else if (native.verdict === check.verdict) {
        second.agreed += 1;
      } else {
        second.disagreed += 1;
        check.reason = `the two engines disagree: portable says ${check.verdict}, native says ${native.verdict}`;
        check.verdict = 'could-not-run';
      }
    }
  }
  return second;
}

/** Clean only when at least one check ran, every check passed, and no engine asked was silent. */
export function hsTestSucceeded(report: HsTestReport): boolean {
  return (
    report.passed > 0 &&
    report.failed === 0 &&
    report.couldNotRun === 0 &&
    !report.secondEngine?.error
  );
}

const LABELS: Record<HsVerdict, string> = {
  passed: 'passed       ',
  failed: 'FAILED       ',
  'could-not-run': 'COULD NOT RUN',
};

export function formatHsTestReport(report: HsTestReport): string {
  const lines: string[] = [];
  const show = (file: string): string => path.relative(process.cwd(), file) || file;
  for (const file of report.files) {
    const checks = report.checks.filter((check) => check.file === file);
    if (checks.length === 0) continue;
    lines.push(show(file));
    for (const check of checks) {
      const name = check.name ?? 'the whole file';
      lines.push(`  ${LABELS[check.verdict]} ${name}${check.reason ? `: ${check.reason}` : ''}`);
    }
    lines.push('');
  }
  const skipped = new Set(report.skipped.map(({ file, part }) => `${show(file)}: ${part}`));
  for (const part of skipped) lines.push(`skipped: ${part}: this part is not run`);
  if (skipped.size > 0) lines.push('');
  if (report.checks.length === 0) lines.push('No checks were found, so nothing was tested.');
  lines.push(
    `${report.passed} passed, ${report.failed} failed, ${report.couldNotRun} could not run`
  );
  if (report.secondEngine) {
    const { agreed, disagreed, notCovered, error } = report.secondEngine;
    lines.push(
      error
        ? `Second engine: gave no answer. ${error}`
        : `Second engine: agreed on ${agreed}, disagreed on ${disagreed}, could not run ${notCovered}`
    );
  }
  return lines.join('\n');
}

export async function hsTestCommand(target: string, options: HsTestOptions = {}): Promise<number> {
  if (!fs.existsSync(target)) {
    console.error(`Could not test ${target}: there is no such file or folder.`);
    return 1;
  }
  const report = await runHsTests(target, options);
  console.log(options.json ? JSON.stringify(report, null, 2) : formatHsTestReport(report));
  return hsTestSucceeded(report) ? 0 : 1;
}
