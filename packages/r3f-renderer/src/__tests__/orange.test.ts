/** An orange goes by the apple's rules with numbers of its own, and one more: mould in a cut waits, and then runs. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshPhysicalMaterial, Scene, ShaderLib, SphereGeometry, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { HoloCutGeometry } from '../utils/cutShape';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { getMaterialProps } from '../utils/materialUtils';
import { ownOf, rotOn, spreadAt, waitsAt, waitsCut, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
const HOUR = 3600;
const RADIUS = 0.035;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
const nodeOf = (material: string, radius = RADIUS, more = '') => read(`composition "S" { object "It" { geometry: "sphere" radius: ${radius} material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!;
const CUT = 'cut { geometry: "box" scale: [0.02, 0.02, 0.02] position: [0, 0, 0.04] }';
function fruit(name: string, material = 'orange', cut = '', x = 0): Mesh {
  const { props } = nodeOf(material, RADIUS, cut);
  const mesh = new Mesh(new SphereGeometry(0.5, 32, 16), new MeshPhysicalMaterial({ color: '#ec7a12' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.setScalar(2 * RADIUS);
  mesh.position.x = x;
  return mesh;
}
const { rots, density } = nodeOf('orange').props.madeOf as { rots: Rots; density: number };
const many = Array.from({ length: 1000 }, (_, i) => ownOf(`Orange ${i}`, rots));
const SKIN = 3 / (RADIUS * density);
const airOf = (temperature: number, humidity?: number, clock = 20_000): Air => ({ temperature, clock, humidity, asked: true });
/** The middle one, after so long. */
function after(time: number, degrees: number, humidity: number): Rotting {
  const one: Rotting = { ...many[0], waits: rots.waits[0], spreads: rots.spreads[0], skin: rots.skin[0], softens: rots.softens![0], waited: 0, spot: 0, dried: 0, glue: 1 };
  rotOn(one, rots, time, degrees, { temperature: degrees, humidity }, SKIN);
  return one;
}

describe('mould in a cut', () => {
  // Cut 3 mm wide, mould put in, 25 °C: nothing until 36 to 48 hours, 26.02 mm wide at 60, and all of it (69.78 mm) at 108 (PMC6920975).
  const wide = (hours: number) => {
    const each = waitsAt(25, rots, many[0]) * many[0].waits; // per second, for one that waits a second
    const late = waitsCut({ ...many[0], waits: rots.waits[0] }, rots) / each;
    return 3 + 2000 * Math.max(0, hours * HOUR - late) * rots.spreads[0] * spreadAt(25, rots.between);
  };
  it('waits and then runs, as was measured', () => {
    expect(wide(33)).toBe(3);
    expect(Math.abs(wide(60) / 26.02 - 1)).toBeLessThan(0.1);
    expect(Math.abs(wide(108) / 69.78 - 1)).toBeLessThan(0.1);
  });
  it('so it goes in a scene: a cut orange is all rotten in a week, a whole one is as it was, and an apple begins at once', () => {
    const [cut, whole, apple] = [fruit('Cut', 'orange', CUT), fruit('Whole', 'orange', '', 1), fruit('Apple', 'apple', CUT, 2)];
    const [root, heat] = [new Scene().add(cut, whole, apple), new Heat()];
    const until = (hours: number, from: number) => { for (let at = from * HOUR; at < hours * HOUR; at += 2000) heat.update(root, 0.1, airOf(25, 60)); };
    until(24, 0);
    expect(heat.sound(cut)).toBe(1);
    expect(heat.sound(apple)).toBeLessThan(1);
    until(168, 24);
    expect(heat.sound(cut)).toBe(0);
    expect(heat.sound(whole)).toBe(1);
    expect(heat.sound(apple)).toBeGreaterThan(0.5);
  });
});

it('whole ones begin to rot when real ones did', () => {
  // Navel oranges: from day 20 to 45 at 26 °C, and from day 90 at 5 °C (PMC9689076). The first set the number, the second did not.
  const bad = (days: number, degrees: number) => many.filter((one) => waitsAt(degrees, rots, one) * days * DAY > 1).length / 1000;
  expect(bad(18, 26)).toBeLessThan(0.05);
  expect(bad(30, 26)).toBeGreaterThan(0.35);
  expect(bad(45, 26)).toBeGreaterThan(0.95);
  expect(bad(75, 5)).toBeLessThan(0.02);
  expect(bad(110, 5)).toBeGreaterThan(0.1);
});

it('it dries about as slowly as was seen, though how humid it was is not told', () => {
  // 12.8 % in 105 days at 26 °C, 2.4 % at 5 °C (PMC9689076). Between 50 and 90 % humidity both must fit.
  for (const [degrees, lost] of [[26, 0.128], [5, 0.024]]) {
    expect(after(105 * DAY, degrees, 50).dried).toBeGreaterThan(lost);
    expect(after(105 * DAY, degrees, 90).dried).toBeLessThan(lost);
  }
});

it('nine in ten get green mould and the rest blue, and other fruit get what they got', () => {
  const share = (kind: number, material = 'orange') => {
    const { rots: its } = nodeOf(material).props.madeOf as { rots: Rots };
    return Array.from({ length: 1000 }, (_, i) => ownOf(`One ${i}`, its).mould).filter((mould) => mould === kind).length / 1000;
  };
  expect(share(3)).toBeCloseTo(0.9, 1);
  expect(share(3) + share(4)).toBe(1);
  expect(share(2, 'strawberry')).toBe(1);
  expect(share(0, 'apple')).toBeCloseTo(0.63, 1);
});

describe('its peel', () => {
  const props = getMaterialProps(nodeOf('orange') as never);
  function programOf(surface: { onBeforeCompile: MeshPhysicalMaterial['onBeforeCompile'] }) {
    const shader = { ...ShaderLib.physical, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
    surface.onBeforeCompile(shader, undefined as never);
    return shader;
  }
  it('is on an orange, and seeds are not', () => {
    expect(props.customProgramCacheKey!()).toBe('peel');
    expect(props.userData).toEqual({});
    expect(getMaterialProps(nodeOf('strawberry') as never).customProgramCacheKey!()).toBe('seeds');
    expect(getMaterialProps(nodeOf('apple') as never).customProgramCacheKey!()).not.toBe('peel');
    expect(getMaterialProps(nodeOf('steel') as never).onBeforeCompile).toBeUndefined();
  });
  it('is still there under the mould, which goes over it', () => {
    const one = fruit('Cut', 'orange', CUT);
    Object.assign(one.material, { onBeforeCompile: props.onBeforeCompile, customProgramCacheKey: props.customProgramCacheKey });
    const [root, heat] = [new Scene().add(one), new Heat()];
    for (let i = 0; i < 200; i++) heat.update(root, 0.1, airOf(25, 60));
    expect((one.material as MeshPhysicalMaterial).customProgramCacheKey()).toBe('rot peel');
    const { fragmentShader } = programOf(one.material as MeshPhysicalMaterial);
    const order = ['vec3 peelInside', 'vec4 pit = vPeelFlesh', 'float bad = rotBad()', 'fur * speck'].map((part) => fragmentShader.indexOf(part));
    expect(order.every((at, i) => at > (order[i - 1] ?? 0))).toBe(true);
  });
  it('knows how big the fruit was where it is cut, whatever its size', () => {
    for (const radius of [0.02, 0.05]) {
      const { cut } = nodeOf('orange', radius, CUT.replace('0.04]', '0]')).props;
      const geometry: BufferGeometry = new HoloCutGeometry(JSON.stringify({ shape: 'sphere', said: { radius }, cuts: cut }));
      const [at, flesh] = [geometry.getAttribute('position') as Float32BufferAttribute, geometry.getAttribute('flesh')];
      const far = Math.max(...Array.from({ length: at.count }, (_, i) => (flesh.getX(i) ? 0 : Math.hypot(at.getX(i), at.getY(i), at.getZ(i)))));
      const inner = Array.from({ length: at.count }, (_, i) => flesh.getX(i)).filter(Boolean);
      expect(inner.length).toBeGreaterThan(0);
      for (const one of inner) expect(one).toBeCloseTo(1 + far, 5);
    }
  });
});

it('the oranges to take and change are a whole one and half of one', () => {
  const nodes = read(readFileSync(new URL('../../../../examples/fruit/orange.holo', import.meta.url), 'utf8'));
  const made = nodes.filter(({ props }) => props.madeOf?.name === 'orange');
  expect(made).toHaveLength(2);
  expect(made.filter(({ props }) => props.cut)).toHaveLength(1);
});
