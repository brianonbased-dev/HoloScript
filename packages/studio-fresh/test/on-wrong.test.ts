/**
 * The golden example of `on_wrong`: a bell that strikes 1, 2, 3, 4 on the minute. Its answers were agreed
 * before the word was built, by a family that did not write them (Gemini, 2026-12-30: O1 to O3 and reading 1).
 * The three files are as they were agreed: change neither them nor the answers to make this pass.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Group, Mesh, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { act, Watch } from '../../r3f-renderer/src/utils/behavior';
import { Works } from '../../r3f-renderer/src/utils/works';
import { readScene } from '../lib/sceneFromCode';

const file = (name: string) => readFileSync(new URL(`./golden/bell/${name}`, import.meta.url), 'utf8');
const files = ['bell.holo', 'bell.hsplus', 'bell.hs'].map(file).join('\n');
const partsOf = (node: any): any[] => [node, ...(node.children ?? []).flatMap(partsOf)];
const change = (from: string, to: string, code = files) => {
  expect(code.split(from)).toHaveLength(2);
  return code.replace(from, to);
};
const strike = (teeth: number) => change('teeth: 20 size', `teeth: ${teeth} size`);
const pins = (teeth: number) => change('teeth: 5 size', `teeth: ${teeth} size`);

function read(code: string): any {
  const reading: any = readScene(code);
  if (!reading.ok) throw new Error(`${reading.file} line ${reading.line}: ${reading.wrong}`);
  return reading.scene;
}

/** The blows in each minute, the beats at which on_wrong fired, and what was kept of it. */
async function run(code: string, beats = 540) {
  const scene = read(code);
  let state = scene.behavior.state;
  const root = new Scene();
  for (const { id, props } of partsOf(scene).filter((part) => part.props?.works)) {
    const holder = new Group().add(new Mesh());
    holder.userData = { works: props.works, key: id };
    root.add(holder);
  }
  const works = new Works(undefined, () => {});
  const watch = new Watch(scene.behavior);
  const fires: number[] = [];
  const at = [0];
  while (state.beats < beats) {
    works.update(root, 0.5, () => state, (_key, next) => void (state = next));
    await watch.look(state, () => state, (after) => {
      if (after.alarms !== state.alarms) fires.push(state.beats as number);
      state = after;
    });
    at[Math.floor((state.beats as number) / 60)] = state.blows as number;
  }
  return { strikes: at.slice(1, 9).map((blows, i) => blows - at[i]), fires, alarms: state.alarms, said: state.said };
}

describe('on_wrong, by its golden example', () => {
  it('has the files as they were agreed, and Studio can do all they ask', () => {
    const sha = (name: string) => createHash('sha256').update(file(name)).digest('hex').slice(0, 16);
    expect(['bell.holo', 'bell.hsplus', 'bell.hs'].map(sha)).toEqual(['d7ab89b280edb559', '6d46b090ddf78573', '2ab05fa65b3dbd07']);
    expect(readScene(files)).toMatchObject({ ok: true, missing: [] });
  });
  it('O1: is never heard from while all is right', async () => {
    expect(await run(files)).toEqual({ strikes: [1, 2, 3, 4, 1, 2, 3, 4], fires: [], alarms: 0, said: '' });
  });
  it('O2: a tooth short, it fires at the strike that is wrong, once each time, and says what failed', async () => {
    expect(await run(strike(19))).toEqual({ strikes: [1, 2, 12, 4, 1, 2, 12, 4], fires: [210, 270, 330, 390, 450, 510], alarms: 6, said: 'strikes the minute' });
  });
  it('O3: twice the pins, it fires at the first strike it can judge', async () => {
    expect(await run(pins(10))).toEqual({ strikes: [2, 4, 6, 8, 2, 4, 6, 8], fires: [90, 150, 210, 270, 330, 390, 450, 510], alarms: 8, said: 'strikes the minute' });
  });
});

const MUST = 'invariant "strikes the minute" { struck_right(state.beats, state.blows) }';
const two = change(MUST, `${MUST}\n  invariant "few blows" { state.blows < 5 && !(state.blows == 3) }`);
const wrong = (code: string) => {
  const { ok, file: where, line, wrong: says }: any = readScene(code);
  return { ok, where, line, says };
};

describe('what must stay true', () => {
  it('can be more than one thing, and only the one that failed is named, in the order they are written', async () => {
    const watch = new Watch(read(two).behavior);
    const { state } = read(two).behavior;
    const looks = [[0, 0], [40, 3], [41, 3], [42, 0], [43, 9]];
    const said: string[][] = [];
    for (const [beats, blows] of looks) said.push(await watch.stopped({ ...state, beats, blows }));
    expect(said).toEqual([[], ['strikes the minute', 'few blows'], [], [], ['strikes the minute', 'few blows']]);
    expect(await watch.stopped({ ...state, beats: 90, blows: 1 })).toEqual([]);
    expect(await watch.stopped({ ...state, beats: 91, blows: 3 })).toEqual(['strikes the minute', 'few blows']);
    expect(await watch.stopped({ ...state, beats: 150, blows: 3 })).toEqual([]);
  });
  it('is told once, by name, when it is wrong from the first look, then not again until it has been right', async () => {
    const { behavior } = read(two);
    const watch = new Watch(behavior);
    let state = { ...behavior.state, beats: 0 };
    const heard: unknown[] = [];
    for (const blows of [3, 3, 9, 0, 0, 3, 3]) {
      state = { ...state, blows, said: '' };
      await watch.look(state, () => state, (after) => void (state = after));
      heard.push([state.alarms, state.said]);
    }
    expect(heard).toEqual([[1, 'few blows'], [1, ''], [1, ''], [1, ''], [1, ''], [2, 'few blows'], [2, '']]);
  });
  it('that gives no yes or no is said once, and no answer is made up', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { behavior } = read(change('{ struck_right(state.beats, state.blows) }', '{ state.beats + 1 }'));
    const watch = new Watch(behavior);
    expect([await watch.stopped(behavior.state), await watch.stopped(behavior.state)]).toEqual([[], []]);
    expect(said).toHaveBeenCalledTimes(1);
    said.mockRestore();
  });
  it('can be about something on_wrong is told nothing of', async () => {
    const code = change('on_wrong(failed) { noticed(failed) }', 'on_wrong { noticed() }', change('action noticed(failed) { state.alarms = state.alarms + 1  state.said = failed }', 'action noticed() { state.alarms = state.alarms + 1 }', strike(19)));
    expect(await run(code, 220)).toMatchObject({ fires: [210], alarms: 1, said: '' });
  });
  it('refuses a scene where a name is not there or a line cannot be followed, and says which', () => {
    const must = (inside: string) => wrong(change('{ struck_right(state.beats, state.blows) }', `{ ${inside} }`));
    expect(must('struck_rihgt(state.beats, state.blows)')).toMatchObject({ ok: false, where: 'the scene', line: 4, says: expect.stringContaining('struck_rihgt') });
    expect(must('struck_right(state.beats, state.blow)')).toMatchObject({ ok: false, line: 4, says: expect.stringContaining('"blow"') });
    expect(must('struck_right(state.beats)')).toMatchObject({ ok: false, line: 4, says: expect.stringContaining('takes 2') });
    for (const odd of ['blows < 5', 'state.said == "Going"', '', 'if (state.blows) { }']) expect(must(odd)).toMatchObject({ ok: false, line: 4, says: expect.stringContaining('strikes the minute') });
    expect(wrong(change(MUST, `${MUST}\n${MUST}`))).toMatchObject({ ok: false, says: expect.stringContaining('two things') });
    expect(wrong(change(MUST, ''))).toMatchObject({ ok: false, line: 5, says: expect.stringContaining('needs something that must stay true') });
    const does = (inside: string) => wrong(change('on_wrong(failed) { noticed(failed) }', inside));
    for (const odd of ['on_wrong(failed) { noticd(failed) }', 'on_wrong(failed) { noticed(state) }', 'on_wrong(failed) { noticed() }', 'on_wrong(failed) { state.alarms = 1 }', 'on_wrong(a, b) { noticed(a) }', 'on_wrong(failed) { ??? }', 'on_wrong(a) { noticed(a) } on_wrong(b) { noticed(b) }'])
      expect(does(odd), odd).toMatchObject({ ok: false });
    expect(wrong(change('object "Bell" {', 'object "Bell" { on_click() { noticed() }'))).toMatchObject({ ok: false, says: expect.stringContaining('has to be told') });
  });
  it('is named as not done where nothing is told of it, or no file says how the scene behaves', () => {
    const alone = 'composition "A" { sim_contract { invariant "big" { state.on } } on_wrong(failed) { noticed(failed) } object "B" { geometry: "cube" } }';
    expect(readScene(alone)).toMatchObject({ ok: true, missing: ['the word "sim contract"', 'the word "on wrong"'] });
    const untold = change('on_wrong(failed) { noticed(failed) }', '');
    expect(readScene(untold)).toMatchObject({ ok: true, missing: ['the word "sim contract"'] });
    const more = change(MUST, `precondition "wound" { state.pull > 0 } ${MUST} receipt { blows: number }`);
    expect(readScene(more)).toMatchObject({ ok: true, missing: ['the word "precondition"', 'the word "receipt"'] });
  });
});
