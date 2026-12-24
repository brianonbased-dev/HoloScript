/**
 * While somebody chooses where a Way goes, the things it fits are lit and everything else is dim.
 * They shine through what is in front of them, so that one behind a wall is found as well. A Way
 * that goes on a spot has a mark on the ground there.
 */
import { BackSide, Group, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, type Camera, type Material, type Object3D, type Vector3 } from 'three';
import { Matrix4 } from 'three';
import type { Thing } from './being';

const OVER = 1500; // after the scene, before the shapes on the glass
// `visible` too: what is drawn together with others (drawnTogether.ts) is not drawn by itself.
const through = { visible: true, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false };

export class Lighting {
  readonly group = new Group();
  private readonly dark = new Mesh(new SphereGeometry(1, 12, 8), new MeshBasicMaterial({ ...through, color: '#09090b', opacity: 0.6, side: BackSide }));
  private readonly mark = new Group();
  private lit: { from: Mesh; copy: Mesh; edge: Mesh }[] = [];
  private made: Material[] = [];
  /** The things that are lit now, by their names. */
  names: string[] = [];

  constructor(scene: Object3D) {
    this.group.name = 'scene-lighting';
    this.dark.renderOrder = OVER;
    for (const [inner, outer, color] of [[0.22, 0.42, '#18181b'], [0.26, 0.38, '#ffffff']] as const) {
      const ring = new Mesh(new RingGeometry(inner, outer, 32), new MeshBasicMaterial({ ...through, color }));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = OVER + 5;
      this.mark.add(ring);
    }
    this.dark.visible = this.mark.visible = false;
    this.group.add(this.dark, this.mark);
    this.group.traverse((one) => (one.raycast = () => undefined));
    scene.add(this.group);
  }

  show(things: readonly Thing[]): void {
    this.clear();
    this.names = things.map(({ name }) => name);
    this.dark.visible = things.length > 0;
    for (const { at } of things)
      at.traverseVisible((one) => {
        const from = one as Mesh;
        if (!from.isMesh || !from.userData.sceneKey) return;
        const own = (Array.isArray(from.material) ? from.material[0] : from.material).clone();
        Object.assign(own, through);
        const white = new MeshBasicMaterial({ ...through, color: '#ffffff', side: BackSide });
        this.made.push(own, white);
        const copy = new Mesh(from.geometry, own);
        const edge = new Mesh(from.geometry, white);
        copy.renderOrder = OVER + 2;
        edge.renderOrder = OVER + 1;
        for (const each of [copy, edge]) {
          each.matrixAutoUpdate = each.frustumCulled = false;
          each.raycast = () => undefined;
          this.group.add(each);
        }
        this.lit.push({ from, copy, edge });
      });
  }

  spot(at: Vector3 | null): void {
    this.mark.visible = !!at;
    if (at) this.mark.position.copy(at).setY(at.y + 0.02);
  }

  /** Before every picture: they are where the things are. */
  follow(camera: Camera): void {
    if (this.dark.visible) {
      this.dark.position.copy(camera.position);
      this.dark.updateMatrixWorld(true);
    }
    for (const { from, copy, edge } of this.lit) {
      from.updateWorldMatrix(true, false);
      copy.matrix.copy(from.matrixWorld);
      edge.matrix.copy(from.matrixWorld).multiply(BIGGER);
      copy.matrixWorldNeedsUpdate = edge.matrixWorldNeedsUpdate = true;
    }
  }

  clear(): void {
    for (const { copy, edge } of this.lit) this.group.remove(copy, edge);
    for (const one of this.made) one.dispose();
    this.lit = [];
    this.made = [];
    this.names = [];
    this.dark.visible = this.mark.visible = false;
  }

  remove(): void {
    this.clear();
    this.group.removeFromParent();
    this.group.traverse((one) => {
      (one as Mesh).geometry?.dispose();
      ((one as Mesh).material as Material | undefined)?.dispose();
    });
  }
}
const BIGGER = new Matrix4().makeScale(1.15, 1.15, 1.15);
