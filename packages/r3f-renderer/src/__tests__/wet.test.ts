/** What is wet dries: a film on what takes up no water, and from inside out of what does. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BoxGeometry, Color, Group, Mesh, MeshPhysicalMaterial, Object3D, Scene } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { windOf } from '../utils/wind';

const [HOUR, DAY] = [3600, 86_400];
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
const propsOf = (material: string, more: string) => read(`composition "S" { object "It" { geometry: "box" material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!.props;
function thing(material: string, more = 'wet: true', size = [1, 0.025, 1]): Mesh {
  const props = propsOf(material, more);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial({ color: '#b58a57', roughness: 0.8 }));
  mesh.userData = { nodeId: 'It', body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.fromArray(size);
  return mesh;
}
/** In steps of a tenth of a second on the screen, as a phone does it. */
function run(mesh: Object3D, seconds: number, air: Partial<Air> = {}, steps = 100): Heat {
  const [root, heat] = [new Scene().add(mesh), new Heat()];
  for (let i = 0; i < steps; i++) heat.update(root, 0.1, { temperature: 20, humidity: 50, clock: seconds / steps / 0.1, ...air });
  return heat;
}
const wetAfter = (material: string, seconds: number, air?: Partial<Air>, size?: number[], more?: string) => {
  const mesh = thing(material, more, size);
  return run(mesh, seconds, air).wet(mesh)!;
};
const look = (mesh: Mesh) => mesh.material as MeshPhysicalMaterial;
const darker = (mesh: Mesh) => look(mesh).color.g / new Color('#b58a57').g;

it('a board of an inch is down to 20 % after as many days as such boards take', () => {
  // The quickest take 15 to 30 days, and others up to 200. In air of 50 % wood holds 9 % by itself, so 11 % more is 20 %.
  const at = (days: number) => wetAfter('wood', days * DAY) * 0.68;
  expect(at(15)).toBeGreaterThan(0.11);
  expect(at(150)).toBeLessThan(0.11);
});
it('twice as thick takes much more than twice as long', () => {
  expect(wetAfter('wood', 120 * DAY, {}, [1, 0.05, 1])).toBeGreaterThan(3 * wetAfter('wood', 120 * DAY));
});
it('a film on stone is gone in hours, and not in minutes', () => {
  expect(wetAfter('stone', HOUR / 2)).toBeGreaterThan(0.2);
  expect(wetAfter('stone', 5 * HOUR)).toBe(0);
});
it('it dries slower in damp air and in cold, and not at all in full air', () => {
  const [plain, damp, cold, full] = [{}, { humidity: 80 }, { temperature: 5 }, { humidity: 100 }].map((air) => wetAfter('stone', HOUR, air));
  expect(damp).toBeGreaterThan(plain);
  expect(cold).toBeGreaterThan(plain);
  expect(full).toBeCloseTo(1, 6);
});
it('wind dries a film much sooner, and thick wood hardly: there the water has to come out first', () => {
  const lost = (material: string, said: string, seconds: number, strength: number) => {
    const block = thing(material, said, [0.1, 0.1, 0.1]);
    const fan = new Group();
    fan.userData = { wind: windOf({ wind: { direction: [1, 0, 0], strength } }) };
    const mouth = new Mesh(new BoxGeometry(0.1, 0.2, 0.2), new MeshPhysicalMaterial());
    mouth.userData = { body: {}, warmth: warmthOf({}) };
    mouth.position.x = -0.3;
    const heat = run(new Group().add(fan.add(mouth), block), seconds);
    return warmthOf(propsOf(material, said)).soaked! - heat.wet(block)!;
  };
  const sooner = (...of: [string, string, number]) => lost(...of, 10) / lost(...of, 0);
  expect(sooner('stone', 'wet: true', 300)).toBeGreaterThan(3);
  expect(sooner('wood', 'wet: 40', 10 * DAY)).toBeGreaterThan(1);
  expect(sooner('wood', 'wet: 40', 10 * DAY)).toBeLessThan(1.05);
});
it('how wet it begins is as it says, and wet: true is all', () => {
  const begins = (said: string) => warmthOf(propsOf('wood', said)).soaked ?? 0;
  expect(['wet: true', 'wet: 100', 'wet: 30', 'wet: false', 'wet: 0', '', 'wet: 300', 'wet: -5'].map(begins)).toEqual([1, 1, 0.3, 0, 0, 0, 1, 0]);
  for (const water of ['water', 'ice']) expect(warmthOf(propsOf(water, 'wet: true')).soaked).toBeUndefined();
});
it('a wet thing dries where nothing is said of warmth, and a dry one leaves all at rest', () => {
  const [wet, dry] = [thing('stone'), thing('stone', '')];
  expect(run(wet, HOUR).wet(wet)).toBeLessThan(1);
  expect(run(dry, HOUR).wet(dry)).toBeUndefined();
});
it('wet wood is darker, and when it is dry it is as it was', () => {
  const board = thing('wood', 'wet: true', [1, 0.004, 1]);
  run(board, 60);
  expect(darker(board)).toBeGreaterThan(0.45);
  expect(darker(board)).toBeLessThan(0.7);
  const [root, heat] = [new Scene().add(board), new Heat()];
  board.material = new MeshPhysicalMaterial({ color: '#b58a57', roughness: 0.8 });
  for (let i = 0; i < 300; i++) heat.update(root, 0.1, { temperature: 20, humidity: 20, clock: 100_000 });
  expect(look(board).color.getHexString()).toBe('b58a57');
  expect(look(board).roughness).toBe(0.8);
  expect(look(board).userData.glows).toBeUndefined();
});
it('wet stone shines', () => {
  const stone = thing('stone');
  run(stone, 60);
  expect(look(stone).roughness).toBeLessThan(0.15);
});
it('soaked wood does not catch while dry wood does, and so does a damp stick', () => {
  const size = [0.03, 0.2, 0.03];
  const left = (said: string, minutes: number) => {
    const stick = thing('wood', `temperature: 600 ${said}`, size);
    const heat = run(stick, minutes * 60, {}, minutes * 100);
    return heat.left(stick)!;
  };
  expect(left('', 2)).toBeLessThan(1);
  expect(left('wet: true', 2)).toBe(1);
  // Its walls can hold less than that, and then it catches.
  expect(left('wet: 20', 2)).toBeLessThan(1);
});
it('what stays hot dries as well', () => {
  const plate = thing('steel', 'wet: true temperature: 90 stays_at: true');
  const heat = run(plate, 600);
  expect(heat.wet(plate)).toBe(0);
  expect(heat.of(plate)).toBe(90);
});
it('drying cools it, and no colder than air that damp can', () => {
  const plate = thing('steel', 'wet: true', [0.3, 0.001, 0.3]);
  const now = run(plate, 1200).of(plate)!;
  expect(now).toBeLessThan(19);
  expect(now).toBeGreaterThan(13.5);
});
it('a whole says it for its parts', () => {
  const whole = new Object3D();
  whole.userData = { warmth: warmthOf({ wet: 40 }) };
  const [part, other, dry] = [thing('wood', ''), thing('wood', 'wet: 80'), thing('wood', 'wet: false')];
  whole.add(part, other, dry);
  const heat = run(whole, 1);
  expect(heat.wet(part)).toBeCloseTo(0.4, 2);
  expect(heat.wet(other)).toBeCloseTo(0.8, 2);
  expect(heat.wet(dry)).toBe(0);
});
it('big steps end near where small ones do', () => {
  const [one, many] = [5, 400].map((steps) => { const mesh = thing('wood'); return run(mesh, 20 * DAY, {}, steps).wet(mesh)!; });
  expect(Math.abs(one / many - 1)).toBeLessThan(0.05);
});
it('the flood to take and change has one board that was never wet', () => {
  const nodes = read(readFileSync(new URL('../../../../examples/damp/after-the-flood.holo', import.meta.url), 'utf8'));
  expect(nodes.filter(({ props }) => props.madeOf && !props.wet).map(({ id }) => id)).toEqual(['Dry board']);
});
