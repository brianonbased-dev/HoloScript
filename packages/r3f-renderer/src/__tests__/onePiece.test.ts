/** A wheel and what is fixed to it are drawn in one go, and look and act as if each were drawn by itself. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Color, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, Raycaster, Scene, Texture, Vector3 } from 'three';
import { DrawnTogether } from '../utils/drawnTogether';
import { gearGeometry, HoloOutlineGeometry } from '../utils/outlineGeometry';

function part(color: string, looks: object = {}) {
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial({ color, ...looks }));
  mesh.userData = { body: { solid: true }, onePiece: true };
  return mesh;
}
/** A turned wheel that holds `parts`, as MeshNode makes it. */
function wheel(...parts: Mesh[]) {
  const [scene, holder] = [new Scene(), new Group().add(...parts)];
  holder.userData = { works: { train: 0 } };
  holder.position.set(1, 2, 3);
  const together = new DrawnTogether(() => holder);
  scene.add(holder, together.group);
  together.gather();
  scene.updateMatrixWorld();
  return { scene, holder, together, drawn: () => together.group.children as Mesh[] };
}
const hidden = (mesh: Mesh) => !(mesh.material as MeshPhysicalMaterial).visible;
/** Every corner of a mesh where it is in the scene, with its colour. */
function corners(mesh: Mesh): string[] {
  const { position, color } = mesh.geometry.attributes;
  const { index } = mesh.geometry;
  const own = (mesh.material as MeshPhysicalMaterial).color;
  return Array.from({ length: (index ?? position).count }, (_, i) => {
    const n = index ? index.getX(i) : i;
    const look = color ? new Color(color.getX(n), color.getY(n), color.getZ(n)) : own;
    return [...new Vector3().fromBufferAttribute(position as never, n).applyMatrix4(mesh.matrixWorld).toArray(), ...look.toArray()].map((x) => x.toFixed(4)).join();
  });
}

describe('one piece', () => {
  it('has every corner of its parts, where they were and in their own colours', () => {
    const parts = [part('gold'), part('silver'), part('blue')];
    parts[1].position.set(0.5, 0, 1);
    parts[1].rotation.set(0.3, 0.2, 0.1);
    parts[1].geometry = new CylinderGeometry(0.2, 0.3, 1, 12) as never;
    parts[2].scale.set(0.1, 2, 0.3);
    parts[2].geometry = new HoloOutlineGeometry('gear', 1, 12, 0.1) as never;
    const { drawn } = wheel(...parts);
    expect(parts.map(hidden)).toEqual([true, true, true]);
    expect(drawn()).toHaveLength(1);
    expect(corners(drawn()[0])).toEqual(parts.flatMap(corners));
  });
  it('turns with its wheel', () => {
    const { scene, holder, drawn } = wheel(part('gold'), part('silver'));
    holder.rotation.z = 1;
    scene.updateMatrixWorld();
    expect(drawn()[0].matrixWorld.equals(holder.matrixWorld)).toBe(true);
  });
  it('leaves out what has another finish, a picture on it, or moves by itself', () => {
    const [rough, pictured, own] = [part('gold', { roughness: 0.1 }), part('gold', { map: new Texture() }), part('gold')];
    const other = new Group().add(own);
    other.userData = { works: { train: 1 } };
    const { holder, together, drawn } = wheel(part('gold'), part('silver'), rough, pictured);
    holder.add(other);
    together.gather();
    expect(drawn()).toHaveLength(1);
    expect([rough, pictured, own].map(hidden)).toEqual([false, false, false]);
  });
  it('a part that begins to melt is drawn by itself, and the rest still as one', () => {
    const parts = [part('gold'), part('silver'), part('red')];
    const { scene, together, drawn } = wheel(...parts);
    parts[2].userData.left = 0.5;
    scene.updateMatrixWorld();
    together.group.updateMatrixWorld();
    expect(parts.map(hidden)).toEqual([true, true, false]);
    expect(drawn()).toHaveLength(1);
  });
  it('is still tapped part by part, and each draws itself again when the scene goes away', () => {
    const parts = [part('gold'), part('silver')];
    parts[1].position.x = 5;
    const { scene, together } = wheel(...parts);
    const hits = new Raycaster(new Vector3(6, 2, 9), new Vector3(0, 0, -1)).intersectObject(scene, true);
    expect(new Set(hits.map(({ object }) => object))).toEqual(new Set([parts[1]]));
    together.clear();
    expect(parts.map(hidden)).toEqual([false, false]);
  });
});

describe('a gear', () => {
  const thick = (...args: ConstructorParameters<typeof HoloOutlineGeometry>) => {
    const shape = new HoloOutlineGeometry(...args);
    shape.computeBoundingBox();
    return shape.boundingBox!.max.z - shape.boundingBox!.min.z;
  };
  it.each([3, 2000, 5.5, 'many'])('with teeth that cannot be drawn (%s) is the plain gear it always was', (teeth) => {
    const args = (words: Record<string, unknown>) => (gearGeometry(2, words).props as { args: unknown[] }).args;
    expect(args({ teeth })).toEqual(['gear', 2]);
    expect(args({ teeth: 1000 })).toEqual(['gear', 2, 1000, undefined]);
  });
  it('is as thick as its height, and as it always was without one', () => {
    expect(thick('gear', 0.05, 30, 0.002)).toBeCloseTo(0.002, 6);
    expect(thick('gear', 2, 0, 0.1)).toBeCloseTo(0.1, 6);
    expect(thick('gear', 2)).toBeCloseTo(0.52, 6);
  });
});
