/** Where a fruit's cells are broken what is in them meets air and goes brown: an open side, and a bruise (docs/proposals/fruit.md). */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, SphereGeometry, Vector3, type BufferGeometry, type Vector4 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { HoloCutGeometry } from '../utils/cutShape';
import { Falling } from '../utils/falling';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { bruise, MOST_BRUISES, ownOf, rotOn, type Rots, type Rotting } from '../utils/rot';
import { bodyOf } from '../utils/sceneBodies';

const HOUR = 3600;
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function madeOf(name: string): { rots: Rots; density: number } {
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { ast } = parseHolo(`composition "S" { object "It" { geometry: "sphere" material: "${name}" } }`);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node).find(({ id }) => id === 'It')!.props.madeOf as never;
}
const [APPLE, BERRY] = [madeOf('apple'), madeOf('strawberry')];
const RADIUS = 0.0368;
const fresh = (more: Partial<Rotting> = {}): Rotting => ({ ...ownOf('One', APPLE.rots), browns: APPLE.rots.browns![0], waited: 0, spot: 0, dried: 0, glue: 1, brown: 0, ...more });
const later = (one: Rotting, hours: number, temperature = 20, steps = 1, humidity?: number) => {
  for (let i = 0; i < steps; i++) rotOn(one, APPLE.rots, (hours * HOUR) / steps, temperature, { temperature, humidity }, 0.1);
  return one;
};

const CUT = [{ geometry: 'cube', scale: [0.1, 0.1, 0.1], position: [0.06, 0, 0] }];
const cutApple = () => new HoloCutGeometry(JSON.stringify({ shape: 'sphere', said: { radius: 0.04 }, cuts: CUT }));
/** What is drawn of an apple, and what falls it falls with. */
function apple(geometry: BufferGeometry = new SphereGeometry(RADIUS, 24, 16), more: object = {}, made: object = APPLE) {
  const mesh = new Mesh(geometry, new MeshPhysicalMaterial({ color: '#a81c1c' }));
  mesh.userData = { nodeId: 'Apple', warmth: warmthOf({ madeOf: made, ...more }), body: bodyOf({ physics: true, madeOf: made, ...more }) };
  const [holder, root, heat, falling] = [new Group().add(mesh), new Group(), new Heat(), new Falling()];
  root.add(holder);
  const air = { temperature: 20, clock: 1, asked: true } as Air;
  const live = (seconds: number, clock = 1, temperature = 20) => {
    for (let i = 0; i < seconds * 60; i++) {
      falling.update(root, 1 / 60);
      for (const hit of falling.hits.splice(0)) heat.hit(hit);
      heat.update(root, 1 / 60, { ...air, clock, temperature });
    }
  };
  const told = () => {
    const shader = { uniforms: {} as Record<string, { value: never }>, vertexShader: '#include <common>', fragmentShader: '#include <common>' };
    mesh.material.onBeforeCompile(shader as never, undefined as never);
    return shader as unknown as { uniforms: { rotBrown?: { value: number }; rotHurt: { value: Vector4[] }; rotHurts: { value: Vector4 } } };
  };
  return { mesh, root, heat, live, told };
}

describe('it goes brown', () => {
  const half = APPLE.rots.browns![0] / HOUR;
  it('an open side, by half in its time at 20 °C, and twice as fast for each 10 °C', () => {
    expect(later(fresh(), half).brown).toBeCloseTo(0.5, 9);
    expect(later(fresh(), half / 2, 30).brown).toBeCloseTo(0.5, 9);
    expect(later(fresh(), 4 * half, 0).brown).toBeCloseTo(0.5, 9);
    expect(later(fresh(), half, 20, 500).brown).toBeCloseTo(0.5, 9);
  });
  it('is seen in an hour and done in a day, as in fourteen kinds (PMC7831482)', () => {
    expect(later(fresh(), 1).brown).toBeGreaterThan(0.2);
    expect(later(fresh(), 24).brown).toBeGreaterThan(0.95);
  });
  it('a bruise later than an open side: little in 4 hours, plain in 14 (PMC13256132)', () => {
    const one = fresh({ brown: undefined, bruises: [{ at: new Vector3(0, -1, 0), wide: 0.01, brown: 0 }] });
    expect(later(one, 4).bruises![0].brown).toBeLessThan(0.35);
    expect(later(one, 10).bruises![0].brown).toBeGreaterThan(0.6);
    expect(one.brown).toBeUndefined();
  });
  it('not frozen, and not dry', () => {
    expect(later(fresh(), 1000, -5).brown).toBe(0);
    expect(later(fresh({ dried: APPLE.rots.water * 0.98 }), 1000, 20, 1, 50).brown).toBe(0);
  });
  it('no two alike, and what else each has of its own is as it was', () => {
    const { browns, ...rest } = ownOf('A', APPLE.rots);
    expect(browns).not.toBe(ownOf('B', APPLE.rots).browns);
    expect(ownOf('A', { ...APPLE.rots, browns: undefined })).toEqual(rest);
  });
});

describe('it is bruised', () => {
  // On wood, mm² of three kinds of apple together after a drop of so many mm: 148.94 + 2.47 for each (PMC8745963).
  // The one at 100 set how much breaks for a joule. The others did not.
  it.each([[20], [50], [100], [150]])('dropped %i mm onto wood, as wide as was seen', (high) => {
    const made = apple();
    made.root.children[0].children[0].position.y = RADIUS + high / 1000;
    const table = new Mesh(new BoxGeometry(1, 0.1, 1), new MeshPhysicalMaterial());
    table.position.y = -0.05;
    table.userData.body = bodyOf({ madeOf: { density: 700, restitution: 0.4, friction: 0.5, youngsModulus: 1e10 } });
    made.root.add(table);
    made.live(1, 100_000);
    const { rotHurt } = made.told().uniforms;
    const area = Math.PI * (rotHurt.value[0].w * 1000) ** 2;
    expect(Math.abs(area / (148.94 + 2.47 * high) - 1)).toBeLessThan(0.2);
    // Nowhere else: what is not a bruise yet is none, and not a wide one.
    expect(made.told().uniforms.rotHurts.value.toArray().filter(Boolean)).toHaveLength(rotHurt.value.filter(({ w }) => w).length);
    expect(rotHurt.value[MOST_BRUISES - 1].toArray()).toEqual([0, 0, 0, 0]);
    // On the side it landed on.
    expect(rotHurt.value[0].y).toBeLessThan(-0.9 * RADIUS);
  });
  it('more when it is soft, and only the widest few are kept', () => {
    const wide = (glue: number) => {
      const one = fresh({ glue });
      bruise(one, APPLE.rots, new Vector3(), 0.1, RADIUS);
      return one.bruises![0].wide;
    };
    expect(wide(0.5) / wide(1)).toBeCloseTo(2 ** 0.25, 9);
    const one = fresh();
    for (let i = 1; i <= MOST_BRUISES + 3; i++) bruise(one, APPLE.rots, new Vector3(i, 0, 0), i / 100, RADIUS);
    expect(one.bruises!.map(({ at }) => at.x)).toEqual([7, 6, 5, 4]);
  });
  it('one that lies there is not, and neither is a strawberry, which says nothing of it', () => {
    const still = apple();
    still.mesh.position.y = RADIUS;
    still.live(2, 100);
    expect(still.told().uniforms.rotBrown).toBeUndefined();
    const berry = fresh();
    bruise(berry, BERRY.rots, new Vector3(), 1, RADIUS);
    expect(berry.bruises).toBeUndefined();
  });
});

describe('what is drawn', () => {
  it('a cut knows which of its corners were inside', () => {
    const geometry = cutApple();
    const [at, flesh] = [geometry.getAttribute('position'), geometry.getAttribute('flesh')];
    let [inside, skin] = [0, 0];
    for (let i = 0; i < at.count; i++) {
      if (flesh.getX(i)) (inside++, expect(at.getX(i)).toBeCloseTo(0.01, 5));
      else (skin++, expect(Math.hypot(at.getX(i), at.getY(i), at.getZ(i))).toBeGreaterThan(0.038));
    }
    expect(Math.min(inside, skin)).toBeGreaterThan(10);
  });
  it('a cut one is pale inside from the start and goes brown; one with no cut has no open side', () => {
    const one = apple(cutApple(), { cut: CUT, physics: false });
    one.live(0.1);
    expect(one.told().uniforms.rotBrown!.value).toBeLessThan(0.01);
    expect(one.told().uniforms.rotBrown!.value).toBeGreaterThanOrEqual(0);
    one.live(1, 10_000);
    expect(one.told().uniforms.rotBrown!.value).toBeGreaterThan(0.2);
    const whole = apple(undefined, { physics: false });
    whole.live(0.5, 10_000_000);
    expect(whole.told().uniforms.rotBrown!.value).toBe(-1);
  });
  it('a cut one in a cold place, where nothing rots, is pale inside as well', () => {
    const one = apple(cutApple(), { cut: CUT, physics: false, temperature: 1, stays_at: true });
    one.live(0.2, 1, 1);
    expect(one.told().uniforms.rotBrown!.value).toBeGreaterThanOrEqual(0);
  });
  it('a cut strawberry has no pale side: nobody said how it browns', () => {
    const one = apple(cutApple(), { cut: CUT, physics: false }, BERRY);
    one.live(0.5, 10_000);
    expect(one.told().uniforms.rotBrown!.value).toBe(-1);
  });
});
