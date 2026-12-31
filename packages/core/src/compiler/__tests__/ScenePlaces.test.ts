/**
 * "On top of" and "next to" (docs/proposals/on-top-of-and-next-to.md, approved 2026-12-22).
 * Whether the sizes used here are the ones the window draws is held by r3f-renderer's
 * scenePlaces.test.ts, which measures the real shapes.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';
import { planeLiesFlat } from '../ScenePlaces';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';

function read(body: string) {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  const root = toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode;
  const all: R3FNode[] = [];
  /** Parts are placed from what they belong to. Nothing here that has parts is turned. */
  const owner = new Map<R3FNode, R3FNode>();
  const walk = (n: R3FNode) => (all.push(n), (n.children ?? []).forEach((c) => (n.type === 'mesh' && owner.set(c, n), walk(c))));
  walk(root);
  const inScene = (n: R3FNode): number[] | undefined => {
    const [own, from] = [n.props.position as number[] | undefined, owner.get(n)];
    return own && from ? own.map((x, i) => x + (inScene(from)?.[i] ?? 0)) : own;
  };
  const get = (id: string) => all.find((n) => n.id === id)!;
  return {
    at: (id: string) => inScene(get(id)),
    left: (id: string) => (get(id) as { placeLeftOut?: string[] }).placeLeftOut,
  };
}
const thing = (id: string, more = '', shape = 'box') => `object "${id}" { geometry: "${shape}" ${more} }`;
const TABLE = thing('Table', 'position: [2, 0.5, 0] scale: [2, 1, 1]');
const near = (got: number[] | undefined, want: number[]) => {
  expect(got).toHaveLength(3);
  want.forEach((n, i) => expect(got![i], `${JSON.stringify(got)} should be ${JSON.stringify(want)}`).toBeCloseTo(n, 5));
};

describe('on_top_of', () => {
  it('stands a thing on the middle of the other, from their real sizes', () => {
    const s = read(`${TABLE}\n${thing('Lamp', 'on_top_of: "Table"', 'sphere')}`);
    near(s.at('Lamp'), [2, 1.5, 0]);
    expect(s.left('Lamp')).toBeUndefined();
  });
  it('follows a taller table', () => {
    near(read(`${thing('Table', 'position: [2, 1, 0] scale: [2, 2, 1]')}\n${thing('Lamp', 'on_top_of: "Table" scale: 0.5')}`).at('Lamp'), [2, 2.25, 0]);
  });
  it('keeps left/right and forward/back when they are given, and works out only the height', () => {
    const s = read(`${TABLE}\n${thing('A', 'on_top_of: "Table" scale: 0.2 position: [1.5, 9, 0.2]')}\n${thing('B', 'on_top_of: "Table" scale: 0.2 position: [2.5, 0, -0.2]')}`);
    near(s.at('A'), [1.5, 1.1, 0.2]);
    near(s.at('B'), [2.5, 1.1, -0.2]);
    expect([s.left('A'), s.left('B')]).toEqual([undefined, undefined]);
  });
  it('is not done when the numbers are not over the other thing: it would hang in the air', () => {
    const s = read(`${TABLE}\n${thing('A', 'on_top_of: "Table" position: [-3, 0.5, 0]')}`);
    near(s.at('A'), [-3, 0.5, 0]);
    expect(s.left('A')).toEqual(['on_top_of']);
  });
  it('stacks, in whatever order it is written', () => {
    const parts = [thing('Book', 'on_top_of: "Box" scale: [0.3, 0.1, 0.3]'), thing('Box', 'on_top_of: "Table" scale: 0.4'), TABLE];
    for (const order of [parts, [...parts].reverse(), [parts[1], parts[2], parts[0]]]) {
      const s = read(order.join('\n'));
      near(s.at('Box'), [2, 1.2, 0]);
      near(s.at('Book'), [2, 1.45, 0]);
    }
  });
  it('stands on a flat plane, and on a turned box at its highest point', () => {
    near(read(`${thing('Floor', 'position: [0, 0.2, 0] scale: [9, 1, 9]', 'plane')}\n${thing('A', 'on_top_of: "Floor"')}`).at('A'), [0, 0.7, 0]);
    near(read(`${thing('Wall', 'width: 2 height: 3', 'plane')}\n${thing('A', 'on_top_of: "Wall"')}`).at('A'), [0, 2, 0]);
    near(read(`${thing('Tilt', 'rotation: [0, 0, 45]')}\n${thing('A', 'on_top_of: "Tilt"')}`).at('A'), [0, Math.SQRT1_2 + 0.5, 0]);
  });
});

describe('next_to', () => {
  it('stands beside it on the same ground, with a small gap; right unless it says', () => {
    const at = (more: string) => read(`${TABLE}\n${thing('Dog', `scale: 0.4 ${more}`)}`).at('Dog');
    near(at('next_to: "Table"'), [3.3, 0.2, 0]);
    near(at('next_to: ["Table", "right"]'), [3.3, 0.2, 0]);
    near(at('next_to: ["Table", "left"]'), [0.7, 0.2, 0]);
    near(at('next_to: ["Table", "front"]'), [2, 0.2, 0.8]);
    near(at('next_to: ["Table", "behind"]'), [2, 0.2, -0.8]);
  });
  it('does not use a position beside it, and says so', () => {
    const s = read(`${TABLE}\n${thing('Dog', 'scale: 0.4 next_to: "Table" position: [9, 9, 9]')}`);
    near(s.at('Dog'), [3.3, 0.2, 0]);
    expect(s.left('Dog')).toEqual(['position']);
  });
  it('together with on_top_of: on the one, beside the other', () => {
    const s = read(`${TABLE}\n${thing('Plate', 'on_top_of: "Table" scale: [0.4, 0.1, 0.4]')}\n${thing('Cup', 'on_top_of: "Table" next_to: "Plate" scale: 0.2')}`);
    near(s.at('Cup'), [2.4, 1.1, 0]);
    expect(s.left('Cup')).toBeUndefined();
  });
  it('together, when beside would be off the edge: not done', () => {
    const s = read(`${TABLE}\n${thing('Plate', 'on_top_of: "Table" scale: [1.9, 0.1, 0.4]')}\n${thing('Cup', 'on_top_of: "Table" next_to: "Plate" scale: 0.2')}`);
    expect(s.at('Cup')).toBeUndefined();
    expect(s.left('Cup')).toEqual(['on_top_of', 'next_to']);
  });
});

describe('groups and parts', () => {
  it('measures a whole group, and a thing inside a moved, turned and sized group', () => {
    const g = `spatial_group "Set" { position: [0, 1, 0] rotation: [0, 90, 0] scale: 2\n ${thing('Low', '')}\n ${thing('High', 'position: [1, 1, 0]')} }`;
    near(read(`${g}\n${thing('A', 'on_top_of: "Set"')}`).at('A'), [0, 4.5, -1]);
    near(read(`${g}\n${thing('A', 'on_top_of: "Low"')}`).at('A'), [0, 2.5, 0]);
  });
  it('places a thing that is itself inside a turned group', () => {
    const s = read(`${TABLE}\nspatial_group "G" { position: [5, 0, 0] rotation: [0, 180, 0] scale: 2\n ${thing('A', 'on_top_of: "Table" scale: 0.25')} }`);
    near(s.at('A'), [1.5, 0.625, 0]);
  });
  it('carries the parts written inside a thing along with it', () => {
    const s = read(`${thing('Rug', 'position: [3, 0.1, 0] scale: [4, 0.2, 4]')}\nobject "Desk" { geometry: "box" position: [0, 1, 0] scale: [1, 0.2, 1]\n ${thing('Leg', 'position: [0, -0.55, 0] scale: [0.1, 0.9, 0.1]')}\n on_top_of: ["x"] }`.replace('on_top_of: ["x"]', 'next_to: "Rug"'));
    near(s.at('Desk'), [5.6, 1, 0]);
    near(s.at('Leg'), [5.6, 0.45, 0]);
  });
  it('waits for what it stands on to be in its own place: a member of a group, or a part', () => {
    const member = `spatial_group "G" {\n ${thing('Low')}\n ${thing('High', 'on_top_of: "Low"')} }`;
    near(read(`${thing('A', 'on_top_of: "G"')}\n${member}`).at('A'), [0, 2, 0]);
    const desk = `object "Desk" { geometry: "box" next_to: "Table"\n ${thing('Shelf', 'position: [0, 2, 0]')} }`;
    for (const body of [`${thing('A', 'on_top_of: "Shelf"')}\n${desk}\n${TABLE}`, `${TABLE}\n${desk}\n${thing('A', 'on_top_of: "Shelf"')}`]) {
      near(read(body).at('Shelf'), [3.6, 2.5, 0]); // up half: the desk stands on the table's ground
      near(read(body).at('A'), [3.6, 3.5, 0]);
    }
  });
  it('a part with a place of its own does not go along', () => {
    const desk = `object "Desk" { geometry: "box" next_to: "Table"\n ${thing('Cup', 'on_top_of: "Rug" scale: 0.2 position: [-8.6, 0, 0]')} }`;
    const rug = thing('Rug', 'position: [-5, 0, 0] scale: [1, 0.2, 1]');
    for (const first of ['', thing('Early', 'on_top_of: "Cup"')]) near(read(`${first}\n${TABLE}\n${rug}\n${desk}`).at('Cup'), [-5, 0.2, 0]);
  });
  it('means the nearest of two with the same name, as when one design is used twice', () => {
    const table = (x: number) => `object "Set ${x}" { geometry: "box" scale: 0.1 position: [${x}, 0, 0]\n ${thing('Top', `position: [0, ${x}, 0]`)}\n ${thing(`Cup ${x}`, 'on_top_of: "Top"')} }`;
    const s = read(`${table(2)}\n${table(6)}\n${thing('Far', 'on_top_of: "Top"')}`);
    near(s.at('Cup 2'), [2, 3, 0]);
    near(s.at('Cup 6'), [6, 7, 0]);
    expect(s.left('Far'), 'from outside there are two').toEqual(['on_top_of']);
  });
  it('stands a thing on the one it is written inside', () => {
    const s = read(`object "Table" { geometry: "box" position: [2, 0.5, 0]\n ${thing('Cup', 'on_top_of: "Table" scale: 0.2')}\n ${thing('Pot', 'on_top_of: "Table" next_to: "Cup" scale: 0.2')} }`);
    near(s.at('Cup'), [2, 1.1, 0]);
    near(s.at('Pot'), [2.3, 1.1, 0]);
  });
});

describe('when it cannot be done, nothing is guessed: it stays, and it is named', () => {
  const stays = (body: string, word: string, id = 'A') => {
    const s = read(body);
    near(s.at(id), [2, 7, 0]);
    expect(s.left(id)).toEqual([word]);
  };
  // Right over the table, so being off the edge is never the reason.
  const A = (word: string) => thing('A', `position: [2, 7, 0] ${word}`);
  it('no such name', () => stays(`${TABLE}\n${A('on_top_of: "Tabel"')}`, 'on_top_of'));
  it('the scene itself is not a thing', () => stays(`${TABLE}\n${A('on_top_of: "S"')}`, 'on_top_of'));
  it('two things with that name', () => stays(`${TABLE}\n${TABLE}\n${A('next_to: "Table"')}`, 'next_to'));
  it('two things with that name, to stand on', () => stays(`${TABLE}\n${TABLE}\n${A('on_top_of: "Table"')}`, 'on_top_of'));
  it('itself', () => stays(A('on_top_of: "A"'), 'on_top_of'));
  it('each on the other', () => {
    const s = read(`${A('on_top_of: "B"')}\n${thing('B', 'on_top_of: "C"')}\n${thing('C', 'on_top_of: "A"')}\n${thing('D', 'on_top_of: "A"')}`);
    near(s.at('A'), [2, 7, 0]);
    expect(['A', 'B', 'C'].map(s.left)).toEqual([['on_top_of'], ['on_top_of'], ['on_top_of']]);
    near(s.at('D'), [2, 8, 0]);
  });
  it('writing has no known size', () => stays(`text "Sign" { text: "HI" position: [2, 0, 0] }\n${A('on_top_of: "Sign"')}`, 'on_top_of'));
  it('a shape made of loose numbers has no known size', () =>
    ([['hull', 'blobs: [[0, 0, 0, 1]]'], ['spline', 'points: [[0, 0, 0], [0, 1, 0]]'], ['membrane', 'anchors: [[0, 0, 0]]']] as const).forEach(
      ([shape, more]) => stays(`${thing('Blob', `position: [2, 0, 0] ${more}`, shape)}\n${A('on_top_of: "Blob"')}`, 'on_top_of')
    ));
  it('written as an ability it is not this setting, and nothing is placed', () => {
    const s = read(`${TABLE}\n${thing('A', '@on_top_of("Table")')}`);
    expect([s.at('A'), s.left('A')]).toEqual([undefined, undefined]);
  });
  it('a side that is not one, and a name that is not a name', () => {
    stays(`${TABLE}\n${A('next_to: ["Table", "above"]')}`, 'next_to');
    stays(`${TABLE}\n${A('next_to: ["Table", "left", "right"]')}`, 'next_to');
    stays(`${TABLE}\n${A('on_top_of: 4')}`, 'on_top_of');
  });
  it('a stack far too tall, written top first, does not lose the scene', () => {
    const n = 3000;
    const stack = Array.from({ length: n }, (_, i) => thing(`T${i}`, i < n - 1 ? `on_top_of: "T${i + 1}"` : ''));
    const s = read(stack.join('\n'));
    expect(Array.from({ length: n }, (_, i) => s.left(`T${i}`)).filter(Boolean).length).toBeGreaterThan(0);
    near(read(stack.slice(-100).join('\n')).at('T2900'), [0, 99, 0]);
    near(read(stack.reverse().join('\n')).at('T0'), [0, n - 1, 0]);
  });
  it('a scene that asks for far too much measuring still answers quickly', () => {
    const many = Array.from({ length: 1500 }, (_, i) => thing(`T${i}`, 'on_top_of: "G"')).join('\n');
    const t = performance.now();
    const s = read(`spatial_group "G" {\n${Array.from({ length: 1500 }, (_, i) => thing(`P${i}`)).join('\n')}\n}\n${many}`);
    expect(performance.now() - t).toBeLessThan(5000);
    expect(s.left('T0')).toBeUndefined();
    expect(s.left('T1499')).toEqual(['on_top_of']);
  });
});

it('a scene without the words is left exactly as it was', () => {
  const s = read(`${TABLE}\n${thing('A')}`);
  expect(s.at('A')).toBeUndefined();
  expect(s.left('A')).toBeUndefined();
});

describe('a plane lies like a floor or stands like a wall (docs/guides/objects.md, "Planes")', () => {
  const TURN = [0, 90, 0];
  it.each([
    ['nothing said', {}, true, false],
    ['one number', { scale: 6 }, true, false],
    ['a floor', { scale: [20, 1, 20] }, true, true],
    ['a thin floor', { scale: [8, 0.1, 6] }, true, true],
    ['a sign with no thickness', { scale: [4, 2, 1] }, false, false],
    ['a thin sign', { scale: [4, 2, 0.1] }, false, false],
    ['a low sign', { scale: [2, 0.5, 1] }, false, false],
    ['a low sign, one wide', { scale: [1, 0.5, 1] }, false, false],
    ['a high sign', { scale: [0.8, 2, 1] }, false, false],
    ['a sign one high', { scale: [3, 1, 1] }, false, false],
    ['a square one', { scale: [1, 1, 1] }, true, false],
    ['a height', { width: 2, height: 1 }, false, false],
    ['a height beside a floor', { height: 1, scale: [20, 1, 20] }, false, false],
  ])('%s', (_, props, lies, liesThenTurns) => {
    expect(planeLiesFlat(props)).toBe(lies);
    expect(planeLiesFlat({ ...props, rotation: TURN })).toBe(liesThenTurns);
  });
  it('takes no notice of a turn or a size it can not read', () => {
    expect(planeLiesFlat({ rotation: 'left' })).toBe(true);
    expect(planeLiesFlat({ scale: ['a', 1, 1] })).toBe(true);
    expect(planeLiesFlat({ scale: [2, 0.5] })).toBe(true);
  });
});
