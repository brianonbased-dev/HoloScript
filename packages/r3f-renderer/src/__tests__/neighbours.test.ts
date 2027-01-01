/** Fruit beside fruit: rot goes over by touch, and the gas of a ripe apple hurries the rest (docs/proposals/fruit.md). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { gasNear } from '../utils/neighbours';
import { drawnFrom, gets, hurriedBy, ownOf, type Rots } from '../utils/rot';

const DAY = 86_400;
const SIZE = { apple: 0.036, orange: 0.036, strawberry: 0.016 } as const;
type Kind = keyof typeof SIZE;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
function propsOf(kind: Kind, more = '') {
  const { ast } = parseHolo(`composition "S" { object "It" { geometry: "sphere" radius: ${SIZE[kind]} material: "${kind}" ${more} } }`);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node).find(({ id }) => id === 'It')!.props;
}
const rotsOf = (kind: Kind) => propsOf(kind).madeOf.rots as Rots;
/** A cut on the side that is towards larger x. */
const CUT = (kind: Kind) => `cut { geometry: "box" scale: [0.01, 0.01, 0.01] position: [${SIZE[kind]}, 0, 0] }`;
function fruit(kind: Kind, name: string, x: number, more = ''): Mesh {
  const props = propsOf(kind, more);
  const mesh = new Mesh(new SphereGeometry(0.5, 32, 16), new MeshPhysicalMaterial());
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.setScalar(2 * SIZE[kind]);
  mesh.position.x = x;
  return mesh;
}
/** A name that is drawn that rot, and takes over that of others that easily. */
function named(kind: Kind, mould: number, touched: (n: number) => boolean = () => true): string {
  for (let i = 0; ; i++) if (ownOf(`${kind} ${i}`, rotsOf(kind)).mould === mould && touched(drawnFrom(`${kind} ${i}/touched`)())) return `${kind} ${i}`;
}
/** How much of each is still sound after so many days. */
function after(days: number, things: Mesh[], air: Partial<Air> = {}, heat = new Heat()): number[] {
  const root = new Scene().add(...things);
  for (let at = 0; at < days * DAY; at += 5000) heat.update(root, 0.1, { temperature: 20, humidity: 80, clock: 50_000, asked: true, ...air });
  return things.map((one) => heat.sound(one)!);
}
const beside = (a: Kind, b: Kind) => SIZE[a] + SIZE[b];

describe('rot goes over by touch', () => {
  it('from a cut apple with blue mould to a whole one that lies against it, and not to one a finger away', () => {
    const bad = fruit('apple', named('apple', 1), 0, CUT('apple'));
    const [touches, apart] = [fruit('apple', 'Next', beside('apple', 'apple')), fruit('apple', 'Far', -beside('apple', 'apple') - 0.01)];
    const [, one, other] = after(20, [bad, touches, apart]);
    expect(one).toBeLessThan(0.9);
    expect(other).toBe(1);
  });
  it('only once it has come to where they touch, and then it begins there', () => {
    const place = beside('apple', 'apple');
    const [early, late] = [1, -1].map((side) => {
      const heat = new Heat();
      const good = fruit('apple', 'Next', side * place);
      const [, sound] = after(14, [fruit('apple', named('apple', 1), 0, CUT('apple')), good], {}, heat);
      const { from } = (heat as unknown as { things: Map<Mesh, { rot: { from: Vector3 } }> }).things.get(good)!.rot;
      return { sound, from, side };
    });
    expect(early.sound).toBeLessThan(1);
    expect(early.from.distanceTo(new Vector3(-0.5, 0, 0))).toBeLessThan(0.01);
    expect(late.sound).toBe(1); // the cut is on its other side
  });
  it('begins where they touch on one that is turned as well', () => {
    const heat = new Heat();
    const good = fruit('apple', 'Next', beside('apple', 'apple'));
    good.quaternion.copy(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2));
    after(14, [fruit('apple', named('apple', 1), 0, CUT('apple')), good], {}, heat);
    const { from } = (heat as unknown as { things: Map<Mesh, { rot: { from: Vector3 } }> }).things.get(good)!.rot;
    expect(good.localToWorld(from.clone()).distanceTo(new Vector3(SIZE.apple, 0, 0))).toBeLessThan(0.001);
  });
  it('from a strawberry to an apple with grey mould, which both can get, and it looks like that', () => {
    const heat = new Heat();
    const apple = fruit('apple', named('apple', 0), beside('strawberry', 'apple'));
    const berry = fruit('strawberry', 'Berry', 0, CUT('strawberry'));
    // It has a bruise before, so that how it looks was made for its own rot.
    after(0.1, [apple], {}, heat);
    heat.hit({ mesh: apple, way: new Vector3(1, 0, 0), joules: 0.1 });
    after(0.5, [apple], {}, heat);
    expect((heat as unknown as { things: Map<Mesh, { rot: any }> }).things.get(apple)!.rot.look.told.rotMould.value).toBe(0);
    // Whichever comes first in the scene.
    const [sound] = after(20, [apple, berry], {}, heat);
    expect(sound).toBeLessThan(0.98);
    const { rot } = (heat as unknown as { things: Map<Mesh, { rot: any }> }).things.get(apple)!;
    expect([rot.mould, rot.look.told.rotMould.value]).toEqual([2, 2]);
    expect(rot.look.told.rotFrom.value.x).toBeCloseTo(-SIZE.apple, 3);
  });
  it('never to a fruit that cannot get it', () => {
    expect([0, 1, 2, 3, 4].map((mould) => (['apple', 'strawberry', 'orange'] as const).filter((kind) => gets(mould, rotsOf(kind))).join())).toEqual(['apple', 'apple', 'apple,strawberry', 'orange', 'orange']);
    expect(after(25, [fruit('orange', named('orange', 4), 0, CUT('orange')), fruit('apple', 'Next', beside('orange', 'apple'))])[1]).toBe(1);
  });
  it('blue mould goes from orange to orange, and green to one in ten', () => {
    const next = (mould: number, touched: (n: number) => boolean) => after(20, [fruit('orange', named('orange', mould), 0, CUT('orange')), fruit('orange', named('orange', 3, touched), beside('orange', 'orange'))])[1];
    expect(next(4, (n) => n > 0.5)).toBe(0);
    expect(next(3, (n) => n > 0.5)).toBe(1);
    expect(next(3, (n) => n < 0.1)).toBe(0);
    const share = Array.from({ length: 1000 }, (_, i) => ownOf(`O ${i}`, rotsOf('orange')).touched).filter((n) => n < 0.1).length;
    expect(share / 1000).toBeCloseTo(0.1, 1);
  });
  it('takes two days to get in', () => {
    const heat = new Heat();
    const things = [fruit('apple', named('apple', 1), 0, CUT('apple')), fruit('apple', 'Next', beside('apple', 'apple'))];
    const root = new Scene().add(...things);
    let [came, bad] = [0, 0];
    for (let at = 0; !bad && at < 30 * DAY; at += 5000) {
      heat.update(root, 0.1, { temperature: 20, humidity: 80, clock: 50_000, asked: true });
      const { rot } = (heat as unknown as { things: Map<Mesh, { rot: any }> }).things.get(things[1])!;
      if (!came && rot.waits < 3 * DAY) came = at;
      if (rot.spot) bad = at;
    }
    expect((bad - came) / DAY).toBeCloseTo(2, 0);
  });
  it('and nothing goes over in a freezer', () => {
    expect(after(30, [fruit('apple', named('apple', 1), 0, CUT('apple')), fruit('apple', 'Next', beside('apple', 'apple'))], { temperature: -18 })).toEqual([1, 1]);
  });
});

describe('the gas of ripe apples', () => {
  it('a little shortens the life of other fruit as it did in the stores', () => {
    const berry = rotsOf('strawberry');
    const life = (near: number) => 1 / hurriedBy(near, berry);
    expect(life(0.005) / life(0.1)).toBeCloseTo(1.6, 2);
    expect([life(0), life(0.001)]).toEqual([1, 1]);
    expect(life(10)).toBe(life(1));
    expect(hurriedBy(1, rotsOf('apple'))).toBe(1);
  });
  it('is as thick near a ripe apple as its own making of it gives, and what is far takes none away', () => {
    const heat = new Heat();
    const [one, near, far] = [fruit('strawberry', 'Berry', 0), fruit('apple', 'Near', 0.07), fruit('apple', 'Far', 5)];
    after(0.1, [one, near, far], {}, heat);
    const [berry, close, away] = [one, near, far].map((mesh) => (heat as unknown as { things: Map<Mesh, any> }).things.get(mesh)!);
    close.rot.gas = away.rot.gas = 200;
    // 93 microlitres an hour from each kilogram, of an apple of 166 grams, through still air.
    const sends = (93e-9 / 3600) * 0.166;
    expect(gasNear(berry, [berry, close]) / ((1e6 * sends * (1 / 0.07 - 1 / 0.3)) / (4 * Math.PI * 1.6e-5))).toBeCloseTo(1, 1);
    expect(gasNear(berry, [berry, close, away])).toBe(gasNear(berry, [berry, close]));
  });
  /** Days until half of ten strawberries are bad, round something. */
  const half = (middle: Mesh[], away = 0) => {
    const berries = Array.from({ length: 10 }, (_, i) => fruit('strawberry', `Berry ${i}`, 0));
    berries.forEach((one, i) => one.position.set(away + 0.07 * Math.cos(i * 0.628), 0, 0.07 * Math.sin(i * 0.628)));
    const [root, heat] = [new Scene().add(...berries, ...middle), new Heat()];
    for (let at = 0; ; at += 5000) {
      heat.update(root, 0.1, { temperature: 20, humidity: 80, clock: 50_000, asked: true });
      if (berries.filter((one) => heat.sound(one)! < 1).length >= 5 || at > 20 * DAY) return at / DAY;
    }
  };
  const apple = () => fruit('apple', 'Apple', 0);
  it('strawberries round a ripe apple go sooner than by themselves, and not across the room', () => {
    // The apple is ripe from the start here: its own gas is set, as weeks in a shop would do.
    const given = Heat.prototype as unknown as { whole: (...said: any[]) => any };
    const before = given.whole;
    given.whole = function (...said: any[]) { const rot = before.apply(this, said); return rot.gas ? { ...rot, gas: 199, waits: 1e9 } : rot; };
    try {
      const [alone, round, across] = [half([]), half([apple()]), half([apple()], 1)];
      expect(round).toBeLessThan(0.75 * alone);
      expect(across).toBe(alone);
    } finally { given.whole = before; }
  });
  it('round a fresh apple they do not', () => expect(half([apple()])).toBeCloseTo(half([]), 0));
  it('a ripe apple ripens a fresh one beside it days sooner', () => {
    const softness = (withRipe: boolean) => {
      const heat = new Heat();
      const fresh = fruit('apple', 'Fresh', 0);
      const old = fruit('apple', 'Old', beside('apple', 'apple') + 0.005);
      const root = new Scene().add(fresh, ...(withRipe ? [old] : []));
      for (let at = 0; at < 12 * DAY; at += 5000) {
        heat.update(root, 0.1, { temperature: 20, humidity: 80, clock: 50_000, asked: true });
        const its = (heat as unknown as { things: Map<Mesh, { rot: any }> }).things.get(old);
        if (its) its.rot.gas = 199;
      }
      return heat.firm(fresh)!;
    };
    expect(softness(true)).toBeLessThan(softness(false) - 0.03);
  });
});

it('the fruit to take and change has two cut ones, and what lies apart touches nothing', () => {
  const { ast, errors } = parseHolo(readFileSync(new URL('../../../../examples/fruit/together.holo', import.meta.url), 'utf8'));
  expect(errors ?? []).toEqual([]);
  const made = all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node).filter(({ props }) => props.madeOf?.rots?.water);
  expect(made.map(({ props }) => props.madeOf.name).sort()).toEqual(['apple', 'apple', 'orange', 'orange', 'orange', 'strawberry']);
  expect(made.filter(({ props }) => props.cut)).toHaveLength(2);
});
