/** HS1018: what a `borrow` has to say, and where its key may go (src/validation/BorrowCheck.ts). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloStatement } from '../../parser/HoloCompositionTypes';
import {
  executeHoloStatement,
  type HoloStatementContext,
} from '../../runtime/holo-statement-executor';
import { validateCanonicalSource } from '../CanonicalSourceValidator';

// Every planted value holds this word, so a message that repeats one is caught.
const PLANTED = 'planted';
const NEED = 'object "S" { @needs_key { ref: "vault:A" } }';
const LOAN = 'borrow key from "vault:A" for ask until "5m" {\nask(key, question)\n}';
const withStep = (step: string) => LOAN.replace('question)', `question)\n${step}`);
const program = (body: string, need = NEED) =>
  `composition "T" {\n${need}\nlogic {\naction go(question) {\n${body}\n}\n}\n}`;
const check = (source: string, surface: 'holo' | 'hsplus' = 'holo') =>
  validateCanonicalSource({ source, surface });
const borrows = (list: { code?: string }[]) => list.filter((d) => d.code === 'HS1018');

it.each([
  ['a loan', LOAN],
  ['two operations', withStep('helper.tell(key)').replace('for ask', 'for ask, helper.tell')],
  ['what came back is kept', withStep('let reply = ask(key)\nstate.reply = reply')],
  ['the call is waited for', withStep('await ask(key)')],
  ['two loans of one name, one after the other', `${LOAN}\n${LOAN}`],
  ['a loan inside an if', `if (question) {\n${LOAN}\n}`],
  ['the shortest and the longest', `${LOAN.replace('5m', '60s')}\n${LOAN.replace('5m', '1h')}`],
  ["another thing's part of the same name", withStep('state.last = question.key')],
  ['names that only hold such a word', LOAN.replace(/ask/g, 'catalog.login')],
  ['the name in a comment and in a text', withStep('// key\nstate.last = "key"')],
])('%s passes, with no warning', (_, body) => {
  const result = check(program(body));
  expect([...result.errors, ...result.warnings]).toEqual([]);
});

const goes = /goes somewhere it may not/;
it.each([
  ['no name', LOAN.replace('key from', 'from'), /does not name/],
  ['no pointer', LOAN.replace('from "vault:A" ', ''), /does not point to a key/],
  ['a pasted value', LOAN.replace('vault:A', 'planted-value'), /does not point to a key/],
  ['a joined pointer', LOAN.replace('"vault:A"', '"vault:" + "planted"'), /does not point/],
  ['a key nothing needs', LOAN.replace('vault:A', 'vault:B'), /nothing in the program says/],
  ['no operation', LOAN.replace('for ask ', ''), /what the key is for/],
  ['an operation that shows it', LOAN.replace(/ask/g, 'log'), /show or keep/],
  ['an operation that keeps it', LOAN.replace(/ask/g, 'state.set'), /show or keep/],
  ...[
    'Console.log',
    'CONSOLE.LOG',
    'LOG',
    'logger.info',
    'window.alert',
    'helper.log',
    'this.app._logger.info',
    'process.stdout.write',
    'app.state.set',
  ].map((name): [string, string, RegExp] => [
    `${name}, which shows or keeps it`,
    LOAN.replace(/ask/g, name),
    /show or keep/,
  ]),
  ['no time', LOAN.replace('until "5m" ', ''), /when it ends/],
  ['too short a time', LOAN.replace('5m', '59s'), /when it ends/],
  ['too long a time', LOAN.replace('5m', '61m'), /when it ends/],
  ['a time that is not one', LOAN.replace('5m', 'later'), /when it ends/],
  ['a copy', withStep('let copy = key'), goes],
  ['a store', withStep('state.copy = key'), goes],
  ['a return', withStep('return key'), goes],
  ['an emit', withStep('emit("planted", key)'), goes],
  ['another operation', withStep('tell(key)'), goes],
  ['a part of the operation', withStep('ask.again(key)'), goes],
  ['an object', withStep('ask({ k: key })'), goes],
  ['a list', withStep('ask([key])'), goes],
  ['a join', withStep('ask("planted" + key)'), goes],
  ['a text with the key in it', withStep('ask("planted ${key}")'), goes],
  ['a text the parser drops', withStep('let q = `planted ${key}`'), goes],
  ['a loan of the same name inside', withStep(LOAN), goes],
  ['a use after the block', `${LOAN}\nask(key)`, /outside the block/],
  ['a use before the block', `state.x = key\n${LOAN}`, /outside the block/],
])('%s is refused, and not repeated', (_, body, says) => {
  const result = check(program(body));
  expect(result.valid).toBe(false);
  const found = borrows(result.errors);
  expect(found.map((d) => (d as { message: string }).message).join()).toMatch(says);
  expect(JSON.stringify(found)).not.toContain(PLANTED);
});

describe('where it stands', () => {
  it('points at the loan, or at the use outside it', () => {
    expect(borrows(check(program(withStep('return key'))).errors)).toMatchObject([
      { line: 5, column: 1 },
    ]);
    expect(borrows(check(program(`${LOAN}\nask(key)`)).errors)).toMatchObject([
      { line: 8, column: 5 },
    ]);
  });

  it('a name used in another action is not this one', () => {
    const other = program(LOAN).replace('action go', 'action other(key) { tell(key) }\naction go');
    expect(check(other).errors).toEqual([]);
  });

  it('.hsplus does not read it, so it is refused there', () => {
    expect(
      borrows(
        check(`composition "T" {\nlogic {\naction go(q) {\n${LOAN}\n}\n}\n}`, 'hsplus').errors
      )
    ).toMatchObject([
      { line: 4, column: 1, message: expect.stringMatching(/where nothing reads it/) },
    ]);
  });

  it('parseHolo refuses it too', () => {
    expect(borrows(parseHolo(program(withStep('return key'))).errors)).toHaveLength(1);
    expect(parseHolo(program(LOAN)).success).toBe(true);
  });

  it('the word still works as a name', () => {
    const body = 'let borrow = 1\nborrow = borrow + 1\nborrow(question)\nshop.borrow(question)';
    expect(check(program(body)).errors).toEqual([]);
    expect(check('composition "T" {\nborrow: "x"\nobject "borrow" { borrow: "y" }\n}').valid).toBe(
      true
    );
  });
});

it('the runner refuses the block and runs none of it', async () => {
  const action = parseHolo(program(LOAN)).ast?.logic?.actions[0];
  const step = action?.body[0] as HoloStatement;
  expect(step.type).toBe('BorrowStatement');
  const evaluateHoloExpression = vi.fn();
  const result = await executeHoloStatement(step, undefined, {
    evaluateHoloExpression,
  } as unknown as HoloStatementContext);
  expect(result).toMatchObject({ success: false, error: expect.stringMatching(/not run/) });
  expect(evaluateHoloExpression).not.toHaveBeenCalled();
});

it('the example in the document passes', () => {
  const text = readFileSync(join(__dirname, '../../../../../docs/proposals/borrow.md'), 'utf8');
  const source = /```holo\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
  expect(source).toContain('borrow key from');
  expect(check(source)).toMatchObject({ valid: true, warnings: [] });
});
