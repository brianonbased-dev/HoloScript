/**
 * Things that look the same are drawn in one go, wherever each of them stands: fifteen steps of a
 * stair cost a phone as much as one. Each thing stays in the scene as it was, only no longer drawn
 * by itself, so it is clicked, walked on and moved as before. So is a wheel with what is fixed to it.
 */
import { Group, InstancedMesh, Material, type BufferGeometry, type Mesh, type Object3D } from 'three';
import { joined, piecesIn } from './onePiece';

/** Things drawn together are all drawn when any is in sight, so no more corners than this in one go. */
const MOST_CORNERS = 100_000;
/** Reading a shape that has no numbers of its own to tell it by, corner by corner, stops here. */
const MOST_READ = 5_000;
/** What two surfaces that look the same may still differ in. */
const NOT_LOOKS = new Set(['uuid', 'name', 'userData', 'version', '_listeners', '__r3f']);

const corners = (shape: BufferGeometry) => (shape.index ?? shape.getAttribute('position')).count;

function shapeText(shape: BufferGeometry, known: Map<BufferGeometry, string>): string {
  const { parameters } = shape as BufferGeometry & { parameters?: object };
  let text = known.get(shape);
  if (text === undefined) {
    if (parameters) text = shape.type + JSON.stringify(parameters);
    else if (corners(shape) > MOST_READ) text = shape.uuid;
    else text = [shape.index, ...Object.values(shape.attributes)].map((list) => list?.array.join()).join('|');
    known.set(shape, text);
  }
  return text;
}

function looksText(surface: Material, but = ''): string {
  const looks = Object.entries(surface).filter(([word]) => !NOT_LOOKS.has(word) && word !== but);
  return JSON.stringify(looks.map(([word, value]) => [word, value?.isTexture ? value.uuid : value])); // a picture by its name: written out it is all of its dots
}

/** One solid surface, not see-through (those are drawn from far to near), not so hot it glows, and not turned inside out by its size. */
function canShare({ isMesh, userData, material, geometry, matrixWorld, visible: shown }: Mesh): boolean {
  const { type, transparent, visible } = (material ?? {}) as Material;
  return isMesh && shown && !!userData.body && !userData.changesLook && type === 'MeshPhysicalMaterial' && visible && !transparent && !(material as Material).userData.glows && !!geometry.getAttribute('position') && matrixWorld.determinant() > 0;
}

interface Alike {
  drawn: InstancedMesh | Mesh;
  things: { thing: Mesh; surface: Material }[];
  /** For one piece: what moves it. */
  holder?: Object3D;
}

/** How a part of one piece looks but for its colour. Null for one with a picture on it, which a joined shape has no place for. */
function finish(part: Mesh): string | null {
  const pictured = Object.entries(part.material).some(([word, value]) => value?.isTexture && word !== 'envMap');
  // Seeds are where they are on the thing, and a joined shape has lost that.
  const seeded = (part.material as Material).onBeforeCompile !== Material.prototype.onBeforeCompile;
  if (pictured || seeded || part.userData.left !== undefined || !canShare(part) || !part.geometry.getAttribute('normal')) return null;
  return [part.castShadow, part.receiveShadow, looksText(part.material as Material, 'color')].join();
}

export class DrawnTogether {
  /** Goes beside the scene, after it, so everything in the scene has its place before this looks. */
  readonly group = new Group();
  private all: Alike[] = [];

  constructor(private readonly root: () => Object3D | null) {
    this.group.matrixWorldAutoUpdate = false; // places are read from the whole scene, not from what this is in
    this.group.updateMatrixWorld = () => this.follow();
  }

  /** Looks again at what is alike: whenever what is in the scene may have changed. */
  gather(): void {
    this.clear();
    const root = this.root();
    if (!root) return;
    root.updateWorldMatrix(true, true);
    for (const piece of piecesIn(root, finish)) {
      const drawn = joined(piece);
      this.group.add(drawn);
      this.all.push({ drawn, holder: piece.holder, things: piece.parts.map((thing) => ({ thing, surface: thing.material as Material })) });
      for (const { material } of piece.parts) (material as Material).visible = false;
    }
    const [alike, known] = [new Map<string, Mesh[]>(), new Map<BufferGeometry, string>()];
    root.traverse((one) => {
      const mesh = one as Mesh;
      if (!canShare(mesh)) return;
      const text = [mesh.castShadow, mesh.receiveShadow, looksText(mesh.material as Material), shapeText(mesh.geometry, known)].join();
      alike.set(text, [...(alike.get(text) ?? []), mesh]);
    });
    const goes = [...alike.values()].flatMap((things) => {
      const most = Math.max(1, Math.floor(MOST_CORNERS / corners(things[0].geometry)));
      return Array.from({ length: Math.ceil(things.length / most) }, (_, i) => things.slice(i * most, (i + 1) * most));
    });
    for (const things of goes) {
      const [first] = things;
      if (things.length < 2) continue;
      const { onBeforeCompile, customProgramCacheKey } = first.material as Material; // a copy leaves these out
      const drawn = new InstancedMesh(first.geometry, Object.assign((first.material as Material).clone(), { onBeforeCompile, customProgramCacheKey }), things.length);
      Object.assign(drawn, { castShadow: first.castShadow, receiveShadow: first.receiveShadow, raycast: () => undefined });
      this.group.add(drawn);
      this.all.push({ drawn, things: things.map((thing) => ({ thing, surface: thing.material as Material })) });
      for (const { material } of things) (material as Material).visible = false;
    }
    this.place();
  }

  /** Before every picture: each is where its thing is. One that began to look different is drawn by itself again. */
  private follow(): void {
    if (this.all.some(({ things, holder }) => things.some(({ thing, surface }) => (holder && thing.userData.left !== undefined) || thing.material !== surface || !thing.visible || surface.transparent || surface.userData.glows || thing.userData.changesLook))) this.gather();
    else this.place();
  }

  private place(): void {
    for (const { drawn, things, holder } of this.all) {
      if (!(drawn instanceof InstancedMesh)) {
        drawn.matrixWorld.copy(holder!.matrixWorld);
        continue;
      }
      const { array } = drawn.instanceMatrix;
      things.forEach(({ thing }, i) => {
        const { elements } = thing.matrixWorld;
        if (elements.every((n, at) => Math.fround(n) === array[i * 16 + at])) return;
        drawn.setMatrixAt(i, thing.matrixWorld);
        drawn.instanceMatrix.needsUpdate = true;
        drawn.boundingSphere = null; // where they are together is worked out again
      });
    }
  }

  clear(): void {
    for (const { drawn, things } of this.all) {
      for (const { surface } of things) surface.visible = true;
      (drawn.material as Material).dispose();
      if (drawn instanceof InstancedMesh) drawn.dispose();
      else drawn.geometry.dispose();
    }
    this.all = [];
    this.group.clear();
  }
}
