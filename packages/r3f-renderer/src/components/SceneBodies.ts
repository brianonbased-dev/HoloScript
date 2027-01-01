/**
 * The part of a scene that has weight and warmth: what falls, and the visitor walking about in it.
 * Changes only what is drawn and the camera. The scene itself is never written to.
 */
import { createElement, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { RefObject } from 'react';
import type { Camera, Object3D, PerspectiveCamera } from 'three';
import type { Being } from '../utils/being';
import { Falling } from '../utils/falling';
import { Heat, type Air } from '../utils/heat';
import { Doorways } from '../utils/doors';
import { WIDE, Walker } from '../utils/walker';
import type { Hands } from '../utils/walkAround';
import { nextPose } from '../utils/ways';

/** A slow frame walks no further than this, so nobody is flung across the scene. */
const LONGEST = 0.1;
/** Up or down while flying, in metres a second. */
const CLIMBS = 3;

/** How long one has to run for it to count as having done so, in seconds. */
const RAN = 0.7;
const did = (hands: Hands, what: string, times = 1) => hands.done.set(what, (hands.done.get(what) ?? 0) + times);

/** Does what a body can do of what was asked for, and hands on the rest. */
function act(walker: Walker, hands: Hands): void {
  const may = (move: string) => hands.way.moves.some(({ name }) => name === move);
  const rest: string[] = [];
  for (const what of hands.asked()) {
    if (what === 'jump') {
      if (may('jump') && walker.jump()) did(hands, 'jump');
    } else if (what === 'fly') {
      if (may('fly') && walker.fly(!walker.flying)) did(hands, 'fly');
    } else if (what === 'stance') {
      const next = nextPose(hands.way, walker.pose);
      if (!walker.flying && next !== walker.pose && walker.take(next)) {
        did(hands, next);
        did(hands, 'stance');
      }
    } else rest.push(what);
  }
  // Helping, stopping and using a thing are not the body's to do (SceneControls).
  rest.forEach((what) => hands.leave(what));
}

/** They steer no body: they look, and what they push moves the view. */
function watch(being: Being, hands: Hands, time: number): void {
  for (const what of hands.asked()) if (!['jump', 'fly', 'stance'].includes(what)) hands.leave(what);
  const climb = hands.climb();
  if (climb) did(hands, climb > 0 ? 'up' : 'down', time * 2);
  hands.go(time);
  being.drift(hands.push, climb, time);
}

/** One moment: things fall, the visitor walks, and each gets out of the other's way. */
export function liveOn(
  root: Object3D,
  seconds: number,
  falling: Falling | null,
  walking: { walker: Walker; hands: Hands; camera: PerspectiveCamera | Object3D; being?: Being } | null
): void {
  const time = Math.min(seconds, LONGEST);
  if (walking) {
    const { hands, camera, being } = walking;
    const walker = being ? being.mover : walking.walker;
    // Whoever they are, what is solid is looked at: the view from behind keeps out of the walls.
    if (being && walker !== being.own) being.own.see(root);
    if (!walker) {
      watch(being!, hands, time);
      falling?.update(root, time);
      being!.see(camera as Camera, time);
      return;
    }
    walker.see(root);
    act(walker, hands);
    hands.flying = walker.flying;
    hands.pose = walker.pose;
    const climb = hands.climb();
    if (climb) {
      walker.climb(climb * CLIMBS * time);
      did(hands, climb > 0 ? 'up' : 'down', time * 2);
    }
    const way = hands.go(time).map((speed) => speed * walker.speed) as [number, number];
    if (hands.running) did(hands, 'run', time / RAN);
    walker.walk(way[0] * time, way[1] * time);
    walker.settle(time);
    if (falling) {
      const back = falling.push(walker.feet.toArray(), walker.tall, WIDE * walker.size, way);
      if (back[0] || back[1]) walker.walk(...back);
    }
    if (being) {
      being.carry();
      falling?.update(root, time);
      return being.see(camera as Camera, time);
    }
    camera.position.set(walker.feet.x, walker.feet.y + walker.eyes, walker.feet.z);
    camera.rotation.set((hands.pitch * Math.PI) / 180, (hands.yaw * Math.PI) / 180, 0, 'YXZ');
  }
  falling?.update(root, time);
}

/** Before what is drawn on the glass (SceneControls), so that it never lags behind the eyes. */
const BEFORE_CONTROLS = -1;

export interface Walking {
  /** Their own body. */
  walker: Walker;
  hands: Hands;
  doorways: Doorways;
  /** Whose body they are in, and where they see it from. */
  being: Being;
}

interface SceneBodiesProps {
  /** What holds the world. Only what is in it is felt and moved. */
  root: RefObject<Object3D | null>;
  /** Is the visitor in this world? In one they have left, everything stays as it was. */
  here: boolean;
  falls: boolean;
  /** What its things warm and cool in. */
  air: Air;
  walking: { current: Walking | null };
  /** They went through a door, to the world of this name. */
  onDoor?: (to: string) => void;
}

export function SceneBodies({ root, here, falls, air, walking, onDoor }: SceneBodiesProps): ReactElement {
  const camera = useThree((state) => state.camera);
  const falling = useRef<Falling | null>(null);
  const heat = useMemo(() => new Heat(), []);
  useEffect(() => {
    if (!falls) return undefined;
    const mine = (falling.current = new Falling());
    return () => {
      mine.stop();
      heat.stop();
      falling.current = null;
    };
  }, [falls, heat]);
  useFrame(({ gl, scene }, seconds) => {
    const world = root.current;
    if (!world || !here || !(falls || walking.current)) return;
    liveOn(world, seconds, falling.current, walking.current && { ...walking.current, camera });
    for (const hit of falling.current?.hits.splice(0) ?? []) heat.hit(hit);
    if (falling.current) heat.update(world, Math.min(seconds, LONGEST), air);
    // The first spot of rot would hold the picture up while the phone works out how to draw it.
    const soon = heat.soon();
    if (soon) gl.compile(soon, camera, scene);
    // Somebody goes through a door on their own feet, or on those of the thing they steer.
    const mover = walking.current?.being.mover;
    const to = mover && walking.current?.doorways.through(world, mover.feet);
    if (to) {
      walking.current?.hands.done.set('door', 1);
      onDoor?.(to);
    }
  }, BEFORE_CONTROLS);
  return createElement('primitive', { object: heat.group, visible: here });
}
