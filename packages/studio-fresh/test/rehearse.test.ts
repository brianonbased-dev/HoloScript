/**
 * `rehearse(part, setting, number, beats)`: would the scene stay right with this one number changed?
 * The files in golden/bell and every answer here were agreed with Gemini before any of this was built
 * (R1 to R8 and M12). A hidden copy is run; the real scene must not move or ring.
 */
import { Group, Mesh, Scene } from 'three';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '../../r3f-renderer/src/utils/behavior';
import { ofItself, rehearse } from '../../r3f-renderer/src/utils/rehearse';
import { Works } from '../../r3f-renderer/src/utils/works';
import { readScene } from '../lib/sceneFromCode';

const file = (name: string) => readFileSync(new URL(`./golden/bell/${name}`, import.meta.url), 'utf8');
const files = ['bell.holo', 'bell.hsplus', 'bell.hs'].map(file).join('\n');
const change = (from: string, to: string, code = files) => {
  expect(code.split(from)).toHaveLength(2);
  return code.replace(from, to);
};
type Change = [part: string, value: number];
/** The bell, with an action that rehearses each of these changes. */
const asking = (changes: Change[], beats: number | string = 540, code = files) =>
  change('  logic {', `  logic {\n${changes.map(([part, value], i) => `    action try${i}() { state.fits = rehearse("${part}", "teeth", ${value}, ${beats}) }`).join('\n')}`,
    change('said: ""', 'said: "" fits: false', code));

function read(code: string): any {
  const reading: any = readScene(code);
  if (!reading.ok) throw new Error(`${reading.file} line ${reading.line}: ${reading.wrong}`);
  return reading.scene;
}
const wrong = (code: string) => {
  const { ok, file: where, line, wrong: says }: any = readScene(code);
  return { ok, where, line, says };
};
const answer = async (scene: any, i = 0) => {
  const { behavior } = scene;
  return (await act(behavior, () => behavior.state, `try${i}`, {}, ofItself(behavior, () => false, () => {}))).fits;
};
const [worn, pins, far, slow] = [change('teeth: 20 size', 'teeth: 19 size'), change('teeth: 5 size', 'teeth: 10 size'), change('teeth: 20 size', 'teeth: 41 size'), change('teeth: 30 size', 'teeth: 29 size')];

let said: string[];
beforeEach(() => {
  said = [];
  vi.spyOn(console, 'info').mockImplementation((line) => void said.push(line));
});
afterEach(() => void vi.restoreAllMocks());

describe('rehearse, by its golden example', () => {
  it.each([
    ['R1', worn, 'Strike wheel', 20, 540, true],
    ['R2', worn, 'Strike wheel', 21, 540, false],
    ['R3', worn, 'Pin wheel', 6, 540, false],
    ['R6', slow, 'Escape wheel', 31, 540, true], // and it is not a real cure: see R7
    ['R7', slow, 'Escape wheel', 31, 1200, false],
    ['R8', slow, 'Escape wheel', 30, 1200, true],
  ] as [string, string, string, number, number, boolean][])('%s', async (_name, code, part, value, beats, fits) => {
    expect(await answer(read(asking([[part, value]], beats, code)))).toBe(fits);
  });
  it('M12: a changed scene that cannot be run is a no, and says why', async () => {
    expect(await answer(read(asking([['Strike wheel', 10]])))).toBe(false);
    expect(said).toEqual([expect.stringContaining('no, "Count wheel" has a tooth too short')]);
  });

  /** Every number of teeth within 10 of the one it has, at least 5, for each wheel with one number, one at a time. */
  const search = async (code: string) => {
    const now = [...code.matchAll(/teeth: (\d+)/g)].map((m) => Number(m[1]));
    const all = ['Escape wheel', 'Strike wheel', 'Pin wheel', 'Pin pinion'].flatMap((part, i) =>
      Array.from({ length: 21 }, (_, k): Change => [part, now[i] - 10 + k]).filter(([, value]) => value >= 5 && value !== now[i]));
    const found: Change[] = [];
    for (let i = 0; i < all.length; i += 20) {
      const some = all.slice(i, i + 20);
      const scene = read(asking(some, 540, code));
      for (const [k, one] of some.entries()) if ((await answer(scene, k)) === true) found.push(one);
    }
    return found;
  };
  it('R4: three changes would do, and it picks none', async () => {
    expect(await search(pins)).toEqual([['Strike wheel', 10], ['Pin wheel', 5], ['Pin pinion', 20]]);
  }, 60_000);
  it('R5: none would do', async () => {
    expect(await search(far)).toEqual([]);
  }, 60_000);
});

describe('a rehearsal', () => {
  it('leaves the real scene, its text and its bell alone, and lets it go on', async () => {
    const code = asking([['Strike wheel', 20]], 540, worn);
    const scene = read(code);
    const before = JSON.stringify(scene);
    let going = false;
    const rung = vi.fn(() => expect(going).toBe(true)); // only by the real scene, going on
    const root = new Scene();
    for (const part of (function all(node: any): any[] { return [node, ...(node.children ?? []).flatMap(all)]; })(scene).filter((one) => one.props?.works))
      root.add(Object.assign(new Group().add(new Mesh()), { userData: { works: part.props.works, key: part.id } }));
    const works = new Works(undefined, rung);
    let state = scene.behavior.state;
    const go = () => {
      going = true;
      works.update(root, 0.5, () => state, (_key, next) => void (state = next));
      going = false;
    };
    while (state.beats < 200) go();
    const [beats, blows] = [state.beats, state.blows];
    const waiting = act(scene.behavior, () => state, 'try0', {}, ofItself(scene.behavior, () => false, () => {}));
    expect([state.beats, state.blows]).toEqual([beats, blows]);
    await new Promise((done) => setTimeout(done, 1)); // it has begun
    while (state.beats < 205) go(); // time goes on in the real one
    const after = await waiting;
    expect(after).toEqual({ ...state, fits: true });
    expect(after).toMatchObject({ beats: 205, alarms: 0 });
    expect(rung.mock.calls.length).toBe(state.blows);
    expect(JSON.stringify(scene)).toBe(before);
  });
  it('is about the copy: a wrong scene can have a right copy, and a right one a wrong copy', async () => {
    const scene = read(asking([['Strike wheel', 20], ['Strike wheel', 19]]));
    expect([await answer(scene, 0), await answer(scene, 1)]).toEqual([true, false]);
    expect(said).toEqual(['rehearse "Strike wheel" teeth 20, 540 beats: yes', expect.stringMatching(/^rehearse "Strike wheel" teeth 19, 540 beats: no, "strikes the minute" was not so after 210 beats$/)]);
  });
  it('is for as many beats as it is told, and a yes says how many', async () => {
    const { behavior } = read(asking([['Strike wheel', 19]]));
    const { scene } = Object.values(behavior.copies)[0] as any;
    expect(await rehearse(behavior, scene, 209)).toEqual({ holds: true, beats: 209 });
    expect(await rehearse(behavior, scene, 210)).toMatchObject({ holds: false, beats: 210 });
    for (const beats of [0, -1, 1.5, 5001, NaN]) await expect(rehearse(behavior, scene, beats)).rejects.toThrow('from 1 to 5000');
  });
  it('is a no when the copy stops, never moves, or a rule gives no answer', async () => {
    const run = async (code: string, beats = 540) => {
      const { behavior } = read(code);
      return rehearse(behavior, (Object.values(behavior.copies)[0] as any).scene, beats);
    };
    const one = asking([['Strike wheel', 20]]);
    expect(await run(change('left: 100000', 'left: 100', one))).toEqual({ holds: false, beats: 100, why: 'it stopped after 100 beats' });
    expect(await run(change('going: true', 'going: false', one))).toEqual({ holds: false, beats: 0, why: 'it stopped after 0 beats' });
    expect(await run(change('{ struck_right(state.beats, state.blows) }', '{ state.beats + 1 }', one))).toMatchObject({ holds: false, beats: 0, why: expect.stringContaining('could not be judged') });
  });
  it('is given up when the scene is closed', async () => {
    const { behavior } = read(asking([['Strike wheel', 20]]));
    await expect(rehearse(behavior, (Object.values(behavior.copies)[0] as any).scene, 5000, () => true)).rejects.toThrow('closed');
  });
  it('can be asked by "if", and does nothing by itself', async () => {
    const code = change('action noticed', 'action look() { if (rehearse("Strike wheel", "teeth", 20, state.left)) { state.said = "20 would do" } }\n    action noticed', change('left: 100000', 'left: 600', worn));
    const { behavior } = read(code);
    expect(await act(behavior, () => behavior.state, 'look', {}, ofItself(behavior, () => false, () => {}))).toEqual({ ...behavior.state, said: '20 would do' });
  });
});

describe('a scene that rehearses', () => {
  it('is all read, needs no on_wrong, and keeps its copies small', () => {
    const code = asking([['Strike wheel', 20]]);
    expect(readScene(code)).toMatchObject({ ok: true, missing: [] });
    expect(readScene(change('  on_wrong(failed) { noticed(failed) }\n', '', code))).toMatchObject({ ok: true, missing: [] });
    const { copies } = read(code).behavior;
    expect(copies['["Strike wheel","teeth",20]'].was).toBe(20);
    expect(Object.keys(copies)).toEqual(['["Strike wheel","teeth",20]']);
    expect(JSON.stringify(copies).length).toBeLessThan(6000);
    expect(read(files).behavior.copies).toBeUndefined();
  });
  it('is refused, with the line, when what it would rehearse is not there or not written out', () => {
    const does = (inside: string, code = files) => wrong(change('action noticed(failed) {', `action odd() { ${inside} }\n    action noticed(failed) {`, code));
    for (const [inside, says] of [
      ['state.said = rehearse("Strike whel", "teeth", 20, 60)', 'one part called "Strike whel" with a number for "teeth"'],
      ['state.said = rehearse("Strike wheel", "tooth", 20, 60)', 'a number for "tooth"'],
      ['state.said = rehearse("Count wheel", "teeth", 20, 60)', 'a number for "teeth"'],
      ['state.said = rehearse("Strike wheel", "teeth", state.beats, 60)', 'written out'],
      ['state.said = rehearse("Strike wheel", "teeth", 20)', 'takes 4, and is given 3'],
    ]) expect(does(inside)).toMatchObject({ ok: false, where: 'bell.hsplus', line: 6, says: expect.stringContaining(says) });
    const none = change('  sim_contract { invariant "strikes the minute" { struck_right(state.beats, state.blows) } }\n  on_wrong(failed) { noticed(failed) }\n', '');
    expect(does('state.said = rehearse("Strike wheel", "teeth", 20, 60)', none)).toMatchObject({ ok: false, says: expect.stringContaining('needs something that must stay true') });
    expect(wrong(change('{ struck_right(state.beats, state.blows) }', '{ rehearse(1, 2, 20, 60) }'))).toMatchObject({ ok: false, where: 'the scene', says: 'what must stay true cannot rehearse' });
    expect(wrong(asking(Array.from({ length: 21 }, (_, i): Change => ['Strike wheel', 30 + i])))).toMatchObject({ ok: false, says: 'a scene can rehearse 20 changes' });
  });
  it('changes that number and no other, wherever the same one stands', async () => {
    const code = change('object "Bell" {', 'object "Bell" { object "Twin" { teeth: 20 geometry: "gear" size: 0.01 height: 0.001 } // "Strike wheel" { teeth: 20\n   ', asking([['Strike wheel', 19]]));
    const { copies } = read(code).behavior;
    expect(await answer(read(code))).toBe(false);
    expect(JSON.stringify(copies)).toContain('Twin');
  });
});
