/** Rot opens the skin, so what is rotten dries out, whatever it is of. */
import { expect, it } from 'vitest';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { leakier, ownOf, rotOn, spreadAt, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const madeOf = (material: string) => {
  const { ast } = parseHolo(`composition "S" { object "It" { geometry: "sphere" radius: 1 material: "${material}" } }`);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node).find(({ id }) => id === 'It')!.props.madeOf as { rots: Rots; density: number };
};
const WIDE = { apple: 0.076, strawberry: 0.032, orange: 0.074 };
/** The share of its weight that a middle one has lost: `spot` is how wide its rot was, or none for one that stays sound. */
function lost(material: keyof typeof WIDE, days: number, spot: number | null, humidity = 60, degrees = 20): Rotting {
  const { rots, density } = madeOf(material);
  const one: Rotting = { ...ownOf('It', rots), waits: spot === null ? 1e15 : 1, spreads: rots.spreads[0], skin: rots.skin[0], waited: spot === null ? 0 : 1, spot: spot ?? 0, dried: 0, glue: 1, softens: rots.softens![0] };
  for (let hour = 0; hour < days * 24; hour++) rotOn(one, rots, 3600, degrees, { temperature: degrees, humidity }, 6 / (WIDE[material] * density), WIDE[material]);
  return one;
}

it('sound skin is as it was, and leaks as much more as is rotten', () => {
  expect(leakier({ spot: 0, skin: 2.4e-10 }, 0.07)).toBe(1);
  const [half, whole] = [0.035, 0.07].map((spot) => leakier({ spot, skin: 2.4e-10 }, 0.07) - 1);
  expect(half / whole).toBeCloseTo(0.25, 9);
  expect(leakier({ spot: 1, skin: 2.4e-10 }, 0.07)).toBe(whole + 1);
});
it('a strawberry with its skin scraped open loses 2.6 times as much (PMC8118533), and no skin gets tighter by it', () => {
  expect(leakier({ spot: 1, skin: madeOf('strawberry').rots.skin[0] }, 0.03)).toBeCloseTo(2.6, 6);
  expect(leakier({ spot: 1, skin: 1e-8 }, 0.03)).toBe(1);
});
it('a mouldy orange loses 2 to 7 times as much in 14 days as a sound one, which no number was set by', () => {
  // As the summary of a study of blue mould has it. Two days until it shows, at 20 °C.
  const more = lost('orange', 12, 0.003).dried / lost('orange', 14, null).dried;
  expect(more).toBeGreaterThan(2);
  expect(more).toBeLessThan(7);
});
it('left long enough it ends as a husk, and in damp air it does not', () => {
  const { water } = madeOf('orange').rots;
  expect(lost('orange', 60, 0.003).dried).toBeGreaterThan(0.75 * water);
  expect(lost('orange', 60, 0.003, 100).dried).toBe(0);
  expect(lost('orange', 60, null).dried).toBeLessThan(0.25 * water);
  expect(spreadAt(20, madeOf('orange').rots.between)).toBeGreaterThan(0);
});
