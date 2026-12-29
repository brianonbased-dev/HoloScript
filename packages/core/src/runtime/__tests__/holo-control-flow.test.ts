/** A `return` ends its action wherever it stands, and a for-each loop runs. From source to result. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloScriptValue } from '../../types';

let runtime: HoloScriptRuntime;
let seen: unknown[];
beforeEach(() => {
  seen = [];
  runtime = new HoloScriptRuntime();
  runtime.registerFunction('see', ([value]) => {
    seen.push(value);
    return value;
  });
  runtime.setVariable('people', ['Ann', 'Bo', 'Cy'] as HoloScriptValue);
});

/** Runs the steps and returns the last result, which is what an action answers with. */
async function run(body: string) {
  const parsed = parseHolo(`composition "T" {\nlogic {\naction go() {\n${body}\n}\n}\n}`);
  expect(parsed.errors).toEqual([]);
  return (await runtime.executeHoloProgram(parsed.ast!.logic!.actions[0].body)).at(-1);
}

describe('a return ends the action, and nothing after it runs', () => {
  it.each([
    ['in an if', 'if (true) {\nreturn 1\nsee("in")\n}'],
    ['in an else', 'if (false) {\nsee("in")\n} else {\nreturn 1\n}'],
    ['in an if in an if', 'if (true) {\nif (true) {\nreturn 1\n}\nsee("in")\n}'],
    ['in a while', 'while (true) {\nreturn 1\n}'],
    ['in a counted for', 'for (let i = 1; i < 9; i++) {\nreturn i\n}'],
    ['in a for-each', 'for one in [1, 2] {\nreturn one\n}'],
    ['in an if in a for-each', 'for one in [0, 1, 2] {\nif (one == 1) {\nreturn one\n}\n}'],
  ])('%s', async (_, body) => {
    expect(await run(`${body}\nsee("after")`)).toEqual({ success: true, output: 1 });
    expect(seen).toEqual([]);
  });

  it.each([
    ['of nothing', 'return', null],
    ['of a name nobody set', 'return missing', undefined],
    ['of a name nobody set, in an if', 'if (true) {\nreturn missing\n}', undefined],
  ])('%s', async (_, body, output) => {
    expect(await run(`${body}\nsee("after")`)).toEqual({ success: true, output });
    expect(seen).toEqual([]);
  });

  it('that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = 'nothing here';
    const original = runtime.evaluateHoloExpression.bind(runtime);
    vi.spyOn(runtime, 'evaluateHoloExpression').mockImplementation(async (expr, scope) => {
      if ((expr as { name?: string }).name === 'broken') throw new Error(broken);
      return original(expr, scope);
    });
    expect(await run('if (true) {\nreturn broken\n}\nsee("after")')).toEqual({
      success: false,
      error: broken,
    });
    expect(seen).toEqual([]);
  });
});

it('without a return the steps after an if or a loop run', async () => {
  await run('if (true) {\nsee(1)\n}\nfor one in [2] {\nsee(one)\n}\nsee(3)');
  expect(seen).toEqual([1, 2, 3]);
});

it('a step that fails, and is no return, does not end the action', async () => {
  await run('for one in 5 {\nsee(one)\n}\nsee("after")');
  expect(seen).toEqual(['after']);
});

describe('a for-each loop', () => {
  it('runs once for each item, in order', async () => {
    expect(await run('for person in people {\nsee(person)\n}')).toEqual({ success: true });
    expect(seen).toEqual(['Ann', 'Bo', 'Cy']);
  });

  it('runs inside another', async () => {
    await run('for a in [1, 2] {\nfor b in [10, 20] {\nsee(a + b)\n}\n}');
    expect(seen).toEqual([11, 21, 12, 22]);
  });

  it('of an empty list does nothing', async () => {
    expect(await run('for person in [] {\nsee(person)\n}')).toEqual({ success: true });
    expect(seen).toEqual([]);
  });

  it('ends although its body adds to the list', async () => {
    const list = [1, 2] as HoloScriptValue[];
    runtime.setVariable('list', list as HoloScriptValue);
    runtime.registerFunction('put', ([value]) => (list.length < 50 ? list.push(value) : 0));
    await run('for one in list {\nput(one)\n}');
    expect(list).toHaveLength(4);
  });

  it.each(['5', '"text"', 'missing'])('of %s says it needs a list', async (what) => {
    expect(await run(`for one in ${what} {\nsee(one)\n}`)).toEqual({
      success: false,
      error: 'A for loop needs a list to go through',
    });
    expect(seen).toEqual([]);
  });
});
