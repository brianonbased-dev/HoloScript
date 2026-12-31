/** What water does as it leaves a fruit: what is dissolved in it stays, so the rest is held faster, by the air and by mould. */
import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, Scene, SphereGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { freeOf, ownOf, rotOn, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function madeOf(name: string): { rots: Rots; density: number } {
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { ast } = parseHolo(`composition "S" { object "It" { geometry: "sphere" material: "${name}" } }`);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node).find(({ id }) => id === 'It')!.props.madeOf as never;
}
const [APPLE, BERRY] = [madeOf('apple'), madeOf('strawberry')];
const kinds: [string, typeof APPLE, number][] = [['apple', APPLE, 0.04], ['strawberry', BERRY, 0.015]];
const middle = ({ rots }: typeof APPLE): Rotting => ({ ...ownOf('One', rots), waits: rots.waits[0], spreads: rots.spreads[0], skin: rots.skin[0], waited: 0, spot: 0, dried: 0, glue: 1 });
/** One in the middle of its kind, after so many days in that air. */
function after(made: typeof APPLE, radius: number, days: number, temperature: number, humidity: number, one = middle(made), steps = 1): Rotting {
  for (let i = 0; i < steps; i++) rotOn(one, made.rots, (days * DAY) / steps, temperature, { temperature, humidity }, 3 / (radius * made.density));
  return one;
}

it('strawberries lose as much in dry air and in damp air as was seen. No number was set by this', () => {
  // Of 25 g, 8 days at 25 °C: 30 % at 45 % humidity and 9 % at 90 % (PMC13321382).
  const radius = Math.cbrt((3 * 0.025) / BERRY.density / 4 / Math.PI);
  for (const [humidity, seen] of [[45, 0.3], [90, 0.09]]) {
    const { dried } = after(BERRY, radius, 8, 25, humidity);
    expect(Math.abs(dried / seen - 1), `${humidity} %`).toBeLessThan(0.25);
  }
});

describe.each(kinds)('%s', (_, made, radius) => {
  const { rots } = made;
  it('its water is held faster the less there is of it, counted by the molecule', () => {
    expect(freeOf(0, rots)).toBeCloseTo(1 / (1 + rots.dissolved), 12);
    // Half of the water gone, the rest is twice as sweet.
    expect(1 / freeOf(rots.water / 2, rots) - 1).toBeCloseTo(2 * rots.dissolved, 12);
  });
  it('it dries until it holds its water as fast as the air does, and no further', () => {
    for (const humidity of [30, 60, 90]) {
      const { dried } = after(made, radius, 100_000, 20, humidity);
      expect(dried).toBeLessThan(rots.water);
      expect(freeOf(dried, rots)).toBeCloseTo(humidity / 100, 9);
    }
    expect(after(made, radius, 100_000, 20, 0).dried).toBeCloseTo(rots.water, 9);
    expect(after(made, radius, 1000, 20, 99.9).dried).toBe(0);
  });
  it('dried in a hot dry place it does not rot after, and one that is as old and not dried does', () => {
    const hot = after(made, radius, 60, 60, 5);
    expect(freeOf(hot.dried, rots)).toBeLessThan(rots.needs);
    const kept = after(made, radius, 1000, 20, 50, { ...hot });
    expect([kept.waited, kept.spot]).toEqual([0, 0]);
    expect(after(made, radius, 1000, 20, 100).spot).toBeGreaterThan(0.01);
  });
  it('a spot that is there stops where it is', () => {
    const one = { ...middle(made), waited: 1, spot: 0.005, dried: rots.water * 0.98 };
    expect(after(made, radius, 100, 20, 50, one).spot).toBe(0.005);
  });
  it('until it is that dry, damp or dry air does nothing to the rot', () => {
    const days = 1.3 * (rots.waits[0] / DAY);
    const [dry, damp] = [after(made, radius, days, 20, 60), after(made, radius, days, 20, 100)];
    expect(dry.dried).toBeGreaterThan(0);
    expect(dry.spot).toBeGreaterThan(0);
    expect(dry.spot).toBe(damp.spot);
  });
  it('one long step comes to the same as many, over the day it gets too dry as well', () => {
    const start = () => ({ ...middle(made), waited: 0.9 });
    const days = 60 * (radius / 0.015) ** 3;
    const [once, often] = [after(made, radius, days, 30, 5, start()), after(made, radius, days, 30, 5, start(), 5000)];
    expect(freeOf(once.dried, rots)).toBeLessThan(rots.needs);
    expect(once.spot).toBeGreaterThan(0);
    expect(often.spot / once.spot).toBeCloseTo(1, 6);
    expect(often.dried).toBeCloseTo(once.dried, 9);
  });
});

it('one that is dry sags, though none of it is rotten', () => {
  const mesh = new Mesh(new SphereGeometry(0.015), new MeshPhysicalMaterial({ color: '#cc1122' }));
  mesh.userData = { nodeId: 'Berry', warmth: warmthOf({ madeOf: BERRY, temperature: 60 }) };
  const [root, heat, air] = [new Scene().add(mesh), new Heat(), { temperature: 60, clock: 100_000, humidity: 5, asked: true } as Air];
  for (let i = 0; i < 20; i++) heat.update(root, 0.1, air);
  expect(heat.sound(mesh)).toBe(1);
  const made = { uniforms: {} as Record<string, { value: number }>, vertexShader: '', fragmentShader: '' };
  mesh.material.onBeforeCompile(made as never, undefined as never);
  expect(made.uniforms.rotFolds.value).toBeGreaterThan(0.5);
  expect(made.uniforms.rotSoft.value).toBeCloseTo(0.4 * made.uniforms.rotFolds.value, 9);
});
