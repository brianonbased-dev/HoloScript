/**
 * What the runner does with a `borrow` (docs/proposals/borrow.md): the program gets a stand-in for
 * the key, never the key.
 *
 * The stand-in holds nothing. Only when the program calls an operation the loan names does the
 * runner swap it for the key, on the way into a function of the host. So a stand-in that is copied,
 * stored, sent or kept past its block is worth nothing. The function must also be one the host said
 * may take a key (`takesKey`): the loan's names are the program's words, and a program can name
 * `logger.info`. The check in validation/BorrowCheck.ts
 * refuses such a program first; this holds for one that nobody checked.
 *
 * The lender is the host's to give (`HoloScriptRuntime.setKeyLender`). Without one no block runs.
 * `@holoscript/secrets-broker` has one: `createKeyLender`.
 *
 * What it cannot do: take a key back from an operation that already has it.
 */

/** How a loan ended, for its receipt. */
export type LoanEnd = 'finished' | 'returned' | 'failed' | 'revoked';

/** One key, lent. The lender decides at each use whether the loan still stands. */
export interface KeyLoan {
  /** The key, for `operation`. Throws when the loan is over or is not for it. */
  use(operation: string): string;
  end(how: LoanEnd): void | Promise<void>;
}

export interface KeyLoanRequest {
  /** The pointer to the key. */
  readonly ref: string;
  readonly operations: readonly string[];
  readonly seconds: number;
}

export interface KeyLender {
  /** Lends the key, or throws. What it throws must not hold the key. */
  lend(request: KeyLoanRequest): Promise<KeyLoan>;
  /**
   * Takes the key back from every loan of it, however its pointer is spelled, and from one that is
   * being made. Throws unless it did. Without this, `revoke "vault:NAME"` fails.
   */
  revoke?(ref: string): void | Promise<void>;
}

interface OpenLoan {
  loan: KeyLoan;
  /** Given back, though its block may still run. */
  over?: boolean;
  /** The first thing that went wrong with the key, in words that do not hold it. */
  fault?: string;
}

const NAME = '[borrowed key]';
/** What a stand-in stands for while its block runs. Nothing on the stand-in itself leads here. */
const open = new WeakMap<object, OpenLoan>();
/** Every stand-in ever made, so a spent one is still known for what it is. */
const standIns = new WeakSet<object>();

export function openStandIn(loan: KeyLoan): object {
  const standIn = Object.freeze({ toString: () => NAME, toJSON: () => NAME });
  standIns.add(standIn);
  open.set(standIn, { loan });
  return standIn;
}

/** What went wrong while the stand-in lasted. */
export const faultOf = (standIn: object): string | undefined => open.get(standIn)?.fault;

/** Gives the key back, once. False when it is no borrowed key, or was given back before. */
export async function giveBack(standIn: unknown, how: LoanEnd): Promise<boolean> {
  const lent = isStandIn(standIn) ? open.get(standIn) : undefined;
  if (!lent || lent.over) return false;
  // Before the lender is told, so no use slips in while it writes that down.
  lent.over = true;
  await lent.loan.end(how);
  return true;
}

/** The functions a host said may take a key. */
const trusted = new WeakSet<Function>();

/**
 * Says that a function of the host may be handed a borrowed key. It is the function that is trusted,
 * not its name, so a program can neither say it nor borrow the name for something else.
 *
 *   runtime.registerFunction('ask', takesKey((args) => ...));
 */
export function takesKey<Host extends Function>(host: Host): Host {
  trusted.add(host);
  return host;
}

const isStandIn = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && standIns.has(value);

/**
 * A fresh copy of `value`, which must be plain data: text, numbers, true, false, nothing, and lists
 * and objects of these. Anything else throws, for a key can hide in it: a function can hold one, and
 * so can bytes, a promise, a getter, or a part that does not show. A copy cannot be changed later by
 * whoever has the original. Each part is read once, so what is checked is what is handed on.
 */
function plainCopy(value: unknown, copies = new Map<object, unknown>()): unknown {
  if (value === null || ['undefined', 'string', 'number', 'boolean'].includes(typeof value)) {
    return value;
  }
  if (typeof value !== 'object') throw new Error('not plain data');
  const source = value as object;
  if (copies.has(source)) return copies.get(source);
  const isList = Array.isArray(source);
  const kind: unknown = Object.getPrototypeOf(source);
  if (kind !== (isList ? Array.prototype : Object.prototype) && (isList || kind !== null)) {
    throw new Error('not plain data');
  }
  const copy: object = isList ? [] : {};
  copies.set(source, copy);
  for (const name of Reflect.ownKeys(source)) {
    const part = Object.getOwnPropertyDescriptor(source, name);
    if (isList && name === 'length') continue;
    if (typeof name !== 'string' || !part?.enumerable || !('value' in part)) {
      throw new Error('not plain data');
    }
    Object.defineProperty(copy, name, {
      value: plainCopy(part.value, copies),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

/** Is `key` anywhere in this plain data, as it is? */
function holds(value: unknown, key: string, seen = new Set<unknown>()): boolean {
  if (typeof value === 'string' || typeof value === 'number') return String(value).includes(key);
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(([name, part]) => name.includes(key) || holds(part, key, seen));
}

/**
 * Calls `host`, a function of the host, through `call`, with the key in place of each stand-in handed straight to it.
 * What it throws, and an answer with the key in it, do not get back to the program. Beside a key only
 * copies of plain data go in, and only a copy of plain data comes out.
 */
export async function callHost<Value>(
  operation: string,
  host: Function,
  args: readonly Value[],
  call: (args: Value[], isLent: boolean) => unknown
): Promise<unknown> {
  const loans = args.flatMap((arg) => (isStandIn(arg) ? [open.get(arg)] : []));
  if (loans.length === 0) return call([...args], false);

  const refuse = (message: string): never => {
    for (const loan of loans) if (loan) loan.fault ??= message;
    throw new Error(message);
  };

  if (!trusted.has(host)) refuse('This host has not said that this operation may take a key.');

  let real: Value[] = [];
  try {
    const copies = new Map<object, unknown>();
    real = args.map((arg) => (isStandIn(arg) ? arg : (plainCopy(arg, copies) as Value)));
  } catch {
    refuse('Only plain data, such as text, numbers and lists, can go along with a borrowed key.');
  }
  const keys: string[] = [];
  try {
    real = real.map((arg) => {
      if (!isStandIn(arg)) return arg;
      const lent = open.get(arg) as OpenLoan;
      if (lent.over) throw new Error('given back');
      const key = lent.loan.use(operation);
      keys.push(key);
      return key as Value;
    });
  } catch {
    refuse('The lender refused to hand over a borrowed key: the loan is over, or not for this.');
  }
  let answer: unknown;
  try {
    answer = await call(real, true);
  } catch {
    // Its own words could hold the key, so they stop here.
    refuse('An operation failed while it held a borrowed key.');
  }
  try {
    answer = plainCopy(answer);
  } catch {
    refuse('An operation with a borrowed key can only answer with plain data, such as text.');
  }
  if (keys.some((key) => holds(answer, key))) {
    refuse('An operation tried to give a borrowed key back to the program.');
  }
  return answer;
}
