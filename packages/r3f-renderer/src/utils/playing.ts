/**
 * Plays the animations of one thing in a scene window (core's SceneAnimation.ts says what they mean).
 *
 * It works in the scene's own words: places as they are written, turns in degrees. Only at the end
 * is that put on what is drawn, over where the scene has the thing. What a thing is a part of may
 * move too, and its own `animate` moves what holds it, so each adds to the others.
 */
import { Euler, MathUtils, type Color, type Material, type Mesh, type Object3D } from 'three';
import {
  checkSceneAnimations,
  movesPlace,
  sceneAnimationValues,
  startedAnimation,
  type AnimationValue,
  type SceneAnimation,
} from '@holoscript/core/compiler/scene-render-helpers';
import type { R3FNode } from '@holoscript/core';
import { laidThenTurned } from './sceneForWindow';

/** A tab that slept, or a slow frame, moves on by at most this much. */
const LONGEST_FRAME_SECONDS = 0.1;
const AXES = ['x', 'y', 'z'];
type Three = [number, number, number];
type Place = 'position' | 'rotation' | 'scale';

/** How the scene has a thing before anything moves it: turns in degrees. */
export interface Rest extends Record<Place, Three> {
  /** A plane that is drawn upright and laid down (sceneForWindow.ts). */
  laidFlat: boolean;
  /** Its size is that of its parts too: `scale_parts: true` (core's SceneParts.ts). */
  scaleParts: boolean;
  looks: Record<string, unknown>;
}

const numbers = (value: unknown, unsaid: number): Three =>
  Array.isArray(value)
    ? (AXES.map((_, i) => (Number.isFinite(value[i]) ? value[i] : unsaid)) as Three)
    : typeof value === 'number' && Number.isFinite(value)
      ? [value, value, value]
      : [unsaid, unsaid, unsaid];

/** `props` as sceneForWindow leaves them, and `looks` as the surface is made with. */
export function restOf(props: Record<string, unknown>, looks: Record<string, unknown> = {}): Rest {
  const laidFlat = !!props.laidFlat;
  const [x, y, z] = numbers(props.scale, 1);
  const turn = props.partsTurn ?? (laidFlat ? undefined : props.rotation);
  return {
    position: numbers(props.position, 0),
    rotation: numbers(turn, 0).map(MathUtils.radToDeg) as Three,
    scale: laidFlat ? [x, z, y] : [x, y, z],
    laidFlat,
    scaleParts: props.scale_parts === true,
    looks,
  };
}

/** How large the group is that the parts of a thing are in, before it grows. */
export const sizeOfParts = (props: Record<string, unknown>): Three =>
  props.scale_parts === true ? restOf(props).scale : [1, 1, 1];

/** A place, turn and size for openingView.ts, in three.js's words: where a thing is before it moves. */
export const restPlace = ({ position, rotation, scale }: Record<string, unknown>) => ({
  position: numbers(position, 0),
  rotation: numbers(rotation, 0),
  scale: numbers(scale, 1),
});

/** Does it move, or can a click make it move by an animation of its own? */
export const hasMovingPlace = (node: R3FNode): boolean =>
  checkSceneAnimations(node.animations).some(({ tracks }) =>
    tracks.some(({ property }) => movesPlace(property))
  );

interface Playing {
  animation: SceneAnimation;
  time: number;
}

export class Playing3D {
  private playing: Playing[] = [];
  /** What the animations have said so far, by axis. It stays when they are over. */
  private places = new Map<Place, (number | undefined)[]>();
  private looks = new Map<string, AnimationValue>();
  /** The looks as they are on the surface now, and which surface that is. */
  private shown = new Map<string, AnimationValue>();
  private surface: Material | undefined;
  private rest: Rest = restOf({});

  /** Where the scene has it now. What a click has put elsewhere is there, and not where an animation left it. */
  settle(rest: Rest, mesh: Object3D | null, parts: Object3D | null): void {
    const before = this.rest;
    const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    this.rest = rest;
    for (const place of ['position', 'rotation', 'scale'] as const)
      if (differs(before[place], rest[place]) && this.places.delete(place) && mesh)
        this.put(mesh, parts, place);
    for (const look of [...this.looks.keys()]) {
      if (!differs(before.looks[look], rest.looks[look])) continue;
      this.looks.delete(look);
      this.shown.delete(look);
    }
  }

  /** Begins again: everything back where the scene has it, and what starts by itself starts. */
  begin(node: R3FNode, mesh: Object3D | null, parts: Object3D | null): void {
    const places = [...this.places.keys()];
    const looks = [...this.looks.keys()];
    this.playing = [];
    this.places.clear();
    this.looks.clear();
    if (mesh) {
      for (const place of places) this.put(mesh, parts, place);
      this.unlook(looks);
    }
    this.shown.clear();
    for (const animation of checkSceneAnimations(node.animations))
      if (animation.starts) this.play(animation);
  }

  /** Starts one, by its name or by its words. What it moves already, it moves this way from now on. */
  start(node: R3FNode, move: unknown): void {
    const animation = startedAnimation(node, move, (word) => this.now(word));
    if (animation) this.play(animation);
  }

  private play(animation: SceneAnimation): void {
    const taken = new Set(animation.tracks.map(({ property }) => property));
    this.playing = this.playing.flatMap((one) => {
      const tracks = one.animation.tracks.filter(({ property }) => !taken.has(property));
      return tracks.length ? [{ ...one, animation: { ...one.animation, tracks } }] : [];
    });
    this.playing.push({ animation, time: 0 });
  }

  /** How it is at this moment, as a scene would write it. */
  private now(word: string): unknown {
    if (word === 'position' || word === 'rotation' || word === 'scale') return this.placeNow(word);
    return this.looks.get(word) ?? this.rest.looks[word];
  }

  private placeNow(place: Place): Three {
    const said = this.places.get(place);
    return this.rest[place].map((n, i) => said?.[i] ?? n) as Three;
  }

  update(seconds: number, mesh: Object3D, parts: Object3D | null): void {
    const step = Math.min(seconds, LONGEST_FRAME_SECONDS);
    const moved = new Set<Place>();
    this.playing = this.playing.filter((one) => {
      one.time += step;
      const now = sceneAnimationValues(one.animation, one.time);
      if (!now) return true;
      for (const [property, value] of now.values) {
        if (!movesPlace(property)) {
          this.looks.set(property, value);
          continue;
        }
        const [place, axis] = property.split('.') as [Place, string | undefined];
        const said = this.places.get(place) ?? [];
        if (axis) said[AXES.indexOf(axis)] = value as number;
        this.places.set(place, axis ? said : [...(value as number[])]);
        moved.add(place);
      }
      return !now.over;
    });
    for (const place of moved) this.put(mesh, parts, place);
    if (moved.size) mesh.userData.wasMoved?.(); // some of it may have melted (heat.ts)
    this.look(mesh);
  }

  private put(mesh: Object3D, parts: Object3D | null, place: Place): void {
    const now = this.placeNow(place);
    const { laidFlat, scale, scaleParts } = this.rest;
    if (place === 'position') {
      mesh.position.set(...now);
      parts?.position.set(...now);
    } else if (place === 'rotation') {
      const turn = now.map(MathUtils.degToRad) as Three;
      mesh.rotation.copy(new Euler(...((laidFlat ? laidThenTurned(turn) : turn) as Three)));
      parts?.rotation.set(...turn);
    } else {
      const [x, y, z] = now;
      mesh.scale.set(...((laidFlat ? [x, z, y] : now) as Three));
      // Parts keep their own size, and grow as much as it grows. With `scale_parts` they have its size.
      parts?.scale.set(
        ...(now.map((n, i) => (scale[i] && !scaleParts ? n / scale[i] : n)) as Three)
      );
    }
  }

  /** The looks go on the surface it is drawn with, which may be another one than in the last picture. */
  private look(mesh: Object3D): void {
    if (!this.looks.size) return;
    const material = (mesh as Mesh).material as Material | undefined;
    if (!material) return; // it only holds its parts
    // Things that look the same are drawn in one go (drawnTogether.ts), but not one that changes.
    mesh.userData.changesLook = true;
    if (material !== this.surface) this.shown.clear();
    this.surface = material;
    for (const [look, value] of this.looks) {
      if (this.shown.get(look) === value) continue;
      this.shown.set(look, value);
      paint(material, look, value);
      if (look === 'opacity' && (value as number) < 1) seeThrough(material, true);
    }
  }

  private unlook(looks: string[]): void {
    const { surface } = this;
    if (!surface) return;
    const { opacity, transparent } = this.rest.looks;
    for (const look of looks) {
      const unsaid = look === 'color' ? '#ffffff' : look === 'emissive' ? '#000000' : 1;
      paint(surface, look, (this.rest.looks[look] ?? unsaid) as AnimationValue);
      if (look === 'opacity') seeThrough(surface, !!transparent || Number(opacity ?? 1) < 1);
    }
  }
}

function paint(material: Material, look: string, value: AnimationValue): void {
  const now = (material as unknown as Record<string, unknown>)[look];
  if ((now as Color | undefined)?.isColor) (now as Color).set(value as string);
  else if (now !== undefined) Object.assign(material, { [look]: value });
}

/** three.js decides when a surface is made whether it can be seen through, and makes it again when told. */
function seeThrough(material: Material, yes: boolean): void {
  if (material.transparent === yes) return;
  material.transparent = yes;
  material.needsUpdate = true;
}
