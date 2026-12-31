/**
 * A scene's planet as time goes on in it: where the sun is and how warm the air is. The hours go by the scene's own
 * `clock`, and only while somebody is there. What the scene says itself is held: with `temperature` the air stays as
 * warm as that, and the sun goes round all the same.
 */
import type { R3FNode } from '@holoscript/core';
import { sunAt, type ScenePlanet, type Sun } from '@holoscript/core/compiler/scene-render-helpers';
import { airOf, type Air } from './heat';
import { PlanetWarmth, type Warmths } from './planetWarmth';
import { findNode } from './sceneForWindow';

/** The planet the compiler has put on the scene's surroundings, if it is on one. */
export const planetIn = (node: R3FNode): ScenePlanet | undefined => findNode(node, 'Environment')?.props?.planet as ScenePlanet | undefined;

export class PlanetLife {
  /** Since the scene opened, by its own clock. */
  hours = 0;
  sun: Sun;
  warmth: Warmths;
  readonly warms: PlanetWarmth;

  constructor(readonly planet: ScenePlanet) {
    this.warms = new PlanetWarmth(planet);
    this.sun = sunAt(planet, 0);
    this.warmth = this.warms.at(0);
  }

  /** So many seconds of the visitor's go by. */
  go(seconds: number, clock: number): void {
    this.hours += (seconds * clock) / 3600;
    this.sun = sunAt(this.planet, this.hours);
    this.warmth = this.warms.at(this.hours);
  }

  /** The air of the scene now. `props` is what its `environment` says. */
  air(props: Record<string, unknown> = {}): Air {
    const said = airOf(props);
    const none = this.planet.air === 0;
    return {
      ...said,
      asked: true,
      ...(typeof props.temperature !== 'number' && { temperature: this.warmth.air }),
      ...(none && { none, humidity: undefined }),
    };
  }
}
