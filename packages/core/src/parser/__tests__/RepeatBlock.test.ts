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
