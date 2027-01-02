/**
 * HS1018, the check of a `borrow` (docs/proposals/borrow.md): a key lent to one block of an action.
 * Step 3 of docs/HOLOKEY-LANGUAGE-DESIGN.md.
 *
 *   borrow key from "vault:OPENAI_API_KEY" for ask until "5m" {
 *     ask(key, question)
 *   }
 *
 *   - it says all four: a name, a pointer, the operations it is for, and a time limit;
 *   - some `@needs_key` in the program asks for that key, so the need shows on the program's face;
 *   - the key goes straight into a call of one of those operations and nowhere else. That one rule
 *     refuses a copy, a store, a return, an emit and a text with the key in it;
 *   - its name means nothing outside the block, so no use outlives the loan.
 *
 * The parser drops some text it cannot read, so uses are counted twice: the good ones in the tree,
 * and every mention in the source. A mention that is not a good use is refused.
 *
 * What an operation does with the key is not checked. No message repeats what was written.
 */
import { POINTER, codeOnly } from './CustodyCheck';
import { collectTraitUses } from './KnownTraits';
import { normalizeTraitName } from './TraitName';
import { keyOf } from './VaultCheck';

export const BORROW_CODE = 'HS1018' as const;

/** The limits secrets-broker's grant.ts holds every grant to. */
const SHORTEST_SECONDS = 60;
const LONGEST_SECONDS = 60 * 60;
/**
 * Common names of things that show or keep what they are given. It is only an early warning: no
 * list of names can be whole, so what may really be handed a key is for the host to say.
 */
const LETS_OUT = new Set(
  (
    'emit log logs logger logging print println printf alert console debug trace warn ' +
    'stdout stderr state localstorage sessionstorage'
  ).split(' ')
);
/** Any part of the name counts, in capitals or not: `Console.log`, `window.alert`, `this.logger.info`. */
const letsOut = (operation: string): boolean =>
  operation.split('.').some((part) => LETS_OUT.has(part.toLowerCase().replace(/[_$]/g, '')));
const EXAMPLE = 'borrow key from "vault:KEY_NAME" for ask until "5m" { ask(key) }';

export interface BorrowFinding {
  line: number;
  column: number;
  message: string;
  hint: string;
}

interface Place {
  line: number;
  column: number;
}
interface Node {
  type?: unknown;
  loc?: { start?: Place; end?: Place };
  [field: string]: unknown;
}
interface Loan {
  node: Node;
  /** The action or handler it stands in. */
  unit: Node;
}

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

/** Every `borrow` in the tree, once each, with the action or handler around it. */
function collectLoans(ast: unknown): Loan[] {
  const loans: Loan[] = [];
  const seen = new Set<unknown>();
  const walk = (value: unknown, unit: Node) => {
    if (!isNode(value) || seen.has(value)) return;
    seen.add(value);
    if (value.type === 'BorrowStatement') loans.push({ node: value, unit });
    const isStep = typeof value.type !== 'string' || value.type.endsWith('Statement');
    for (const child of Object.values(value)) walk(child, isStep ? unit : value);
  };
  walk(ast, (ast ?? {}) as Node);
  return loans;
}

/** `ask` or `helper.ask`, or nothing for a call of anything else. */
export function calledName(callee: unknown): string {
  if (!isNode(callee)) return '';
  if (callee.type === 'Identifier') return String(callee.name);
  if (callee.type !== 'MemberExpression' || callee.computed) return '';
  const owner = calledName(callee.object);
  return owner && `${owner}.${String(callee.property)}`;
}

/** How often `name` is handed straight to one of `operations` in `value`. */
function goodUses(value: unknown, name: string, operations: string[]): number {
  if (!isNode(value)) return 0;
  // `revoke key` gives it back, which `checkRevokes` looks at.
  if (value.type === 'RevokeStatement') {
    return isNode(value.target) && value.target.name === name ? 1 : 0;
  }
  let count = 0;
  if (value.type === 'CallExpression' && operations.includes(calledName(value.callee))) {
    const args = Array.isArray(value.arguments) ? (value.arguments as Node[]) : [];
    count = args.filter((arg) => arg?.type === 'Identifier' && arg.name === name).length;
  }
  for (const [field, child] of Object.entries(value)) {
    if (field !== 'loc') count += goodUses(child, name, operations);
  }
  return count;
}

function seconds(until: unknown): number {
  const value = isNode(until) && until.type === 'Literal' ? until.value : undefined;
  const parts = typeof value === 'string' ? /^(\d{1,4})([smh])$/.exec(value) : null;
  return parts ? Number(parts[1]) * { s: 1, m: 60, h: 3600 }[parts[2] as 's' | 'm' | 'h'] : 0;
}

/** What a `borrow` asks a lender for, or nothing when it does not say it in full. */
export function loanTerms(
  step: object
): { ref: string; operations: string[]; seconds: number } | undefined {
  const node = step as Node;
  const ref = isNode(node.from) && node.from.type === 'Literal' ? node.from.value : undefined;
  const operations = Array.isArray(node.operations) ? (node.operations as string[]) : [];
  const time = seconds(node.until);
  const full =
    Boolean(node.name) &&
    typeof ref === 'string' &&
    POINTER.test(ref) &&
    operations.length > 0 &&
    !operations.some(letsOut) &&
    time >= SHORTEST_SECONDS &&
    time <= LONGEST_SECONDS;
  return full ? { ref, operations: [...operations], seconds: time } : undefined;
}

/** The keys that some `@needs_key` in the program asks for. */
export function neededKeys(ast: unknown): Set<string> {
  const needed = new Set<string>();
  for (const use of collectTraitUses(ast)) {
    const ref = use.trait.config?.ref;
    if (normalizeTraitName(use.name) === 'needs_key' && typeof ref === 'string') {
      needed.add(keyOf(ref));
    }
  }
  return needed;
}

export function checkBorrows(ast: unknown, source: string): BorrowFinding[] {
  if (!/\bborrow\b/.test(source)) return [];
  const code = codeOnly(source);
  const lineStarts = [0, ...[...source.matchAll(/\n/g)].map((match) => (match.index ?? 0) + 1)];
  const offset = (at?: Place) => (at ? (lineStarts[at.line - 1] ?? 0) + at.column - 1 : 0);
  const place = (at: number): Place => {
    const before = source.slice(0, at).split('\n');
    return { line: before.length, column: before[before.length - 1].length + 1 };
  };
  const range = (node: Node): [number, number] =>
    node.loc?.end ? [offset(node.loc.start), offset(node.loc.end)] : [0, source.length];
  /** Where `name` is written, as a name or in a `${...}`; `x.name` is another thing's name. */
  const mentions = (written: string, [from, to]: [number, number]): number[] => {
    const name = written.replace(/\$/g, '\\$&');
    const found = [
      ...code.matchAll(new RegExp(`(?<![\\w$])(?<!(?<!\\.)\\.)${name}(?![\\w$])`, 'g')),
    ];
    const inText = [...source.matchAll(new RegExp(`\\$\\{[^}]*\\b${name}\\b`, 'g'))];
    const quoted = inText.filter((match) => code[match.index ?? 0] === ' ');
    return [...found, ...quoted]
      .map((match) => match.index ?? 0)
      .filter((at) => at >= from && at < to)
      .sort((a, b) => a - b);
  };

  const findings: BorrowFinding[] = [];
  const loans = collectLoans(ast);
  const needed = neededKeys(ast);

  // Written as a loan, but not read as one.
  const read = new Set(loans.map(({ node }) => offset(node.loc?.start)));
  const written = /(?:^|[{};])[ \t]*(borrow)[ \t]+(?![=:.(+\-*/,)\]}&|?<>!])[^\n{}]*\{/gm;
  for (const match of code.matchAll(written)) {
    const at = (match.index ?? 0) + match[0].indexOf('borrow');
    if (read.has(at)) continue;
    findings.push({
      ...place(at),
      message: 'This borrow is where nothing reads it, so nothing would guard the key.',
      hint: 'Put it inside an action of a .holo file.',
    });
  }

  for (const { node, unit } of loans) {
    const own = range(node);
    const report = (message: string, hint = `Write ${EXAMPLE}.`, at = own[0]) =>
      findings.push({ ...place(at), message, hint });
    const name = String(node.name ?? '');
    const operations = (node.operations ?? []) as string[];
    const from = isNode(node.from) && node.from.type === 'Literal' ? node.from.value : undefined;

    if (typeof from !== 'string' || !POINTER.test(from)) {
      report(
        'This borrow does not point to a key. What is there is not repeated here in case it is the key itself.',
        'Write the pointer out in full, such as from "vault:KEY_NAME". The key stays in HoloKey.'
      );
    } else if (!needed.has(keyOf(from))) {
      report(
        'This borrows a key that nothing in the program says it needs.',
        'Add @needs_key with the same pointer to the object that needs it.'
      );
    }
    if (operations.length === 0) {
      report('This borrow does not say what the key is for.');
    } else if (operations.some(letsOut)) {
      report(
        'This borrow is for something that would show or keep the key.',
        'Lend it only to the operation that needs it.'
      );
    }
    const time = seconds(node.until);
    if (time < SHORTEST_SECONDS || time > LONGEST_SECONDS) {
      report(
        'This borrow does not say when it ends: it must be between 1 minute and 1 hour.',
        'Write until "5m". It also ends as soon as its block does.'
      );
    }
    if (!name) {
      report('This borrow does not name the key it lends.');
      continue;
    }

    const inside = mentions(name, own);
    if (inside.length - 1 !== goodUses(node.body, name, operations)) {
      report(
        'The borrowed key goes somewhere it may not. It can only be handed straight to what it was borrowed for.',
        'Do not copy, store, return, send or join it, and do not use its name for anything else in the block.'
      );
    }
    const same = loans.filter((loan) => loan.unit === unit && loan.node.name === name);
    const outside = mentions(name, range(unit)).find((at) =>
      same.every((loan) => at < range(loan.node)[0] || at >= range(loan.node)[1])
    );
    if (outside !== undefined && same[0].node === node) {
      report(
        'This is the name of a borrowed key, outside the block it was lent to.',
        'Move it into the block, or give one of them another name.',
        outside
      );
    }
  }
  return findings;
}

/**
 * HS1019, the check of a `revoke` (docs/proposals/revoke.md): a borrowed key taken back before its
 * loan would end. Step 4 of docs/HOLOKEY-LANGUAGE-DESIGN.md.
 *
 *   revoke key            in the block it was lent to: gives it back now
 *   revoke "vault:NAME"   anywhere in an action: takes that key back from every loan of it
 *
 *   - it says which: the name of a key borrowed around it, or a pointer written out in full;
 *   - a pointer is to a key some `@needs_key` in the program asks for, as with `borrow`;
 *   - no step after it, in the same steps, uses the key. A `revoke` in an `if` may or may not have
 *     run, so a use after that `if` is left to the lender, who refuses it.
 *
 * No message repeats what was written.
 */
export const REVOKE_CODE = 'HS1019' as const;

export interface RevokeFinding {
  line: number;
  column: number;
  message: string;
  hint: string;
}

const literal = (value: unknown): unknown =>
  isNode(value) && value.type === 'Literal' ? value.value : undefined;

/** The first place in `value` that uses the name `name`. */
function firstUse(value: unknown, name: string): Node | undefined {
  if (!isNode(value)) return undefined;
  if (value.type === 'Identifier' && value.name === name) return value;
  for (const [field, child] of Object.entries(value)) {
    const found = field === 'loc' ? undefined : firstUse(child, name);
    if (found) return found;
  }
  return undefined;
}

export function checkRevokes(ast: unknown, source: string): RevokeFinding[] {
  if (!/\brevoke\b/.test(source)) return [];
  const findings: RevokeFinding[] = [];
  const needed = neededKeys(ast);
  const read = new Set<string>();
  const seen = new Set<unknown>();

  const check = (node: Node, after: unknown[], loans: Node[]) => {
    const start = node.loc?.start ?? { line: 1, column: 1 };
    read.add(`${start.line}:${start.column}`);
    const report = (message: string, hint: string, at: Place = start) =>
      findings.push({ line: at.line, column: at.column, message, hint });

    const target = isNode(node.target) ? node.target : {};
    const ref = literal(target);
    let ended: Node[];
    if (target.type === 'Identifier') {
      ended = loans.filter((loan) => loan.name === target.name).slice(-1);
      if (ended.length === 0) {
        report(
          'This takes back a key that is not borrowed here.',
          'Put it in the block the key is lent to, or write the pointer, such as revoke "vault:KEY_NAME".'
        );
      }
    } else if (typeof ref !== 'string' || !POINTER.test(ref)) {
      report(
        'This revoke does not say which key. What is there is not repeated here in case it is the key itself.',
        'Write the name of the borrowed key, or a pointer written out in full, such as revoke "vault:KEY_NAME".'
      );
      return;
    } else {
      if (!needed.has(keyOf(ref))) {
        report(
          'This takes back a key that nothing in the program says it needs.',
          'Add @needs_key with the same pointer to the object that needs it.'
        );
      }
      ended = loans.filter((loan) => {
        const from = literal(loan.from);
        return typeof from === 'string' && keyOf(from) === keyOf(ref);
      });
    }
    for (const loan of ended) {
      const use = firstUse(after, String(loan.name));
      if (!use) continue;
      report(
        'This uses a borrowed key after it was taken back.',
        'Move it before the revoke, or borrow the key again.',
        use.loc?.start
      );
    }
  };

  const walk = (value: unknown, loans: Node[]) => {
    if (!isNode(value) || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach((step, index) => {
        if (step?.type === 'RevokeStatement') check(step, value.slice(index + 1), loans);
      });
    }
    const around = value.type === 'BorrowStatement' ? [...loans, value] : loans;
    for (const child of Object.values(value)) walk(child, around);
  };
  walk(ast, []);

  // Written as a revoke, but not read as one: the key would stay lent.
  const code = codeOnly(source);
  for (const match of code.matchAll(/(?:^|[{};])[ \t]*(revoke)(?=[ \t])/gm)) {
    const at = (match.index ?? 0) + match[0].indexOf('revoke');
    if (!/^revoke[ \t]+["'A-Za-z_]/.test(source.slice(at, at + 200))) continue;
    const before = source.slice(0, at).split('\n');
    const place = { line: before.length, column: before[before.length - 1].length + 1 };
    if (read.has(`${place.line}:${place.column}`)) continue;
    findings.push({
      ...place,
      message: 'This revoke is where nothing reads it, so the key would stay lent.',
      hint: 'Put it inside an action of a .holo file.',
    });
  }
  return findings;
}
