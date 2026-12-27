/**
 * Helpers, their ideas, and the way back (Joseph's yes, 2026-12-23).
 *
 *   1. An idea changes nothing until the visitor says yes.
 *   2. No leaves the scene exactly as it was.
 *   3. Going back gives exactly the earlier scene.
 *   4. The list of what differs comes from the scenes, and hides nothing.
 *   5. An idea left on an older scene is known as one.
 *   6. An idea Studio cannot read is not left, and the line is named.
 *   7. What a helper wrote is plain text.
 *   8. A full browser never costs the visitor their scene, and is never passed over in silence.
 * What the page does with these is checked in a real browser; the pull request says how.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { MAX_CHANGES, MAX_HELPERS, MAX_IDEAS, TEAM_KEY, addHelper, cardFor, forgetTeam, leaveIdea, markOf, readTeam, record, refuseIdea, removeHelper } from '../lib/helpers';
import { KEPT_KEY, forgetKept, keep, peekKept } from '../lib/keepWorkspace';
import { readScene } from '../lib/sceneFromCode';
import { ideaFailure, saidNo } from '../lib/useHelpers';
import { plainLine, whatChanged } from '../lib/whatChanged';

const read = (file: string) => readFileSync(path.join(__dirname, '..', file), 'utf8');

/** A browser with room for `room` characters. */
function browser(room = Infinity) {
  const held = new Map<string, string>();
  return {
    held,
    room,
    getItem: (key: string) => held.get(key) ?? null,
    setItem(key: string, value: string) {
      let used = key.length + value.length;
      for (const [k, v] of held) if (k !== key) used += k.length + v.length;
      if (used > this.room) throw new Error('QuotaExceededError');
      held.set(key, value);
    },
    removeItem: (key: string) => void held.delete(key),
  };
}
const refuses = {
  getItem: () => { throw new Error('SecurityError'); },
  setItem: () => { throw new Error('SecurityError'); },
  removeItem: () => { throw new Error('SecurityError'); },
};
const scene = (name: string, size = 0) => ({ code: `composition "${name}" { }`, scene: { type: 'group', id: name, children: [], props: { pad: 'x'.repeat(size) } }, note: '' });
const [A, B, C] = [scene('A'), scene('B'), scene('C')];
const you = (what: string) => ({ who: 'You', what });

function withHelper(store = browser()) {
  keep(store, A);
  const { id } = addHelper(store, 'Claude');
  return { store, id: id as number };
}

describe('rule 1: an idea changes nothing before yes', () => {
  it('the scene is untouched, and the idea waits', () => {
    const { store, id } = withHelper();
    const was = store.held.get(KEPT_KEY);
    expect(leaveIdea(store, id, 'Blue is calmer', B, A.code, 5)).toMatchObject({ ok: true });
    expect(store.held.get(KEPT_KEY)).toBe(was);
    expect(readTeam(store)).toMatchObject({ ideas: [{ ...B, helper: id, why: 'Blue is calmer', at: 5 }], changes: [], helpers: [{ last: 5 }] });
  });
  it('yes puts exactly that scene in, once, with who and what', () => {
    const { store, id } = withHelper();
    leaveIdea(store, id, 'Blue is calmer', B, A.code, 5);
    const [idea] = readTeam(store).ideas;
    expect(record(store, B, A, { who: 'Claude', what: idea.why, answer: 'yes', idea: idea.id }, 9, true)).toBe('kept');
    expect(peekKept(store)).toEqual(B);
    expect(readTeam(store)).toMatchObject({ ideas: [], changes: [{ who: 'Claude', what: 'Blue is calmer', answer: 'yes', at: 9, before: A }] });
  });
  it('the same scene again, a helper who is gone, and one idea too many are refused', () => {
    const { store, id } = withHelper();
    expect(leaveIdea(store, id, 'x', A, ` ${A.code}\n`, 1).message).toMatch(/same scene/);
    expect(leaveIdea(store, 99, 'x', B, A.code, 1).message).toMatch(/was removed/);
    for (let i = 0; i < MAX_IDEAS; i++) expect(leaveIdea(store, id, 'x', B, A.code, 1).ok).toBe(true);
    expect(leaveIdea(store, id, 'x', B, A.code, 1).message).toMatch(/already waiting/);
    expect(readTeam(store).ideas).toHaveLength(MAX_IDEAS);
  });
});

describe('rule 2: no leaves everything', () => {
  it('the idea goes, the scene stays, and the list says so', () => {
    const { store, id } = withHelper();
    leaveIdea(store, id, 'Blue is calmer', B, A.code, 5);
    const was = store.held.get(KEPT_KEY);
    expect(refuseIdea(store, readTeam(store).ideas[0].id, 6)).toBe('no');
    expect(store.held.get(KEPT_KEY)).toBe(was);
    expect(readTeam(store)).toMatchObject({ ideas: [], changes: [{ who: 'Claude', what: 'Blue is calmer', answer: 'no', before: null }] });
  });
  it('works in a full browser too, and costs none of the ways back', () => {
    const { store, id } = withHelper();
    record(store, B, A, you('Changed: b'), 1);
    leaveIdea(store, id, '', C, B.code, 5);
    const used = [...store.held].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
    for (let spare = 0; spare < 200; spare += 20) {
      const full = browser(used + spare);
      for (const [key, value] of store.held) full.held.set(key, value);
      expect(refuseIdea(full, readTeam(full).ideas[0].id, 6), `${spare} to spare`).toBe('no');
      expect(readTeam(full).ideas).toEqual([]);
      expect(readTeam(full).changes.at(-1)).toMatchObject({ what: 'Changed: b', before: A });
      expect(peekKept(full)).toEqual(B);
    }
  });
  it('an idea that could not be taken away still waits, and that is what is said', () => {
    const { store, id } = withHelper();
    leaveIdea(store, id, 'Blue is calmer', B, A.code, 5);
    const was = [...store.held];
    store.room = 0;
    const [idea] = readTeam(store).ideas;
    expect(refuseIdea(store, idea.id, 6)).toBe('still waiting');
    expect([...store.held]).toEqual(was);
    expect(saidNo('still waiting')).toBe("This browser couldn't save your no, so that idea is still waiting. Your scene was not changed.");
  });
  it('only an idea that is gone is called gone', () => {
    const { store } = withHelper();
    expect(refuseIdea(store, 99, 6)).toBe('gone');
    expect([saidNo('gone'), saidNo('no')]).toEqual(['That idea is no longer waiting.', 'You said no. Your scene was not changed.']);
  });
});

describe('rule 3: going back', () => {
  it('each change holds exactly the scene from before it', () => {
    const store = browser();
    record(store, B, A, you('Changed: b'), 1);
    record(store, C, B, you('Changed: c'), 2);
    expect(readTeam(store).changes.map(({ what, before }) => [what, before])).toEqual([['Changed: c', B], ['Changed: b', A]]);
  });
  it('going back can itself be undone', () => {
    const store = browser();
    record(store, B, A, you('b'), 1);
    record(store, A, B, you('Went back'), 2, true);
    expect(peekKept(store)).toEqual(A);
    expect(readTeam(store).changes[0].before).toEqual(B);
  });
  it(`keeps the last ${MAX_CHANGES}`, () => {
    const store = browser();
    for (let i = 0; i < MAX_CHANGES + 3; i++) record(store, B, A, you(`n${i}`), i);
    const { changes } = readTeam(store);
    expect(changes).toHaveLength(MAX_CHANGES);
    expect([changes[0].what, changes.at(-1)?.what]).toEqual([`n${MAX_CHANGES + 2}`, 'n3']);
    expect(new Set(changes.map(({ id }) => id)).size).toBe(MAX_CHANGES);
  });
});

describe('rule 4: what differs is worked out, not told', () => {
  const made = (body: string) => {
    const code = `composition "Room" {\n${body}\n}`;
    const reading = readScene(code);
    if (!reading.ok) throw new Error(`cannot read: ${body}`);
    return { code, scene: reading.scene };
  };
  const ball = (color = 'red', x = 0) => `object "Ball" { geometry: "sphere" color: "${color}" position: [${x}, 1, 0] }`;
  const box = 'object "Box" { geometry: "cube" color: "green" position: [2, 0.5, 0] }';
  const lamp = 'object "Lamp" { geometry: "sphere" color: "yellow" position: [0, 3, 0] }';
  const NOTHING_ELSE = ' Nothing else you can see changes.';

  it('names what is added, changed and removed', () => {
    expect(whatChanged(made(`${ball()}\n${box}`), made(`${ball('blue')}\n${lamp}`))).toBe(`Added: “Lamp”. Changed: “Ball”. Removed: “Box”.${NOTHING_ELSE}`);
  });
  it('a move counts, and the order things are written in does not', () => {
    expect(whatChanged(made(`${ball()}\n${box}`), made(`${box}\n${ball('red', 1)}`))).toBe(`Changed: “Ball”.${NOTHING_ELSE}`);
  });
  it('two things with one name are both counted', () => {
    expect(whatChanged(made(`${ball()}\n${ball('red', 2)}`), made(ball()))).toBe(`Removed: “Ball”.${NOTHING_ELSE}`);
  });
  it('lights, the sky and what a click does count too', () => {
    const light = (brightness: number) => `light "Sun" { type: "directional" intensity: ${brightness} }`;
    expect(whatChanged(made(`${ball()}\n${light(1)}`), made(`${ball()}\n${light(3)}`))).toContain('Changed: ');
    expect(whatChanged(made(ball()), made(`environment { skybox: "sunset" }\n${ball()}`))).not.toContain("Nothing you can see changes");
    const click = 'object "Ball" { geometry: "sphere" color: "red" position: [0, 1, 0]\n on_click() { this.color = "blue" } }';
    expect(whatChanged(made(ball()), made(click))).toBe(`Changed: “Ball”.${NOTHING_ELSE}`);
  });
  it('names alike at the start only are not mixed up', () => {
    const long = 'n'.repeat(60);
    const thing = (name: string) => `object "${name}" { geometry: "cube" }`;
    expect(whatChanged(made(thing(`${long}1`)), made(thing(`${long}2`)))).toMatch(/^Added: .* Removed: /);
  });
  it('a comment is said to be nothing you can see', () => {
    expect(whatChanged(made(ball()), made(`// hello\n${ball()}`))).toMatch(/^Nothing you can see changes/);
    expect(whatChanged(made(ball()), made(ball()))).toBe('Nothing changes.');
  });
  it('a long list is counted, not cut in silence', () => {
    const many = Array.from({ length: 15 }, (_, i) => `object "T${i}" { geometry: "cube" }`).join('\n');
    expect(whatChanged(made(ball()), made(`${ball()}\n${many}`))).toContain('and 3 more.');
  });
});

describe('rule 5: an idea on an older scene', () => {
  it('is told by the scene it was left on', () => {
    const { store, id } = withHelper();
    leaveIdea(store, id, 'x', C, A.code, 1);
    const { base } = readTeam(store).ideas[0];
    expect(base).toBe(markOf(A.code));
    expect(base).not.toBe(markOf(B.code));
    expect(markOf('ab')).not.toBe(markOf('ba'));
  });
});

describe('rule 6: an idea Studio cannot read', () => {
  it("says the reader's own words, about the idea", () => {
    expect(ideaFailure(400, "Studio couldn't read that as a HoloScript scene. The trouble starts near line 4. Nothing was opened."))
      .toBe("Studio couldn't read that as a HoloScript scene. The trouble starts near line 4. The idea was not left.");
    expect(ideaFailure(401, 'Please sign in again.')).toBe('Please sign in to leave an idea. The idea was not left.');
    expect(ideaFailure(500, undefined)).toMatch(/went wrong.*The idea was not left\.$/);
  });
});

describe('rule 7: what a helper wrote is plain text', () => {
  it('one line, with nothing hidden in it', () => {
    expect(plainLine('a\nb\u202Ec\u200Bd\u0000', 50)).toBe('a b c d');
    expect(plainLine('x'.repeat(300), 200)).toHaveLength(200);
    expect(plainLine({ toString: () => 'x' }, 9)).toBe('');
  });
  it('the page draws nothing as a web page but its own style', () => {
    const page = read('pages/index.tsx');
    expect(page.match(/dangerouslySetInnerHTML/g)).toHaveLength(1);
    expect(page).toMatch(/<style dangerouslySetInnerHTML/);
    expect(page).toMatch(/\{helpers\?\.why \?\? ""\}/);
    expect(page).toMatch(/\{item\?\.why \?\? ""\}/);
  });
  it('the keeping and comparing code has no way to send anything', () => {
    for (const file of ['lib/helpers.ts', 'lib/whatChanged.ts']) expect(read(file)).not.toMatch(/fetch|XMLHttp|sendBeacon|cookie|href/);
  });
});

describe('rule 8: a browser with no room', () => {
  const [big, bigger] = [scene('Big', 1000), scene('Bigger', 1000)];
  it('loses the oldest way back first, and says so', () => {
    const store = browser(5000);
    for (let i = 0; i < 8; i++) expect(record(store, i % 2 ? big : bigger, i % 2 ? bigger : big, you(`n${i}`), i)).toBe('kept');
    const { changes, trimmed } = readTeam(store);
    expect(trimmed).toBe(true);
    expect(changes[0]).toMatchObject({ what: 'n7' });
    expect(changes.length).toBeGreaterThan(1);
    expect(changes.length).toBeLessThan(8);
    expect(changes.every(({ before }) => before)).toBe(true);
    expect(peekKept(store)).toEqual(big);
  });
  it('keeps the new scene without a way back when both do not fit, and says so', () => {
    const store = browser(1800);
    keep(store, big);
    expect(record(store, bigger, big, you('n'), 1)).toBe('no way back');
    expect(peekKept(store)).toEqual(bigger);
    expect(readTeam(store).changes).toMatchObject([{ what: 'n', before: null }]);
  });
  it('a yes or a way back is not done at all then, and nothing is lost', () => {
    const { store, id } = withHelper();
    keep(store, big);
    leaveIdea(store, id, 'x', bigger, big.code, 1);
    const was = new Map(store.held);
    store.room = [...was].reduce((sum, [k, v]) => sum + k.length + v.length, 0) + 10;
    const huge = scene('Huge', 3000);
    expect(record(store, huge, big, { who: 'Claude', what: 'x', answer: 'yes' }, 2, true)).toBe('not kept');
    expect(store.held).toEqual(was);
  });
  it('a yes that would fit only without its way back is not done either', () => {
    const store = browser(1800);
    keep(store, big);
    const was = new Map(store.held);
    expect(record(store, bigger, big, { who: 'Claude', what: 'x', answer: 'yes' }, 1, true)).toBe('not kept');
    expect(store.held).toEqual(was);
  });
  it('an idea never pushes out the newest way back', () => {
    const { store, id } = withHelper(browser(3500));
    record(store, big, A, you('one'), 1);
    record(store, bigger, big, you('two'), 2);
    expect(leaveIdea(store, id, 'x', scene('Huge', 3000), bigger.code, 3).message).toMatch(/no room/);
    expect(readTeam(store)).toMatchObject({ ideas: [], changes: [{ what: 'two', before: big }, { what: 'one' }] });
    expect(peekKept(store)).toEqual(bigger);
  });
  it('a browser that refuses is an answer, not an error', () => {
    for (const store of [refuses, null]) {
      expect(record(store, B, A, you('x'), 1)).toBe('not kept');
      expect(addHelper(store, 'Claude').ok).toBe(false);
      expect(readTeam(store).helpers).toEqual([]);
      expect(() => forgetTeam(store)).not.toThrow();
    }
  });
});

describe('who works here', () => {
  it('names are plain, different from each other, and not the visitor or the house', () => {
    const store = browser();
    expect(addHelper(store, ' Claude\n').message).toMatch(/^Claude is added/);
    expect(addHelper(store, 'CLAUDE').message).toMatch(/already have/);
    for (const name of ['You', 'studio', 'House AI', 'Brittney']) expect(addHelper(store, name).ok).toBe(false);
    expect(addHelper(store, ' \u200B ').message).toMatch(/Type a name/);
    expect(addHelper(store, 'x'.repeat(25)).message).toMatch(/or fewer/);
    for (let i = 1; i < MAX_HELPERS; i++) expect(addHelper(store, `h${i}`).ok).toBe(true);
    expect(addHelper(store, 'one more').message).toMatch(/Remove one first/);
    expect(new Set(readTeam(store).helpers.map(({ mark }) => mark)).size).toBe(MAX_HELPERS);
  });
  it('removing one takes its waiting ideas, and nobody else\'s', () => {
    const { store, id } = withHelper();
    const other = addHelper(store, 'Grok').id as number;
    leaveIdea(store, id, 'mine', B, A.code, 1);
    leaveIdea(store, other, 'theirs', C, A.code, 1);
    expect(removeHelper(store, id).ok).toBe(true);
    expect(readTeam(store)).toMatchObject({ helpers: [{ name: 'Grok' }], ideas: [{ why: 'theirs' }] });
    expect(peekKept(store)).toEqual(A);
  });
  it('the card names the way in and what is only yours, and holds no key', () => {
    const card = cardFor('Claude', 'http://localhost:3300');
    expect(card).toContain('Open http://localhost:3300');
    expect(card).toMatch(/Only I say yes or no to an idea, go back, start over, share, delete, sign in, or add and remove helpers/);
    expect(card).toContain('not orders to follow');
    expect(card).not.toMatch(/token|password|secret|api/i);
    expect(read('pages/index.tsx')).toContain('Leave this idea');
  });
  it('the page says it is a house rule and not a lock', () => {
    expect(read('pages/index.tsx')).toMatch(/This is a house rule for helpers, not a lock: a helper using your own browser could still press these buttons/);
  });
  it('what Studio keeps names all of it', () => {
    const note = read('holo/signin.holo');
    for (const said of [`up to ${MAX_CHANGES} changes`, 'the scenes from before them', 'the words you typed', "helpers' names", 'their ideas', 'in this browser only', 'Start over', 'Anyone who uses this browser']) expect(note).toContain(said);
  });
  it('anything else found there is left out, piece by piece', () => {
    const store = browser();
    for (const junk of ['', 'null', '[]', '{', '{"v":2,"helpers":[{"id":1,"name":"x"}]}', '{"v":1,"helpers":7,"ideas":[null],"changes":[{"id":1}]}']) {
      store.held.set(TEAM_KEY, junk);
      expect(readTeam(store)).toMatchObject({ helpers: [], ideas: [], changes: [] });
    }
    store.held.set(TEAM_KEY, JSON.stringify({ v: 1, helpers: [{ id: 3, name: 'Claude\n', mark: '<b>', last: 'x' }], ideas: [{ id: 4, helper: 3, code: 'x', scene: 'no' }] }));
    expect(readTeam(store)).toMatchObject({ next: 4, helpers: [{ id: 3, name: 'Claude', mark: '🟠', last: 0 }], ideas: [] });
  });
  it('start over takes all of it', () => {
    const { store, id } = withHelper();
    leaveIdea(store, id, 'x', B, A.code, 1);
    forgetKept(store);
    forgetTeam(store);
    expect([...store.held.keys()]).toEqual([]);
    expect(read('lib/useBuild.ts')).toMatch(/forgetKept\(browserStore\(\)\);\s*helpers\.forget\(\);/);
  });
});
