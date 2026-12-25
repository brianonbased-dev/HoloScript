/** `holoscript run file.hs`: run `main()` and say plainly what happened. */

import { describeSkipped, HsFileError, openHsFile, runHsProgram } from './engine';

export interface HsRunOptions {
  json?: boolean;
  maxSteps?: number;
}

export interface HsRunReport {
  schema: 'holoscript.hs-run.v1';
  file: string;
  /** True only when a function in the file really ran to its end. */
  ran: boolean;
  function?: string;
  value?: unknown;
  reason?: string;
  skipped: string[];
}

export async function runHsFile(file: string, options: HsRunOptions = {}): Promise<HsRunReport> {
  const report: HsRunReport = {
    schema: 'holoscript.hs-run.v1',
    file,
    ran: false,
    skipped: [],
  };
  let source;
  try {
    source = await openHsFile(file);
  } catch (error) {
    if (!(error instanceof HsFileError)) throw error;
    return { ...report, reason: error.describe() };
  }
  report.skipped = source.skipped.map(describeSkipped);

  const main = source.functions.find((candidate) => candidate.name === 'main');
  if (!main) {
    const tests = source.functions.filter((candidate) => candidate.name.startsWith('test_'));
    const names = source.functions.map((candidate) => candidate.name);
    return {
      ...report,
      reason: tests.length
        ? 'the file has checks but no main(); run them with `holoscript test`'
        : names.length
          ? `the file has no main(); it declares ${names.join(', ')}`
          : 'the file declares no functions',
    };
  }
  if (main.params > 0) {
    return { ...report, reason: 'main() takes inputs, and `holoscript run` has none to give it' };
  }

  const [program] = source.compile(['main']);
  if (!program?.bytecode) {
    return {
      ...report,
      function: 'main',
      reason: program?.error?.message ?? 'main() did not compile',
    };
  }
  const outcome = await runHsProgram(program.bytecode, options.maxSteps);
  if (outcome.status === 'stopped') {
    return { ...report, function: 'main', reason: outcome.reason };
  }
  return { ...report, ran: true, function: 'main', value: outcome.value };
}

/**
 * Nothing ran is always a failure. A whole number that `main` returns is the exit code, as in a
 * native build, except that a nonzero number never turns into a clean exit.
 */
export function hsRunExitCode(report: HsRunReport): number {
  if (!report.ran) return 1;
  if (typeof report.value !== 'number' || report.value === 0) return 0;
  return report.value & 0xff || 1;
}

export async function hsRunCommand(file: string, options: HsRunOptions = {}): Promise<number> {
  const report = await runHsFile(file, options);
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return hsRunExitCode(report);
  }
  for (const part of report.skipped) console.log(`skipped: ${part}: this part is not run`);
  if (report.ran) {
    const value = report.value === null ? 'nothing' : JSON.stringify(report.value);
    console.log(`Ran ${report.function}(). It returned ${value}.`);
  } else {
    console.error(`Could not run ${file}: nothing ran.`);
    console.error(`  ${report.reason}`);
  }
  return hsRunExitCode(report);
}
