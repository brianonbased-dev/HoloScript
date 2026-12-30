/**
 * A wheel and what is fixed to it are one piece (core's SceneWorks.ts), so where only their colours differ
 * they can be drawn in one go. DrawnTogether does that; this says which parts, and makes the shape.
 */
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Piece {
  /** What moves all of it. */
  holder: Object3D;
  parts: Mesh[];
}

/** The parts under `root` that can be drawn as one. `alike` says how a part looks, but for its colour. */
export function piecesIn(root: Object3D, alike: (part: Mesh) => string | null): Piece[] {
  const pieces = new Map<string, Piece>();
  const look = (thing: Object3D, holder?: Object3D) => {
    if (thing.userData.works) holder = thing;
    const text = holder && thing.userData.onePiece ? alike(thing as Mesh) : null;
    const key = holder?.uuid + text!;
    if (text !== null && !pieces.get(key)?.parts.push(thing as Mesh)) pieces.set(key, { holder: holder!, parts: [thing as Mesh] });
    for (const child of thing.children) look(child, holder);
  };
  look(root);
  return [...pieces.values()].filter(({ parts }) => parts.length > 1);
}

/** One shape with all the corners of its parts, each where it is in the holder and in its own colour. */
export function joined({ holder, parts }: Piece): Mesh {
  const back = holder.matrixWorld.clone().invert();
  const shapes = parts.map(({ geometry, material, matrixWorld }) => {
    const shape = (geometry.index ? geometry.toNonIndexed() : new BufferGeometry().copy(geometry)).applyMatrix4(back.clone().multiply(matrixWorld));
    for (const word of Object.keys(shape.attributes)) if (word !== 'position' && word !== 'normal') shape.deleteAttribute(word);
    const colour = (material as MeshPhysicalMaterial).color.toArray();
    return shape.setAttribute('color', new Float32BufferAttribute(Array(shape.attributes.position.count).fill(colour).flat(), 3));
  });
  const surface = (parts[0].material as MeshPhysicalMaterial).clone();
  Object.assign(surface, { color: new Color('white'), vertexColors: true, visible: true });
  return Object.assign(new Mesh(mergeGeometries(shapes), surface), { castShadow: parts[0].castShadow, receiveShadow: parts[0].receiveShadow, raycast: () => undefined });
}
