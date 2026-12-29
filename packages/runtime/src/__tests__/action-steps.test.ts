/** The steps of an action, from their text, in the real browser runtime. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { on } from '../events';

let warned: ReturnType<typeof vi.spyOn>;
beforeEach(() => void (warned = vi.spyOn(console, 'warn').mockImplementation(() => {})));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function run(body: string) {
  vi.stubGlobal('window', new EventTarget());
  const runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { domElement: new EventTarget() } as never,
  }) as BrowserRuntime;
  await runtime.load(`composition "T" {
state { n: 0 }
object "door" { geometry: "cube"
position: [4, 2, 3] }
logic {
action add(a) { return a + 1 }
action count() { state.n += 1 }
action first(list) {
  for item in list { if (item > 1) { return item } }
  return "none"
}
action go(yes, list) {
${body}
}
}
}`);
  const gave = runtime.executeAction('go', true, [1, 2, 3]);
  return { gave, n: runtime.getState().n, state: runtime.getState() };
}

it.each([
  ['an if', 'if (yes) {\nreturn "out"\n}'],
  ['an else', 'if (!yes) {\nstate.n = 8\n} else {\nreturn "out"\n}'],
  ['an if in an if', 'if (yes) {\nif (yes) {\nreturn "out"\n}\nstate.n = 8\n}'],
  ['a for-each', 'for i in list {\nreturn "out"\n}'],
  ['a while', 'while (yes) {\nreturn "out"\n}'],
  ['a counting for', 'for (let i = 0; i < 3; i++) {\nreturn "out"\n}'],
])('a return inside %s ends the action', async (_, steps) => {
  expect(await run(`${steps}\nstate.n = 9`)).toMatchObject({ gave: 'out', n: 0 });
});

it('a return ends its loop at once', async () => {
  expect((await run('while (yes) {\ncount()\nreturn 1\n}')).n).toBe(1);
  expect((await run('for i in list {\ncount()\nreturn 1\n}')).n).toBe(1);
});

it('a return of nothing ends the action too', async () => {
  expect(await run('return\nstate.n = 9')).toMatchObject({ gave: undefined, n: 0 });
});

it('a return ends only its own action', async () => {
  expect((await run('let a = add(1)\nstate.n = a')).n).toBe(2);
  expect((await run('state.n = first(list)')).n).toBe(2);
  expect((await run('state.n = first([0])')).n).toBe('none');
});

it.each([
  ['let', 'let x = 2\nstate.n = x', 2],
  ['let, then +=', 'let x = 2\nx += 3\nstate.n = x', 5],
  ['-=, *= and /=', 'let x = 8\nx -= 2\nx *= 3\nx /= 9\nstate.n = x', 2],
  ['+= deep in state', 'state.o.k = 4\nstate.o.k += 1\nstate.n = state.o.k', 5],
  ['for-each', 'for i in list {\nstate.n += i\n}', 6],
  ['while', 'while (state.n < 3) {\nstate.n += 1\n}', 3],
  ['a counting for', 'for (let i = 0; i < 3; i++) {\nstate.n += i\n}', 3],
  ['a call as a step', 'count()\ncount()', 2],
  ['a call as a value', 'state.n = add(add(1))', 3],
  ['a function every action is given', 'state.n = lint_holoscript("{")', expect.any(Array)],
  ['either, or', 'state.n = yes ? add(0) : 2', 1],
  ['either, or, when not', 'state.n = !yes ? 1 : 2', 2],
  ['++ of a name', 'let i = 1\nlet before = i++\nstate.n = [before, i]', [1, 2]],
  ['-- of state', 'state.n--', -1],
  ['++ of a number in a text', 'let i = "5"\ni++\nstate.n = i', 6],
  [
    '++ of an item',
    'state.xs = [1, 2]\nlet was = state.xs[0]++\nstate.n = [was, state.xs[0]]',
    [1, 2],
  ],
  ['an index worked out once', 'let j = 0\nlist[j++] += 5\nstate.n = [j, list[0]]', [1, 6]],
  ['a field of a local thing', 'let o = { k: 1 }\no.k = 5\no.k += 1\no.k--\nstate.n = o.k', 5],
  ['a field deep in one', 'let o = { a: [{ k: 1 }] }\no.a[0].k += 1\nstate.n = o.a[0].k', 2],
  ['a field of each item', 'let l = [{ k: 1 }]\nfor o in l { o.k = 7 }\nstate.n = l[0].k', 7],
  ['the place of a thing', 'door.position.x += 2\ndoor.position.x--\nstate.n = door.position.x', 5],
  [
    'the turn of a thing',
    'door.rotation.y += 1\ndoor.rotation.y += 1\nstate.n = door.rotation.y',
    2,
  ],
  ['the size of a thing', 'door.scale = 3\ndoor.scale *= 2\nstate.n = door.scale', 6],
  ['what a thing carries', 'door.health = 10\ndoor.health -= 3\nstate.n = door.health', 7],
  [
    'a local name before a thing',
    'let door = { health: 1 }\ndoor.health += 1\nstate.n = door.health',
    2,
  ],
  ['a text with values in it', 'state.n = `${add(1)} of ${list[2]}`', '2 of 3'],
  ['what every object can do is no name', 'state.n = toString ?? "none"', 'none'],
  ['&& leaves the right side alone', 'let x = !yes && count()', 0],
  ['|| leaves the right side alone', 'let x = yes || count()', 0],
  ['?? leaves the right side alone', 'let x = yes ?? count()', 0],
  ['?? takes the right side for nothing', 'state.n = null ?? 4', 4],
  ['&&, || and ?? need the right side', 'yes && count()\n!yes || count()\nnull ?? count()', 3],
])('%s works, with no warning', async (_, steps, n) => {
  expect((await run(steps)).n).toEqual(n);
  expect(warned).not.toHaveBeenCalled();
});

it.each([
  ['a loop through something that is no list', 'for i in 5 {\nstate.n = 9\n}', 0, /needs a list/],
  ['a loop that never ends', 'while (yes) {\nstate.n += 1\n}', 10000, /maximum iterations/],
  ['a call of nothing known', 'nothing()', 0, /Unknown method call/],
  ['a call on a thing, not on the action', 'door.count()', 0, /Unknown method call/],
])('%s is said, and the steps after it run', async (_, steps, n, says) => {
  const { state } = await run(`${steps}\nstate.after = true`);
  expect(state).toMatchObject({ n, after: true });
  expect(warned.mock.calls.map(String)).toEqual([expect.stringMatching(says)]);
});

it.each([
  'nosuch.k = 1',
  'nosuch.k++',
  'list[0].k = 1',
  'list[-1] = 1',
  'list["a.b"] = 1',
  'now["k"] = 1',
])('%s has no place to go, which is said, and the steps after it run', async (step) => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { state } = await run(`${step}\nstate.after = list`);
  expect(state.after).toEqual([1, 2, 3]);
  expect(said.mock.calls.map(String)).toEqual([
    expect.stringMatching(/cannot be c|can be changed/),
  ]);
});

it.each([
  [
    'a key with a dot in it',
    'state.o = { a: { b: 1 } }\nstate.o["a.b"] = 9\nstate.n = state.o.a.b',
    1,
  ],
  ['what a thing is made from', 'let o = {}\no["__proto__"] = { z: 9 }\nstate.n = o.z ?? 1', 1],
])('%s is no place, which is said', async (_, steps, n) => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await run(steps)).n).toBe(n);
  expect(said).toHaveBeenCalledTimes(1);
});

it('a change of the state is told, however deep it is', async () => {
  const told: unknown[] = [];
  const off = on('state:changed', (data) => void told.push(data));
  await run('state.xs = [1]\nstate.xs[0]++');
  off();
  expect(told).toContainEqual({ key: 'xs.0', value: 2 });
});

it('a for-each goes through the list as it was', async () => {
  const body = 'state.l = [1, 2]\nfor i in state.l {\nstate.l = [7, 7, 7]\nstate.n += i\n}';
  expect((await run(body)).n).toBe(3);
});
