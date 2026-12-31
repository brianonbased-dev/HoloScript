/**
 * `mend(part, setting, number)`: the scene offers to make a change to itself that it just rehearsed.
 * The story M1 to M12 and its texts were agreed with Gemini before any of this was built. Here it goes
 * through the parts a visitor's page uses: the window's own answers, the server's, and what is kept.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, Watch } from '../../r3f-renderer/src/utils/behavior';
import { ofItself, type SceneMend } from '../../r3f-renderer/src/utils/rehearse';
import { readTeam, record } from '../lib/helpers';
import { mendAsk, mendIn, mendLine } from '../lib/useMend';
import { mendedCode, readScene } from '../lib/sceneFromCode';
import route from '../pages/api/build';

const file = (name: string) => readFileSync(new URL(`./golden/bell/${name}`, import.meta.url), 'utf8');
const [bell, plus, rules] = ['bell.holo', 'bell.hsplus', 'bell.hs'].map(file);
const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
const change = (from: string, to: string, code: string) => {
  expect(code.split(from)).toHaveLength(2);
  return code.replace(from, to);
};
type Change = [part: string, value: number];
const ALL: Change[] = [['Strike wheel', 10], ['Strike wheel', 11], ['Pin wheel', 9], ['Pin wheel', 5]];
const at = ([part, value]: Change) => `"${part}", "teeth", ${value}`;
/** The bell's own actions, with one to rehearse and one to mend for each change. */
const own = change('  logic {', `  logic {\n${ALL.map((one, i) => `    action try${i}() { state.fits = rehearse(${at(one)}, 540) }\n    action mend${i}() { state.said = "asked" mend(${at(one)}) }`).join('\n')}`,
  change('said: ""', 'said: "" fits: false', plus));

async function post(body: unknown) {
  const got: { status: number; body: any } = { status: 0, body: null };
  const res = { setHeader() {}, status: (status: number) => ((got.status = status), res), json: (one: unknown) => ((got.body = one), res) };
  await route({ method: 'POST', body, headers: {} } as never, res as never);
  return got;
}
beforeEach(() => void vi.spyOn(console, 'info').mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

/** A page with the scene on it: what its window offers, and a visitor who says yes to it or not. */
class Page {
  offered: SceneMend | null = null;
  scene: any;
  itself!: ReturnType<typeof ofItself>;
  readonly held = new Map<string, string>();
  readonly store = { getItem: (key: string) => this.held.get(key) ?? null, setItem: (key: string, value: string) => void this.held.set(key, value), removeItem: (key: string) => void this.held.delete(key) };
  constructor(public code: string) {
    this.show(code);
  }
  show(code: string) {
    const reading: any = readScene(code);
    if (!reading.ok) throw new Error(`${reading.file} line ${reading.line}: ${reading.wrong}`);
    [this.code, this.scene, this.offered] = [code, reading.scene, null];
    this.itself = ofItself(this.scene.behavior, () => false, (mend) => void (this.offered = mend));
  }
  does = (name: string) => act(this.scene.behavior, () => this.scene.behavior.state, name, {}, this.itself);
  rehearse = async (one: Change) => (await this.does(`try${ALL.findIndex((has) => String(has) === String(one))}`)).fits;
  /** Asks the scene to mend, and says yes to what it offers. */
  async mend(one: Change) {
    await this.does(`mend${ALL.findIndex((has) => String(has) === String(one))}`);
    if (!this.offered) return 'refused';
    const { part, property, value } = this.offered;
    const { status, body } = await post({ open: this.code, mend: { part, property, value } });
    expect(status).toBe(200);
    const note = '';
    expect(record(this.store as never, { code: body.code, scene: body.scene, note }, { code: this.code, scene: this.scene, note }, { who: 'The scene', what: mendLine(this.offered) }, 1, true)).toBe('kept');
    this.show(body.code);
    return 'done';
  }
  undo() {
    this.show(readTeam(this.store as never).changes[0].before!.code);
  }
  /** Which text the scene is now, and that the other two files are as they were. */
  text() {
    expect(this.code.endsWith(`\n${own}\n${rules}`)).toBe(true);
    return sha(this.code.slice(0, -`\n${own}\n${rules}`.length));
  }
}
const pins = change('teeth: 5 size', 'teeth: 10 size', bell);
const page = (holo = pins) => new Page([holo, own, rules].join('\n'));

describe('mend, by its golden example', () => {
  it('M1 to M12: only what just passed, on this very text; undone letter for letter; bell.hs never touched', async () => {
    const it = page();
    const [ten, eleven, nine, five] = ALL;
    const story: unknown[] = [it.text()];
    const step = async (what: Promise<unknown>) => void story.push([await what, it.text()]);
    await step(it.mend(ten)); // M2: never rehearsed
    await step(it.rehearse(nine));
    await step(it.mend(nine)); // M4: it did not pass
    await step(it.rehearse(ten));
    await step(it.mend(eleven)); // M6: not the one that passed
    await step(it.mend(ten));
    it.undo();
    story.push(it.text()); // M8
    await step(it.rehearse(ten));
    await step(it.rehearse(five));
    await step(it.mend(five)); // M10
    await step(it.mend(ten)); // M11: it passed, on another text
    await step(it.rehearse(ten)); // M12
    const [w, x, y] = ['d8d5a4a4f86dbbab', '88a6e94e9781069d', 'd7ab89b280edb559'];
    expect(story).toEqual([w, ['refused', w], [false, w], ['refused', w], [true, w], ['refused', w], ['done', x], w, [true, w], [true, w], ['done', y], ['refused', y], [false, y]]);
    expect(sha(rules)).toBe('2ab05fa65b3dbd07');
  });
});

describe('an offer', () => {
  it('changes nothing until the visitor says yes', async () => {
    const it = page();
    const before = [it.code, JSON.stringify(it.scene), it.held.size];
    await it.rehearse(ALL[0]);
    await it.does('mend0');
    expect(it.offered).toEqual({ part: 'Strike wheel', property: 'teeth', value: 10, was: 20, beats: 540 });
    expect([it.code, JSON.stringify(it.scene), it.held.size]).toEqual(before);
  });
  it('is taken back by another rehearsal, and one that passed before it no longer counts', async () => {
    const it = page();
    await it.rehearse(ALL[0]);
    await it.does('mend0');
    expect(it.offered).not.toBeNull();
    await it.rehearse(ALL[2]);
    expect(it.offered).toBeNull();
    await it.does('mend0');
    expect(it.offered).toBeNull();
  });
  it('is not made when the action that would make it breaks', async () => {
    const it = new Page([pins, change('state.said = "asked" mend("Strike wheel", "teeth", 10)', 'mend("Strike wheel", "teeth", 10) state.beats = 1 / state.blows', own), rules].join('\n'));
    await it.rehearse(ALL[0]);
    await expect(it.does('mend0')).rejects.toThrow();
    expect(it.offered).toBeNull();
  });
  it('can be made by a scene that finds itself wrong, tries a change and offers it', async () => {
    const heals = change('state.said = failed }', 'state.said = failed  if (rehearse("Strike wheel", "teeth", 20, 540)) { mend("Strike wheel", "teeth", 20) } }', plus);
    const it = new Page([change('teeth: 20 size', 'teeth: 19 size', bell), heals, rules].join('\n'));
    let state = { ...it.scene.behavior.state, beats: 210, blows: 13 };
    await new Watch(it.scene.behavior, it.itself).look(state, () => state, (after) => void (state = after));
    expect(state).toMatchObject({ alarms: 1, said: 'strikes the minute' });
    expect(it.offered).toEqual({ part: 'Strike wheel', property: 'teeth', value: 20, was: 19, beats: 540 });
    const { part, property, value } = it.offered!;
    const { body } = await post({ open: it.code, mend: { part, property, value } });
    expect(body.code).toBe([bell, heals, rules].join('\n'));
  });
  it('says what it would change, for how long it was tried, and is nothing when it is not whole', () => {
    const offer = { part: 'Strike wheel', property: 'teeth', value: 20, was: 19, beats: 540 };
    expect(mendAsk(mendIn(offer)!)).toBe('This scene offers to change itself. Strike wheel: teeth from 19 to 20. A copy with that change stayed right for 540 beats. It has not been tried for longer.');
    for (const odd of [null, undefined, 'x', {}, { ...offer, part: '' }, { ...offer, value: '20' }, { ...offer, beats: NaN }]) expect(mendIn(odd)).toBeNull();
  });
});

describe('the server, told yes', () => {
  const code = [pins, own, rules].join('\n');
  it('changes that one number of the scene, and refuses anything else', async () => {
    const good = { part: 'Strike wheel', property: 'teeth', value: 10 };
    expect(mendedCode(code, good)).toBe(change('teeth: 20 size', 'teeth: 10 size', code));
    for (const odd of [null, {}, { ...good, part: 'Nobody' }, { ...good, property: 'geometry' }, { ...good, value: '10' }, { ...good, value: null }, { part: 'Count wheel', property: 'teeth', value: 1 }])
      expect(await post({ open: code, mend: odd })).toEqual({ status: 400, body: { message: "Studio couldn't make that change. Your scene was not changed." } });
    expect((await post({ open: bell, mend: good })).status).toBe(400); // no files of its own, so it offered nothing
    expect((await post({ open: [bell, plus, rules].join('\n'), mend: good })).status).toBe(400); // it cannot be run
  });
});

describe('a scene that mends', () => {
  it('is all read, and refused with the line when the change is not there or not written out', () => {
    expect(readScene([bell, own, rules].join('\n'))).toMatchObject({ ok: true, missing: [] });
    const wrong = (inside: string) => readScene([bell, change('action noticed', `action odd() { ${inside} }\n    action noticed`, plus), rules].join('\n'));
    for (const [inside, says] of [
      ['mend("Strike whel", "teeth", 20)', 'mend needs one part called "Strike whel"'],
      ['mend("Strike wheel", "teeth", state.beats)', 'written out: mend("Wheel", "teeth", 20)'],
      ['mend("Strike wheel", "teeth")', '"mend" takes 3, and is given 2'],
    ]) expect(wrong(inside)).toMatchObject({ ok: false, file: 'bell.hsplus', line: 6, wrong: expect.stringContaining(says) });
  });
});
