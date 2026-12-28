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
import { neededKeys } from './BorrowCheck';
import { POINTER, codeOnly } from './CustodyCheck';
import { keyOf } from './VaultCheck';

export const REVOKE_CODE = 'HS1019' as const;

export interface RevokeFinding {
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
  loc?: { start?: Place };
  [field: string]: unknown;
}

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;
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
