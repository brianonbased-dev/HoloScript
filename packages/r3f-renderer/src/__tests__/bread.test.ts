/** Bread goes by the rules that fruit does, with numbers of its own and one thing more: it has no skin. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, Scene, ShaderLib, SphereGeometry, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { CRUST } from '../utils/crumb';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf } from '../utils/heat';
import { getMaterialProps } from '../utils/materialUtils';
import { gets, hurriedBy, ownOf, rotOn, showsRot, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
const nodeOf = (material: string, more = '') => read(`composition "S" { object "It" { geometry: "sphere" radius: 0.043 material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!;
const rotsOf = (material: string) => (nodeOf(material).props.madeOf as { rots: Rots }).rots;
const rots = rotsOf('bread');
const { density } = nodeOf('bread').props.madeOf as { density: number };
/** A roll of 85 g, the middle one, after so many days. */
const SKIN = 3 / (Math.cbrt((3 * 0.085) / density / 4 / Math.PI) * density);
function after(days: number, temperature: number, humidity: number, of = rots): Rotting {
  const one: Rotting = { ...ownOf('Roll', of), waits: of.waits[0], spreads: of.spreads[0], skin: of.skin[0], waited: 0, spot: 0, dried: 0, glue: 1 };
  for (let hour = 0; hour < days * 24; hour++) rotOn(one, of, 3600, temperature, { temperature, humidity }, SKIN, 0.086);
  return one;
}

describe('as it was measured', () => {
  it('a roll loses 12.5 % in 4 days and 29.7 % in 14, at 23 °C and 65 % (PMC8050008)', () => {
    // The second set the number, and the first did not.
    expect(Math.abs(after(14, 23, 65).dried - 0.297)).toBeLessThan(0.01);
    expect(Math.abs(after(4, 23, 65).dried - 0.125)).toBeLessThan(0.012);
  });
  it('in a bag it moulds on day 4 to 6, and in the cold not in 10 days (PMC7824337)', () => {
    expect(after(3.9, 21.9, 90).spot).toBe(0);
    expect(after(6, 21.9, 90).spot).toBeGreaterThan(0);
    // In a paper bag as well, with 80.5 % in it.
    expect(after(6, 21.3, 80.5).spot).toBeGreaterThan(0);
    // The first set the number, and this did not.
    expect(after(10, 8.2, 91).spot).toBe(0);
  });
});

describe('with no skin', () => {
  it('it only goes dry in a room, where fruit rots all the same', () => {
    for (const humidity of [30, 50, 65]) expect(after(60, 21, humidity).spot).toBe(0);
    expect(after(60, 21, 90).spot).toBeGreaterThan(0);
    expect(after(60, 21, 50, rotsOf('orange')).spot).toBeGreaterThan(0);
  });
  it('mould opens nothing, so it dries no faster by it', () => {
    const [clean, mouldy] = [0, 0.086].map((spot) => {
      const one: Rotting = { ...ownOf('Roll', rots), skin: rots.skin[0], waited: 0, spot, dried: 0, glue: 1 };
      rotOn(one, rots, DAY, 21, { temperature: 21, humidity: 50 }, SKIN, 0.086);
      return one.dried;
    });
    expect(mouldy).toBe(clean);
  });
  it('the gas of a ripe apple does nothing to it', () => {
    expect(hurriedBy(1, rots)).toBe(1);
    expect(hurriedBy(1, rotsOf('orange'))).toBeGreaterThan(1.5);
  });
  it('it neither softens nor wrinkles, and is not drawn sagging', () => {
    const { softens, wrinkles } = ownOf('Roll', rots);
    expect([softens, wrinkles]).toEqual([Infinity, Infinity]);
    const { props } = nodeOf('bread');
    const roll = new Mesh(new SphereGeometry(0.5, 32, 16), new MeshPhysicalMaterial());
    roll.userData = { nodeId: 'Roll', body: bodyOf(props), warmth: warmthOf(props) };
    roll.scale.set(0.2, 0.086, 0.086);
    const [root, heat] = [new Scene().add(roll), new Heat()];
    for (let i = 0; i < 400; i++) heat.update(root, 0.1, { temperature: 22, humidity: 88, clock: 100_000, asked: true });
    expect(heat.sound(roll)).toBeLessThan(0.2);
    const shader = { ...ShaderLib.physical, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
    (roll.material as MeshPhysicalMaterial).onBeforeCompile(shader, null as never);
    expect(shader.uniforms.rotSoft.value).toBe(0);
    expect(shader.uniforms.rotMould.value).toBe(5);
    // So its spots are all along it.
    const { x, y } = shader.uniforms.rotAbout.value;
    expect(x / y).toBeCloseTo(0.2 / 0.086, 1);
  });
});

it('its mould is its own, and a cut one waits as a whole one does', () => {
  expect(new Set(Array.from({ length: 200 }, (_, i) => ownOf(`Roll ${i}`, rots).mould))).toEqual(new Set([5]));
  expect(gets(5, rots)).toBe(true);
  for (const kind of [0, 1, 2, 3, 4]) expect(gets(kind, rots)).toBe(false);
  for (const fruit of ['apple', 'strawberry', 'orange']) expect(gets(5, rotsOf(fruit))).toBe(false);
  const CUT = 'cut { geometry: "box" scale: [0.02, 0.2, 0.2] position: [0.04, 0, 0] }';
  const [whole, cut] = ['', CUT].map((more) => {
    const { props } = nodeOf('bread', more);
    const roll = new Mesh(new SphereGeometry(0.5, 32, 16), new MeshPhysicalMaterial());
    roll.userData = { nodeId: 'Roll', body: bodyOf(props), warmth: warmthOf(props) };
    const [root, heat] = [new Scene().add(roll), new Heat()];
    let days = 0;
    for (; days < 30 && heat.sound(roll) !== undefined === (days > 0) && (heat.sound(roll) ?? 1) === 1; days += 0.1) heat.update(root, 0.1, { temperature: 22, humidity: 90, clock: DAY, asked: true });
    return days;
  });
  expect(whole).toBeGreaterThan(2);
  expect(cut).toBeCloseTo(whole, 6);
});
it('the spots after the first go where it is, however long it is', () => {
  const surface = new MeshPhysicalMaterial();
  const roll = new Mesh(new SphereGeometry(0.5, 16, 8), surface);
  const { told } = showsRot(surface, { ...ownOf('Roll', rots), from: roll.position, wide: roll.scale }, 0.1);
  expect(told.rotAbout.value.toArray()).toEqual([0.05, 0.05, 0.05]);
});

describe('how it looks', () => {
  const surfaceOf = (more = '') => getMaterialProps(nodeOf('bread', more) as never);
  it('it has the colour that the scene says, or that of a crust', () => {
    expect(surfaceOf('color: "#402010"').color).toBe('#402010');
    expect(surfaceOf().color).toBe(CRUST);
  });
  it('its crumb goes in the surface where the surface has room for it', () => {
    const shader = { ...ShaderLib.physical } as unknown as WebGLProgramParametersWithUniforms;
    const plain = shader.fragmentShader;
    surfaceOf().onBeforeCompile(shader, null as never);
    for (const part of ['float crumbHole(', 'float hole = vCrumbFlesh > 0.5 ? crumbHole(vCrumbAt)', 'if (vCrumbFlesh > 0.5) {']) expect(shader.fragmentShader).toContain(part);
    expect(plain).not.toContain('crumb');
    expect(surfaceOf().customProgramCacheKey()).toBe('crumb');
    expect(getMaterialProps(nodeOf('orange') as never).customProgramCacheKey()).toBe('peel');
  });
  it('the loaf to take and change is bread twice, and cut', () => {
    const made = read(readFileSync(new URL('../../../../examples/bread/loaf.holo', import.meta.url), 'utf8')).filter(({ props }) => props.madeOf?.name === 'bread');
    expect(made.map(({ props }) => props.cut.length)).toEqual([2, 2]);
  });
});
