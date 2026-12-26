/**
 * The native engine's opinion on the same checks. HoloTest compiles each check to machine code
 * with a separate back end, so an answer both engines give is much harder to get wrong.
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import { createRequire } from 'module';
import * as path from 'path';

import type { HsVerdict } from './test-command';

interface HoloTestCase {
  name: string;
  source: string;
  status: 'passed' | 'failed' | 'compile_error' | 'timed_out';
  exit_code: number | null;
  diagnostic: string | null;
}

export interface NativeOpinion {
  verdict: HsVerdict;
  reason?: string;
}

/**
 * HoloTest on this machine: the path given, else `HOLOTEST_PATH`, else the one shipped with the
 * native compiler package. `null` when there is none, which is the normal small install.
 */
export function findHoloTest(given?: string): string | null {
  const named = given ?? process.env.HOLOTEST_PATH;
  if (named) return path.resolve(named);
  try {
    const packageName = `@holoscript/systems-${process.platform}-${process.arch}`;
    return createRequire(path.join(process.cwd(), 'package.json')).resolve(
      `${packageName}/holotest`
    );
  } catch {
    return null;
  }
}

/** Every check in `file`, by function name, as the native engine judges it. */
export function askHoloTest(holotest: string, file: string): Map<string, NativeOpinion> {
  const name = path.basename(file);
  const run = spawnSync(holotest, [path.dirname(file), '--filter', name, '--json'], {
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) {
    throw new Error(`the second engine at ${holotest} did not start: ${run.error.message}`);
  }
  let cases: HoloTestCase[];
  try {
    cases = (JSON.parse(run.stdout) as { cases: HoloTestCase[] }).cases;
  } catch {
    throw new Error(`the second engine gave no report: ${(run.stderr || run.stdout).trim()}`);
  }

  const target = fs.realpathSync(file);
  const opinions = new Map<string, NativeOpinion>();
  for (const result of cases) {
    if (fs.realpathSync(result.source) !== target) continue;
    // A named check is `file.test.hs::test_name`; a file whose `main` is the check is just its name.
    const check = result.name === name ? 'main' : result.name.slice(`${name}::`.length);
    opinions.set(check, judge(result));
  }
  return opinions;
}

function judge(result: HoloTestCase): NativeOpinion {
  if (result.status === 'passed') return { verdict: 'passed' };
  // A check that ends without an exit code was stopped by a trap, so it has no answer.
  if (result.status === 'failed' && result.exit_code !== null) return { verdict: 'failed' };
  return { verdict: 'could-not-run', reason: result.diagnostic ?? result.status };
}
