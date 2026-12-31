/**
 * Built-package declaration canary for lending a `borrow` its key. The declarations of
 * `@holoscript/core/runtime` are written by hand, and a host needs these to turn lending on.
 */
import { HoloScriptRuntime, takesKey } from '@holoscript/core/runtime';
import type { KeyLender, KeyLoan, KeyLoanRequest, LoanEnd } from '@holoscript/core/runtime';

const loan: KeyLoan = {
  use: (operation: string) => `made up for ${operation}`,
  end: (how: LoanEnd) => void how,
};
const lender: KeyLender = {
  lend: async ({ ref, operations, seconds }: KeyLoanRequest) => {
    void [ref.length, operations.length, seconds.toFixed()];
    return loan;
  },
};
const runtime = new HoloScriptRuntime();
runtime.registerFunction(
  'ask',
  takesKey((args: unknown[]) => args.length)
);
runtime.setKeyLender(lender);
runtime.setKeyLender(null);
void runtime.executeHoloProgram([]);

// @ts-expect-error a lender lends; it is not the key itself
runtime.setKeyLender('made up');
