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
export type LoanEnd = 'finished' | 'returned' | 'failed';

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
}

interface OpenLoan {
  loan: KeyLoan;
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

/** Ends the stand-in's life, and says what went wrong while it lasted. */
export function closeStandIn(standIn: object): string | undefined {
  const fault = open.get(standIn)?.fault;
  open.delete(standIn);
  return fault;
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

/** Is `key` anywhere in what an operation gave back? */
function holds(value: unknown, key: string, seen = new Set<unknown>()): boolean {
  if (typeof value === 'string') return value.includes(key);
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  seen.add(value);
  const parts =
    value instanceof Map || value instanceof Set
      ? [...value].flat()
      : value instanceof Error
        ? [value.message, value.stack, (value as { cause?: unknown }).cause]
        : [...Object.keys(value), ...Object.values(value)];
  return parts.some((part) => holds(part, key, seen));
}

/**
 * Calls `host`, a function of the host, through `call`, with the key in place of each stand-in handed straight to it.
 * What it throws, and an answer with the key in it, do not get back to the program.
 */
export async function callHost<Value>(
  operation: string,
  host: Function,
  args: readonly Value[],
  call: (args: Value[]) => unknown
): Promise<unknown> {
  const loans = args.flatMap((arg) => (isStandIn(arg) ? [open.get(arg)] : []));
  if (loans.length === 0) return call([...args]);

  const refuse = (message: string): never => {
    for (const loan of loans) if (loan) loan.fault ??= message;
    throw new Error(message);
  };

  if (!trusted.has(host)) refuse('This host has not said that this operation may take a key.');

  const keys: string[] = [];
  let real: Value[] = [];
  try {
    real = args.map((arg) => {
      if (!isStandIn(arg)) return arg;
      const key = (open.get(arg) as OpenLoan).loan.use(operation);
      keys.push(key);
      return key as Value;
    });
  } catch {
    refuse('The lender refused to hand over a borrowed key: the loan is over, or not for this.');
  }
  let answer: unknown;
  try {
    answer = await call(real);
  } catch {
    // Its own words could hold the key, so they stop here.
    refuse('An operation failed while it held a borrowed key.');
  }
  if (keys.some((key) => holds(answer, key))) {
    refuse('An operation tried to give a borrowed key back to the program.');
  }
  return answer;
}
