/**
 * Plays the animations things in the scene have, and those a step starts (`animate "Door" { … }`),
 * with the meaning core's compiler/SceneAnimation.ts gives them.
 */
import * as THREE from 'three';
import {
  sceneAnimationValues,
  type AnimationValue,
  type SceneAnimation,
} from '@holoscript/core/compiler/scene-render-helpers';

/** A tab that slept, or a slow frame, moves on by at most this much. */
const LONGEST_FRAME_SECONDS = 0.1;

interface Playing {
  id: string;
  animation: SceneAnimation;
  time: number;
}

type Axis = 'x' | 'y' | 'z';

function put(object: THREE.Object3D, property: string, value: AnimationValue): boolean {
  const [place, axis] = property.split('.') as [string, Axis | undefined];
  if (place !== 'position' && place !== 'rotation' && place !== 'scale') return false;
  const turned = (n: number) => (place === 'rotation' ? THREE.MathUtils.degToRad(n) : n);
  if (axis) object[place][axis] = turned(value as number);
  else object[place].set(...((value as number[]).map(turned) as [number, number, number]));
  return true;
}

export class SceneAnimationPlayer {
  private playing: Playing[] = [];

  /** `look` changes a colour, a glow or how see-through a thing is. */
  constructor(
    private readonly find: (id: string) => THREE.Object3D | undefined,
    private readonly look: (object: THREE.Object3D, name: string, value: unknown) => void
  ) {}

  /** What it moves already, it moves this way from now on. */
  play(id: string, animation: SceneAnimation): void {
    const taken = new Set(animation.tracks.map(({ property }) => property));
    this.playing = this.playing.flatMap((one) => {
      if (one.id !== id) return [one];
      const tracks = one.animation.tracks.filter(({ property }) => !taken.has(property));
      return tracks.length ? [{ ...one, animation: { ...one.animation, tracks } }] : [];
    });
    this.playing.push({ id, animation, time: 0 });
  }

  update(delta: number): void {
    const step = Math.min(delta, LONGEST_FRAME_SECONDS);
    this.playing = this.playing.filter((one) => {
      const object = this.find(one.id);
      // A model that is still loading starts when it is there.
      if (!object) return true;
      one.time += step;
      const now = sceneAnimationValues(one.animation, one.time);
      if (!now) return true;
      for (const [property, value] of now.values) {
        if (!put(object, property, value)) this.look(object, property, value);
      }
      return !now.over;
    });
  }

  clear(): void {
    this.playing = [];
  }
}
