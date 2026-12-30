/**
 * Doors between worlds. A scene may hold more than one world: the first is the scene itself, and
 * each of the others is a `World` node among its children, named as a door says it. The doorway is
 * made by core's SceneDoors.ts, which leaves on its group where it leads and how big the opening is.
 */
import { Vector3, type Object3D } from 'three';
import type { R3FNode } from '@holoscript/core';

export const WORLD = 'World';
/** How near the light in the doorway someone's middle is when they are through, in metres. */
const NEAR = 0.35;
/** How far in front of the doorway they come out. */
const OUT = 1;
/** A doorstep this much higher or lower than the opening is still the doorway. */
const STEP = 0.4;

interface Door {
  to: string;
  width: number;
  bottom: number;
  top: number;
}

/** Names are the same however they are capitalised. */
export function sameWorld(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

/** The worlds in a scene, each as a scene of its own. The first is where a visit begins. */
export function worldsOf(scene: R3FNode): R3FNode[] {
  const others = (scene.children ?? []).filter((child) => child.type === WORLD);
  if (!others.length) return [scene];
  const first = { ...scene, children: scene.children!.filter((child) => child.type !== WORLD) };
  return [first, ...others.map((world) => ({ ...world, type: 'group' }))];
}

/** Every door that says where it leads. */
export function doorsIn(root: Object3D): { door: Door; at: Object3D }[] {
  const found: { door: Door; at: Object3D }[] = [];
  root.traverse((thing) => {
    const door = thing.userData.door as Door | undefined;
    if (door?.to) found.push({ door, at: thing });
  });
  return found;
}

function inDoorway({ door, at }: { door: Door; at: Object3D }, feet: Vector3): boolean {
  at.updateWorldMatrix(true, false);
  const { x, y, z } = at.worldToLocal(feet.clone());
  const deep = at.getWorldScale(new Vector3()).z || 1;
  return Math.abs(x) < door.width / 2 && Math.abs(z * deep) < NEAR && y > door.bottom - STEP && y < door.top;
}

/** Tells when a walker goes through a door. One they are standing in already does not count until they have left it. */
export class Doorways {
  private standingIn: Object3D | null | undefined;

  through(root: Object3D, feet: Vector3): string | null {
    const now = doorsIn(root).find((one) => inDoorway(one, feet));
    const before = this.standingIn;
    this.standingIn = now?.at ?? null;
    return now && before !== undefined && before !== now.at ? now.door.to : null;
  }
}

/** Where someone who came from the world `from` comes out: in front of the door that leads back there. */
export function comeOut(root: Object3D, from: string): { at: Vector3; towards: Vector3 } | null {
  const back = doorsIn(root).find(({ door }) => sameWorld(door.to, from));
  if (!back) return null;
  back.at.updateWorldMatrix(true, false);
  const foot = back.at.localToWorld(new Vector3(0, back.door.bottom, 0));
  const out = back.at.localToWorld(new Vector3(0, back.door.bottom, 1)).sub(foot).setY(0);
  if (out.lengthSq() < 1e-9) return null;
  out.normalize();
  return { at: foot.clone().addScaledVector(out, OUT), towards: foot.clone().addScaledVector(out, OUT + 3) };
}
