/**
 * The lender behind a HoloScript `borrow` (docs/proposals/borrow.md): HoloKey hands a key over for
 * one block of a program, for the operations and the time that block names, and writes down that it
 * did.
 *
 *   runtime.setKeyLender(createKeyLender({ resolver, authenticatedOwnerId }));
 *
 * The key comes from the same fail-closed resolver as `@needs_key`, so the owner must come from
 * verified sign-in, never from the program. Each loan leaves two receipts on one chain, `key.lent`
 * and `key.returned`; a loan that is refused leaves `key.refused`. A `revoke` of a key ends every
 * loan of it that this lender made, and leaves `key.revoked`. No receipt holds a key.
 *
 * Structurally the `KeyLender` of @holoscript/core (runtime/key-loan.ts), which this package does
 * not depend on.
 *
 * @module secrets-broker/key-lender
 */

import { randomUUID } from 'node:crypto';
import {
  createReceiptChainSink,
  sealHash,
  type ChainAccessors,
  type ReceiptChainSink,
} from './receipt-chain';
import type { SecretResolver } from './secret-resolver';

/** The limits grant.ts holds every grant to. */
const SHORTEST_SECONDS = 60;
const LONGEST_SECONDS = 60 * 60;
const POINTER = /^(?:vault:|infra:\/\/)[A-Za-z0-9_/-]+$/;

/** One event of a loan. */
export interface KeyLoanEvent {
  readonly event: 'key.lent' | 'key.returned' | 'key.refused' | 'key.revoked';
  /** The same on both receipts of a loan; null when none was made. */
  readonly loanId: string | null;
  /** Who holds the loan: the signed-in owner, or '<none>'. */
  readonly ownerId: string;
  readonly ref: string;
  readonly operations: readonly string[];
  readonly seconds: number;
  /** How it ended, the name of the error that refused it, or how many loans a `revoke` ended. */
  readonly how: string | null;
  readonly at: string;
}

export interface KeyLoanReceipt extends KeyLoanEvent {
  readonly prevHash: string | null;
  readonly receiptHash: string;
}

export type KeyLoanReceipts = ReceiptChainSink<KeyLoanEvent, KeyLoanReceipt>;

const canonical = (r: KeyLoanEvent, prevHash: string | null): string =>
  JSON.stringify([
    r.event,
    r.loanId,
    r.ownerId,
    r.ref,
    r.operations,
    r.seconds,
    r.how,
    r.at,
    prevHash,
  ]);

const ACCESSORS: ChainAccessors<KeyLoanReceipt> = {
  canonical,
  prevHashOf: (r) => r.prevHash,
  receiptHashOf: (r) => r.receiptHash,
};

/** A chain of loan receipts, in memory unless `persist` is given. */
export function createKeyLoanReceipts(
  persist?: (receipt: KeyLoanReceipt) => void | Promise<void>
): KeyLoanReceipts {
  return createReceiptChainSink<KeyLoanEvent, KeyLoanReceipt>({
    seal: (event, prevHash) => ({
      ...event,
      prevHash,
      receiptHash: sealHash(canonical(event, prevHash)),
    }),
    accessors: ACCESSORS,
    persist,
  });
}

/** Thrown when a loan is asked for, or used, outside its terms. Never holds the key. */
export class KeyLoanError extends Error {
  constructor(message: string) {
    super(`key-lender: ${message}`);
    this.name = 'KeyLoanError';
  }
}

export interface KeyLenderDeps {
  resolver: SecretResolver;
  /** From verified sign-in (Studio session, Fleet seat). Without it every loan is refused. */
  authenticatedOwnerId?: string | null;
  /** Where the receipts go. Default: a new chain, in memory. */
  receipts?: KeyLoanReceipts;
  now?: () => Date;
}

export interface LentKey {
  use(operation: string): string;
  end(how: string): void;
}

export interface HoloKeyLender {
  readonly receipts: KeyLoanReceipts;
  lend(request: {
    readonly ref: string;
    readonly operations: readonly string[];
    readonly seconds: number;
  }): Promise<LentKey>;
  /** Ends every loan of this key, and any that is being made. A later loan is a new one. */
  revoke(ref: string): void;
}

/** The key a pointer leads to: `vault:X`, `infra://X` and `infra://mcp/X` are all key X. */
const keyOf = (ref: string): string => ref.split(/[:/]/).pop() ?? '';

interface OpenLoan {
  readonly key: string;
  end(how: string): void;
}

export function createKeyLender(deps: KeyLenderDeps): HoloKeyLender {
  const receipts = deps.receipts ?? createKeyLoanReceipts();
  const now = deps.now ?? (() => new Date());
  const loans = new Set<OpenLoan>();
  /** How often each key was taken back, so a loan being made meanwhile is not. */
  const revokes = new Map<string, number>();

  return {
    receipts,
    async lend({ ref, operations: asked, seconds }) {
      const operations = [...asked];
      const isPointer = POINTER.test(ref);
      const terms = {
        ownerId: deps.authenticatedOwnerId || '<none>',
        // A thing that is not a pointer may be the key itself.
        ref: isPointer ? ref : '<not a pointer>',
        operations,
        seconds,
      };
      let key: string | undefined;
      const name = keyOf(ref);
      const revokesBefore = revokes.get(name);
      try {
        if (!isPointer) throw new KeyLoanError('a loan needs a pointer to a key');
        if (operations.length === 0) throw new KeyLoanError('a loan needs an operation');
        if (!(seconds >= SHORTEST_SECONDS && seconds <= LONGEST_SECONDS)) {
          throw new KeyLoanError('a loan lasts from 1 minute to 1 hour');
        }
        const purpose = `borrow for ${operations.join(', ')}`;
        const { authenticatedOwnerId } = deps;
        key = (await deps.resolver.resolve({ authenticatedOwnerId, ref, purpose })).value;
        if (revokes.get(name) !== revokesBefore) {
          key = undefined;
          throw new KeyLoanError('the key was taken back while it was being lent');
        }
      } catch (err) {
        const how = err instanceof Error ? err.name : 'UnknownError';
        receipts.append({
          event: 'key.refused',
          loanId: null,
          ...terms,
          how,
          at: now().toISOString(),
        });
        throw err;
      }

      const loanId = randomUUID();
      const lentAt = now();
      const endsAt = lentAt.getTime() + seconds * 1000;
      receipts.append({
        event: 'key.lent',
        loanId,
        ...terms,
        how: null,
        at: lentAt.toISOString(),
      });

      const end = (how: string): void => {
        if (key === undefined) return;
        key = undefined;
        loans.delete(loan);
        const at = now();
        const ended = at.getTime() >= endsAt ? 'expired' : how;
        receipts.append({
          event: 'key.returned',
          loanId,
          ...terms,
          how: ended,
          at: at.toISOString(),
        });
      };
      const loan: OpenLoan = { key: name, end };
      loans.add(loan);
      return {
        use(operation) {
          if (now().getTime() >= endsAt) end('expired');
          if (key === undefined) throw new KeyLoanError('this loan is over');
          if (!operations.includes(operation)) {
            throw new KeyLoanError('this loan is not for that operation');
          }
          return key;
        },
        end,
      };
    },
    revoke(ref) {
      const isPointer = POINTER.test(ref);
      const ownerId = deps.authenticatedOwnerId || '<none>';
      const receipt = (event: 'key.revoked' | 'key.refused', how: string) =>
        receipts.append({
          event,
          loanId: null,
          ownerId,
          ref: isPointer ? ref : '<not a pointer>',
          operations: [],
          seconds: 0,
          how,
          at: now().toISOString(),
        });
      if (!isPointer || !deps.authenticatedOwnerId) {
        receipt('key.refused', isPointer ? 'AuthRequiredError' : 'KeyLoanError');
        throw new KeyLoanError('a revoke needs a signed-in owner and a pointer to a key');
      }
      const name = keyOf(ref);
      revokes.set(name, (revokes.get(name) ?? 0) + 1);
      const ending = [...loans].filter((loan) => loan.key === name);
      // Every loan ends, also when a receipt of one cannot be kept.
      const faults: unknown[] = [];
      for (const loan of ending) {
        try {
          loan.end('revoked');
        } catch (fault) {
          faults.push(fault);
        }
      }
      receipt('key.revoked', `${ending.length} loans`);
      if (faults.length > 0) throw new KeyLoanError('a loan ended without its receipt');
    },
  };
}
