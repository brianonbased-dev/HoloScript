/** Eaten wood weighs less, and crumbles at its corners, unevenly and without a gap. */
import { expect, it } from 'vitest';
import { BoxGeometry, CylinderGeometry, Mesh, MeshPhysicalMaterial, Scene, ShaderLib, Vector3, type BufferGeometry, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { Falling } from '../utils/falling';
import { Heat, warmthOf } from '../utils/heat';
import { bodyOf, cornersOf, volumeOf } from '../utils/sceneBodies';
import { nowAt, plainOf, wears, wornOf } from '../utils/worn';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
function beam(more = 'wet: true', size: [number, number, number] = [0.5, 0.1, 0.1], name = 'Beam') {
  const text = `composition "S" { object "It" { geometry: "box" material: "wood" ${more} } }`;
  const { props } = all(new SceneIRCompiler().compileComposition(parseHolo(text).ast!) as unknown as Node).find(({ id }) => id === 'It')!;
  const mesh = new Mesh<BufferGeometry, MeshPhysicalMaterial>(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial());
  mesh.scale.set(...size);
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  const holder = new Scene().add(mesh);
  const [root, heat] = [new Scene().add(holder), new Heat()];
  const on = (days: number, humidity = 97) => { for (let i = 0; i < days; i++) heat.update(root, 0.1, { temperature: 20, humidity, clock: DAY / 0.1, asked: true }); return heat.eaten(mesh) ?? 0; };
  return { mesh, root, heat, on };
}
const points = (geometry: BufferGeometry, name = 'position') => Array.from({ length: geometry.getAttribute(name).count }, (_, i) => new Vector3().fromBufferAttribute(geometry.getAttribute(name), i));
const named = (p: Vector3) => p.toArray().map((n) => Math.round(n * 1e5)).join();

const SHAPES: [string, () => BufferGeometry, Vector3][] = [
  ['a beam', () => new BoxGeometry(1, 1, 1), new Vector3(0.5, 0.1, 0.1)],
  ['a log', () => new CylinderGeometry(0.1, 0.1, 0.5, 32), new Vector3(1, 1, 1)],
];
it.each(SHAPES)('%s has no gap in it when its corners are gone', (_, make, wide) => {
  const geometry = make();
  const before = volumeOf(new Mesh(geometry));
  wears(geometry, wide);
  expect(volumeOf(new Mesh(geometry))).toBeCloseTo(before, 9);
  const [at, worn, index] = [points(geometry), points(geometry, 'worn'), geometry.index!];
  const gone = at.map((p, i) => p.clone().add(worn[i]));
  // Every edge belongs to two sides that share both its ends, also once they are moved.
  const edges = new Map<string, number>();
  for (let i = 0; i < index.count; i += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [named(gone[index.getX(i + k)]), named(gone[index.getX(i + ((k + 1) % 3))])];
      if (a !== b) edges.set(`${a}/${b}`, (edges.get(`${a}/${b}`) ?? 0) + 1);
    }
  const open = [...edges].filter(([name, many]) => edges.get(name.split('/').reverse().join('/')) !== many);
  expect(open).toEqual([]);
});
it('the corners go in, each place by another amount, and the sides stay', () => {
  const [, make, wide] = SHAPES[0];
  const geometry = make();
  wears(geometry, wide);
  const [at, worn] = [points(geometry), points(geometry, 'worn').map((p) => p.multiply(wide))];
  const along: number[] = [];
  at.forEach((p, i) => {
    const off = [0, 1, 2].map((k) => (0.5 - Math.abs(p.getComponent(k))) * wide.getComponent(k)).sort((a, b) => a - b);
    for (let k = 0; k < 3; k++) expect(worn[i].getComponent(k) * p.getComponent(k)).toBeLessThanOrEqual(1e-9);
    if (off[1] > 0.0251) expect(worn[i].length()).toBe(0);
    if (off[1] < 1e-6 && off[2] > 0.02) along.push(worn[i].length());
  });
  expect(along.length).toBeGreaterThan(300);
  expect(Math.max(...along)).toBeLessThan(0.0105);
  expect(Math.max(...along) / Math.min(...along)).toBeGreaterThan(3);
  const off = () => nowAt(geometry, new Vector3(0, 0.5, 0.5)).sub(new Vector3(0, 0.5, 0.5)).length();
  expect(off()).toBe(0);
  wornOf(geometry).wornBy.value = 1;
  expect(off()).toBeGreaterThan(0);
});
it('the round side of a log stays, and a thin board has no corners to lose', () => {
  const [log, board] = [SHAPES[1][1](), new BoxGeometry(1, 1, 1)];
  wears(log, new Vector3(1, 1, 1));
  const worn = points(log, 'worn');
  points(log).forEach((p, i) => { if (Math.abs(p.y) < 0.224) expect(worn[i].length()).toBe(0); });
  expect(worn.some((p) => p.length() > 0.002)).toBe(true);
  wears(board, new Vector3(0.5, 0.005, 0.3));
  expect(board.getAttribute('worn')).toBeUndefined();
  expect(plainOf(board)).toBe(board);
});
it('a long beam costs little more than a short one', () => {
  const many = (long: number) => { const one = new BoxGeometry(1, 1, 1); wears(one, new Vector3(long, 0.1, 0.1)); return one.index!.count / 3; };
  expect(many(0.5)).toBeLessThan(15_000);
  expect(many(8)).toBeLessThan(15_000);
});
it('what bumps into it meets the whole of it', () => {
  const { mesh } = beam();
  mesh.updateMatrixWorld();
  const before = cornersOf(mesh.geometry, mesh.matrixWorld, true);
  wears(mesh.geometry, mesh.scale);
  expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(1000);
  expect(cornersOf(mesh.geometry, mesh.matrixWorld, true)).toEqual(before);
});
it('it begins once a twentieth is eaten, goes on with that, and every skin on it goes along', () => {
  const { mesh, heat, on } = beam();
  const by = () => wornOf(mesh.geometry).wornBy.value;
  let eaten = 0;
  for (let day = 0; day < 200 && eaten < 0.049; day++) { eaten = on(1); if (eaten < 0.05) expect(by()).toBe(0); }
  const some = (on(60), by());
  expect(some).toBeGreaterThan(0);
  expect(mesh.geometry.getAttribute('worn').count).toBeGreaterThan(1000);
  expect((on(60), by())).toBeGreaterThan(some);
  expect(by()).toBeCloseTo(Math.min(1, (heat.eaten(mesh)! - 0.05) / 0.5), 9);
  const told = (material: unknown) => {
    const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
    (material as MeshPhysicalMaterial).onBeforeCompile(shader, undefined as never);
    return shader;
  };
  const threads = heat.group.children.find((one) => (one as Mesh<BufferGeometry, MeshPhysicalMaterial>).material?.customProgramCacheKey?.() === 'threads') as Mesh;
  for (const { uniforms, vertexShader } of [told(mesh.material), told(threads.material)]) {
    expect(uniforms.wornBy).toBe(wornOf(mesh.geometry).wornBy);
    expect(vertexShader).toMatch(/worn \* (wornBy|vRotWorn)/);
  }
  heat.stop();
  expect(by()).toBe(0);
  expect(mesh.userData.eaten).toBeUndefined();
});
it('dry wood keeps its corners and its weight', () => {
  const { mesh, on } = beam('');
  on(400, 50);
  expect(wornOf(mesh.geometry).wornBy.value).toBe(0);
  expect(mesh.geometry.getAttribute('worn')).toBeUndefined();
  expect(mesh.userData.eaten).toBeUndefined();
});
it('eaten wood weighs as much less as was eaten of it, and lies where it lay', () => {
  const { mesh, root, on } = beam('wet: true @physics');
  const falling = new Falling();
  const fall = (seconds: number) => { for (let t = 0; t < seconds; t += 0.05) falling.update(root, 0.05); return falling.falling[0].body.mass; };
  expect(fall(0.5)).toBeCloseTo(3.75, 6);
  const high = mesh.getWorldPosition(new Vector3()).y;
  const eaten = on(150);
  expect(eaten).toBeGreaterThan(0.1);
  expect(Math.abs(fall(0.5) - 3.75 * (1 - eaten))).toBeLessThan(3.75 * 0.0101);
  expect(mesh.getWorldPosition(new Vector3()).y).toBeCloseTo(high, 3);
});
it('the cracks go by the rings and the grain of the tree it was sawn from', () => {
  const board = beam();
  board.on(60);
  const look = (mesh: Mesh<BufferGeometry, MeshPhysicalMaterial>) => {
    const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
    mesh.material.onBeforeCompile(shader, undefined as never);
    return shader.uniforms.rotHeart.value as { x: number; y: number; w: number };
  };
  const { x, y, w } = look(board.mesh);
  expect(w).toBe(0); // along x
  // The middle of the tree lies outside what was sawn from it.
  expect(Math.abs(x) > 0.05 || Math.abs(y) > 0.05).toBe(true);
  const post = beam('wet: true', [0.1, 0.5, 0.1], 'Post');
  post.on(60);
  expect(look(post.mesh).w).toBe(1);
});
