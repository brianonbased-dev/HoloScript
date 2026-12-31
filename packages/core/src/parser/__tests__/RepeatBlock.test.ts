/** `repeat 15 { turn: 30 move: [0, 0.2, 0] object … }` means what typing every copy out would mean (docs/proposals/repeat.md). */
import { describe, expect, it, vi } from 'vitest';
import { Euler, Matrix4, Vector3 } from 'three';
import { parseHolo } from '../HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../../compiler/SceneIRCompiler';

vi.mock('../../compiler/identity/AgentRBAC', async (original) => ({
  ...(await original<object>()),
  getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
}));

type Three = [number, number, number];
const CUBE = 'geometry: "cube"';
const read = (inside: string) => parseHolo(`composition "R" {\n${inside}\n}`);
const wrong = (inside: string) => (read(inside).errors ?? []).map(({ message }) => message).join(' ');
function drawn(inside: string): R3FNode[] {
  const result = read(inside);
  expect(result.errors).toEqual([]);
  const all: R3FNode[] = [];
  const look = (node: R3FNode) => (node.type === 'mesh' && all.push(node), node.children?.forEach(look));
  look(new SceneIRCompiler().compileComposition(result.ast as never));
  return all;
}
const places = (inside: string) => drawn(inside).map(({ props }) => ((props.position ?? [0, 0, 0]) as Three).map((n) => +n.toFixed(3) + 0));
const names = (inside: string) => drawn(inside).map(({ id }) => id);

describe('repeat', () => {
  it('makes a row, a ring, a spiral and a grid', () => {
    expect(places(`repeat 3 { move: [2, 0, 0] object "A" { ${CUBE} } }`)).toEqual([[0, 0, 0], [2, 0, 0], [4, 0, 0]]);
    expect(places(`repeat 4 { turn: 90 object "A" { ${CUBE} position: [1, 0, 0] } }`)).toEqual([[1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, 0, 1]]);
    expect(places(`repeat 3 { turn: 90 move: [0, 0.2, 0] object "A" { ${CUBE} position: [1, 0.1, 0] } }`)).toEqual([[1, 0.1, 0], [0, 0.3, -1], [-1, 0.5, 0]]);
    expect(names(`repeat 2 { move: [0, 0, 1] repeat 2 { move: [1, 0, 0] object "A" { ${CUBE} } } }`)).toEqual(['A 1 1', 'A 2 1', 'A 1 2', 'A 2 2']);
  });
  it('turns each copy as three.js would turn the whole of it, whatever way it was turned already', () => {
    const rad = (turn: Three) => new Euler(...(turn.map((n) => (n * Math.PI) / 180) as Three));
    for (const turn of [[0, 15, 0], [20, 30, 40], [90, 0, 45], [0, 90, 10], [-170, 80, 5]] as Three[]) {
      const copies = drawn(`repeat 5 { turn: 37 object "A" { ${CUBE} position: [1, 2, 3] rotation: [${turn}] } }`);
      expect(copies).toHaveLength(5);
      copies.forEach(({ props }, i) => {
        const want = new Matrix4().makeRotationY((37 * i * Math.PI) / 180).multiply(new Matrix4().makeRotationFromEuler(rad(turn)).setPosition(1, 2, 3));
        const got = new Matrix4().makeRotationFromEuler(rad(props.rotation as Three)).setPosition(new Vector3(...(props.position as Three)));
        got.elements.forEach((n, at) => expect(n).toBeCloseTo(want.elements[at], 4));
      });
    }
  });
  it('has things on top of their own copy, and refuses copies that would all stand in one place', () => {
    expect(places(`repeat 2 { move: [3, 0, 0] object "A" { ${CUBE} position: [0, 0.5, 0] } object "B" { ${CUBE} on_top_of: "A" } }`)).toEqual([[0, 0.5, 0], [0, 1.5, 0], [3, 0.5, 0], [3, 1.5, 0]]);
    expect(wrong(`object "Base" { ${CUBE} } repeat 2 { move: [3, 0, 0] object "A" { ${CUBE} on_top_of: "Base" } }`)).toMatch(/every "A" would stand in the same place/);
  });
  it('works with templates: used in it, and inside one that is used twice', () => {
    expect(places(`template "T" { ${CUBE} } repeat 2 { move: [1, 0, 0] object "A" using "T" { } }`)).toEqual([[0, 0, 0], [1, 0, 0]]);
    expect(names(`template "Ring" { ${CUBE} repeat 2 { turn: 180 object "Leg" { ${CUBE} } } } object "R" using "Ring" { } object "S" using "Ring" { }`)).toEqual(['R', 'Leg 1', 'Leg 2', 'S', 'Leg 1', 'Leg 2']);
  });
  describe('a part of a template that is changed in it is changed in every copy', () => {
    const COW = `template "Cow" { object "Trunk" { geometry: "capsule" color: "#ffffff" object "Spot" { geometry: "sphere" color: "#000000" } } object "Head" { geometry: "sphere" color: "#ffffff" } }`;
    /** Each thing that is drawn, with its colour and what it is made of. */
    const seen = (inside: string) => drawn(inside).map(({ id, props }) => [id, props.color, props.size ?? props.hsType]);
    const cows = (own: string, move = 'move: [2, 0, 0]') => `repeat 3 { ${move} object "Cow" using "Cow" { position: [0, 0, 0] ${own} } }`;
    /** The same, with every cow typed out. */
    const typed = (own: string) => [1, 2, 3].map((n) => `object "Cow ${n}" using "Cow" { position: [${(n - 1) * 2}, 0, 0] ${own} }`).join(' ');

    it('three brown cows are brown, with no parts too many and nothing to warn of', () => {
      const brown = COW + cows('object "Trunk" { color: "#aa7744" }');
      expect(read(brown).warnings).toEqual([]);
      const all = seen(brown);
      expect(all.map(([id]) => id)).toEqual([1, 2, 3].flatMap((n) => [`Cow ${n}`, 'Trunk', 'Spot', 'Head']));
      expect(all.filter(([id]) => id === 'Trunk').map(([, color]) => color)).toEqual(['#aa7744', '#aa7744', '#aa7744']);
      expect(all.filter(([id]) => id === 'Head').map(([, color]) => color)).toEqual(['#ffffff', '#ffffff', '#ffffff']);
    });
    it.each([
      ['a part', 'object "Trunk" { color: "#aa7744" }'],
      ['one whose shape is said too', 'object "Trunk" { geometry: "box" color: "#aa7744" }'],
      ['a part of a part', 'object "Trunk" { object "Spot" { color: "#aa7744" } }'],
      ['a part, and something stands on it', 'object "Trunk" { color: "#aa7744" } object "Hat" { geometry: "cone" on_top_of: "Trunk" }'],
    ])('as if each were typed out: %s', (_what, own) => {
      const added = (text: string) => drawn(text).map(({ id, props }) => [id.replace(/^Hat \d$/, 'Hat'), props.color, props.position, props.geometry, props.placeLeftOut]);
      expect(added(COW + cows(own))).toEqual(added(COW + typed(own)));
      // The template may come later in the text.
      expect(added(cows(own) + COW)).toEqual(added(COW + typed(own)));
    });
    it('in a template made with a template, down to one part of it', () => {
      const JERSEY = `${COW} template "Jersey" { object "Body" using "Cow" { object "Trunk" { color: "#aa7744" } } }`;
      const all = seen(`${JERSEY} repeat 2 { move: [2, 0, 0] object "Ana" using "Jersey" { object "Body" { object "Trunk" { object "Spot" { color: "red" } } } } }`);
      expect(all.filter(([id]) => id === 'Trunk' || id === 'Spot').map(([id, color]) => [id, color])).toEqual([['Trunk', '#aa7744'], ['Spot', 'red'], ['Trunk', '#aa7744'], ['Spot', 'red']]);
    });
    it('in a repeat in a repeat, in a group, and in a template that repeats', () => {
      const one = 'object "Cow" using "Cow" { object "Trunk" { color: "#aa7744" } }';
      for (const text of [
        `repeat 2 { move: [0, 0, 2] repeat 2 { move: [2, 0, 0] ${one} } }`,
        `repeat 4 { move: [0, 0, 2] object "Pen" { ${CUBE} ${one} } }`,
        `template "Herd" { repeat 2 { move: [2, 0, 0] ${one} } } object "A" using "Herd" { } object "B" using "Herd" { }`,
      ]) {
        const all = seen(COW + text);
        expect(read(COW + text).warnings).toEqual([]);
        expect(all.filter(([id]) => id === 'Trunk').map(([, color]) => color)).toEqual(Array(4).fill('#aa7744'));
        expect(all.filter(([id]) => String(id).startsWith('Trunk'))).toHaveLength(4);
      }
    });
    it('and one that the template repeats is found by its number', () => {
      const STAIR = `template "Stair" { repeat 2 { move: [0, 1, 0] object "Step" { ${CUBE} color: "#ffffff" } } }`;
      expect(seen(`${STAIR} repeat 2 { move: [3, 0, 0] object "S" using "Stair" { object "Step 2" { color: "red" } } }`).map(([id, color]) => [id, color])).toEqual([1, 2].flatMap((n) => [[`S ${n}`, undefined], ['Step 1', '#ffffff'], ['Step 2', 'red']]));
    });
    it('what is not a part of it keeps its number, and is followed by it', () => {
      const text = `${COW} repeat 2 { move: [4, 0, 0] object "Trunk" { ${CUBE} position: [0, 0, 5] } object "Case" { ${CUBE} next_to: "Trunk" } object "Cow" using "Cow" { object "Trunk" { color: "red" } object "Bell" { ${CUBE} } object "Tag" { ${CUBE} on_top_of: "Bell" } } }`;
      const all = drawn(text);
      expect(all.map(({ id }) => id)).toEqual([1, 2].flatMap((n) => [`Trunk ${n}`, `Case ${n}`, `Cow ${n}`, 'Trunk', 'Spot', 'Head', `Bell ${n}`, `Tag ${n}`]));
      expect(all.filter(({ id }) => /Case|Tag/.test(id)).map(({ props }) => [props.placeLeftOut, props.position])).toEqual([
        [undefined, [1.1, 0, 5]], [undefined, [0, 1, 0]], [undefined, [5.1, 0, 5]], [undefined, [0, 1, 0]],
      ]);
    });
    it.each([
      ['beside the cow', 'object "Pen" { geometry: "cube" object "Cow" using "Cow" { object "Trunk" { color: "red" } } object "Hat" { geometry: "cube" on_top_of: "Trunk" } }'],
      ['in the cow, with another Trunk beside her', 'object "Trunk" { geometry: "cube" position: [0, 7, 0] } object "Cow" using "Cow" { position: [0, 0, 0] object "Trunk" { color: "red" } object "Hat" { geometry: "cube" on_top_of: "Trunk" } }'],
    ])('what stands on such a part finds it in its own copy: %s', (_where, inside) => {
      const hats = (text: string) => drawn(COW + text).filter(({ id }) => id.startsWith('Hat')).map(({ props }) => [props.placeLeftOut, props.position]);
      const [one] = hats(inside);
      expect(one[0]).toBeUndefined();
      expect((one[1] as Three)[1]).toBeGreaterThan(0.5);
      expect(hats(`repeat 2 { move: [4, 0, 0] ${inside} }`)).toEqual([one, one]);
    });
    it('leaves nothing of how it was done in what is read', () => {
      const look = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        expect(Object.getOwnPropertySymbols(value)).toEqual([]);
        Object.values(value).forEach(look);
      };
      look(read(COW + cows('object "Trunk" { color: "red" } object "Bell" { geometry: "box" }')).ast);
    });
  });
  it('says so when a place or a turn is only in the template, wherever that is written', () => {
    const T = `template "T" { ${CUBE} position: [2, 0, 0] rotation: [0, 10, 0] }`;
    const A = 'repeat 2 { turn: 90 object "A" using "T" { } }';
    for (const text of [T + A, A + T]) expect(wrong(text)).toMatch(/say the position of "A".*say the rotation of "A"/);
    expect(read(`${T} repeat 2 { turn: 90 object "A" using "T" { position: [1, 0, 0] rotation: [0, 0, 0] } }`).success).toBe(true);
  });
  it('names what it cannot do', () => {
    for (const count of [0, 2.5, 1001]) expect(wrong(`repeat ${count} { object "A" { ${CUBE} } }`)).toMatch(/whole number from 1 to 1000/);
    expect(wrong(`repeat 900 { repeat 900 { object "A" { ${CUBE} } } }`)).toMatch(/5000 things at most/);
    expect(wrong('repeat 2 { point_light "L" { intensity: 1 } }')).toMatch(/holds objects, more repeats/);
    expect(wrong(`repeat 2 { turn: "far" object "A" { ${CUBE} } }`)).toMatch(/number of degrees/);
    expect(wrong(`repeat 2 { move: 3 object "A" { ${CUBE} } }`)).toMatch(/three numbers/);
  });
  it('leaves the word free as the name of a setting', () => {
    expect(read(`object "A" { ${CUBE} repeat: 3 }`).success).toBe(true);
  });
});
