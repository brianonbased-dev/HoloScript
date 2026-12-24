/**
 * The part of a scene that has weight: what falls, and the visitor walking about in it.
 * Moves only what is drawn and the camera. The scene itself is never written to.
 */
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { RefObject } from 'react';
import type { Object3D, PerspectiveCamera } from 'three';
import { Falling } from '../utils/falling';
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

/** One moment: things fall, the visitor walks, and each gets out of the other's way. */
export function liveOn(
  root: Object3D,
  seconds: number,
  falling: Falling | null,
  walking: { walker: Walker; hands: Hands; camera: PerspectiveCamera | Object3D } | null
): void {
  const time = Math.min(seconds, LONGEST);
  if (walking) {
    const { walker, hands, camera } = walking;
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
      const back = falling.push(walker.feet.toArray(), walker.tall, WIDE, way);
      if (back[0] || back[1]) walker.walk(...back);
    }
    camera.position.set(walker.feet.x, walker.feet.y + walker.eyes, walker.feet.z);
    camera.rotation.set((hands.pitch * Math.PI) / 180, (hands.yaw * Math.PI) / 180, 0, 'YXZ');
  }
  falling?.update(root, time);
}

/** Before what is drawn on the glass (SceneControls), so that it never lags behind the eyes. */
const BEFORE_CONTROLS = -1;

export interface Walking {
  walker: Walker;
  hands: Hands;
  doorways: Doorways;
}

interface SceneBodiesProps {
  /** What holds the world. Only what is in it is felt and moved. */
  root: RefObject<Object3D | null>;
  /** Is the visitor in this world? In one they have left, everything stays as it was. */
  here: boolean;
  falls: boolean;
  walking: { current: Walking | null };
  /** They went through a door, to the world of this name. */
  onDoor?: (to: string) => void;
}

export function SceneBodies({ root, here, falls, walking, onDoor }: SceneBodiesProps): null {
  const camera = useThree((state) => state.camera);
  const falling = useRef<Falling | null>(null);
  useEffect(() => {
    if (!falls) return undefined;
    const mine = (falling.current = new Falling());
    return () => {
      mine.stop();
      falling.current = null;
    };
  }, [falls]);
  useFrame((_state, seconds) => {
    const world = root.current;
    if (!world || !here || !(falls || walking.current)) return;
    liveOn(world, seconds, falling.current, walking.current && { ...walking.current, camera });
    const to = walking.current?.doorways.through(world, walking.current.walker.feet);
    if (to) {
      walking.current?.hands.done.set('door', 1);
      onDoor?.(to);
    }
  }, BEFORE_CONTROLS);
  return null;
}
