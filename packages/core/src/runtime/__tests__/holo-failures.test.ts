/** A step that fails says so, wherever in an action it stands, and the steps after it still run. */
import { beforeEach, expect, it, vi } from 'vitest';
import { HoloScriptAgentRuntime } from '../../HoloScriptAgentRuntime';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { parseHolo } from '../../parser/HoloCompositionParser';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

function start(body: string) {
  const parsed = parseHolo(`composition "T" {\nlogic {\naction go() {\n${body}\n}\n}\n}`);
  expect(parsed.errors).toEqual([]);
  const runtime = new HoloScriptRuntime();
  runtime.registerFunction('boom', () => {
    throw new Error('BOOM');
  });
  runtime.registerFunction('later', () => {
    throw new Error('LATER');
  });
  return { runtime, steps: parsed.ast!.logic!.actions[0].body };
}

async function run(body: string) {
  const { runtime, steps } = start(body);
  return { results: await runtime.executeHoloProgram(steps), x: runtime.getVariable('x') };
}

it.each([
  ['a call that breaks', 'boom()', /BOOM/],
  ['a value from a call that breaks', 'let x = boom()', /BOOM/],
  ['an await', 'await boom()', /BOOM/],
  ['what an emit sends', 'emit("e", boom())', /BOOM/],
  ['a call of what is not there', 'nosuch()', /'nosuch' not found/],
  ['a method that is not there', 'nosuch.go()', /no 'nosuch.go' to call/],
  ['a call of a number', 'let x = 5()', /not something to call/],
  ['in an if', 'if (true) {\nboom()\n}', /BOOM/],
  ['in an else', 'if (false) {\n} else {\nboom()\n}', /BOOM/],
  ['in an if in an if', 'if (true) {\nif (true) {\nboom()\n}\n}', /BOOM/],
  ['in a for-each', 'for n in [1] {\nboom()\n}', /BOOM/],
  ['in a while', 'let i = 0\nwhile (i < 1) {\ni += 1\nboom()\n}', /BOOM/],
  ['in a counted loop', 'for (let i = 0; i < 1; i++) {\nboom()\n}', /BOOM/],
  ['in the start of a counted loop', 'for (let i = boom(); i < 1; i++) {\nlog(i)\n}', /BOOM/],
  ['in the step of a counted loop', 'let i = 0\nfor (; i < 1; boom()) {\ni += 1\n}', /BOOM/],
  ['the first of two', 'if (true) {\nboom()\nlater()\n}', /BOOM/],
])('%s fails', async (_, body, error) => {
  const last = (await run(body)).results.at(-1);
  expect(last).toMatchObject({ success: false, error: expect.stringMatching(error) });
});

it('a loop that fails once says so, though its last turn went well', async () => {
  const { results } = await run('for n in [1, 2] {\nif (n == 1) { boom() }\n}');
  expect(results.map((result) => result.success)).toEqual([false]);
});

it('a return after a failure still returns, and the failure is told', async () => {
  const { results } = await run('if (true) {\nboom()\nreturn 7\n}\nlet x = 1');
  expect(results).toEqual([{ success: false, output: 7, error: expect.stringMatching(/BOOM/) }]);
});

it('the steps after a failure still run', async () => {
  const { results, x } = await run('let x = 0\nif (true) {\nboom()\nx += 1\n}\nx += 1');
  expect([x, ...results.map((result) => result.success)]).toEqual([2, true, false, true]);
});

it('a call that fails leaves what was there', async () => {
  expect((await run('let x = 3\nx = boom()')).x).toBe(3);
});

it('nothing fails when nothing went wrong', async () => {
  const { results } = await run('for n in [1, 2] {\nif (n > 1) { log(n) }\n}\nlet x = max(1, 2)');
  expect(results.every((result) => result.success && result.error === undefined)).toBe(true);
});

it('an agent remembers an action that failed as a failure', async () => {
  const { runtime, steps } = start('if (true) {\nboom()\n}');
  const node = {
    type: 'orb',
    name: 'Bot',
    properties: {},
    directives: [{ type: 'method', name: 'go', parameters: [], body: steps }],
  };
  const agent = new HoloScriptAgentRuntime(node as never, runtime);
  const remembered = vi.spyOn(agent, 'recordEpisode');
  expect(await agent.executeAction('go')).toMatchObject({ success: false });
  expect(remembered).toHaveBeenCalledWith('go', expect.stringMatching(/^failure:.*BOOM/), ['Bot']);
  agent.destroy();
});
