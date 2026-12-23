/**
 * Looking around a scene by hand. Drag to turn round it, pinch to come closer. Keys do the same:
 * arrows turn, + and - come closer and go back, 0 starts again.
 *
 * The page keeps its own scrolling: one finger up or down, and the wheel, still move the page. One
 * finger sideways, two fingers, or a pinch on a trackpad move the view.
 *
 * It moves only the camera, for this visitor. The scene is never written to.
 */
import { MathUtils, type PerspectiveCamera, type Camera } from 'three';

/** What a scene's camera may say about how far the view goes. */
export interface LookRules {
  min_distance_m?: unknown;
  max_distance_m?: unknown;
  min_pitch_deg?: unknown;
  max_pitch_deg?: unknown;
  min_yaw_deg?: unknown;
  max_yaw_deg?: unknown;
}

/** How far a press may wander and still be a click, in pixels. A finger is less steady. */
const STEADY = { touch: 10, other: 4 };
/** One turn of the view for this share of a drag across the window's height, in degrees. */
const TURN = 180;
const KEY_TURN = 15;
const KEY_CLOSER = 1.2;

type Point = [x: number, y: number];

/** Starts it. Gives back what stops it, which also puts the view back where it began. */
export function lookAround(
  canvas: HTMLElement,
  camera: Camera,
  target: readonly [number, number, number],
  rules: LookRules = {},
  moved: () => void = () => {}
): () => void {
  const lens = (camera as PerspectiveCamera).isPerspectiveCamera
    ? (camera as PerspectiveCamera)
    : null;
  const begin = {
    position: camera.position.clone(),
    turn: camera.quaternion.clone(),
    near: lens?.near ?? 0,
  };
  const [x, y, z] = begin.position.toArray().map((n, i) => n - target[i]);
  const far = Math.hypot(x, y, z);
  const start = {
    far: far || 1,
    pitch: far ? MathUtils.radToDeg(Math.asin(MathUtils.clamp(y / far, -1, 1))) : 0,
    yaw: MathUtils.radToDeg(Math.atan2(x, z)),
  };
  // Where the scene begins is always allowed, whatever its limits say.
  const between = (least: unknown, most: unknown, unsaid: Point, at: number): Point => [
    Math.min(typeof least === 'number' && Number.isFinite(least) ? least : unsaid[0], at),
    Math.max(typeof most === 'number' && Number.isFinite(most) ? most : unsaid[1], at),
  ];
  const range = {
    far: between(
      rules.min_distance_m,
      rules.max_distance_m,
      [start.far / 5, start.far * 5],
      start.far
    ),
    pitch: between(rules.min_pitch_deg, rules.max_pitch_deg, [-85, 85], start.pitch),
    yaw: between(rules.min_yaw_deg, rules.max_yaw_deg, [-Infinity, Infinity], start.yaw),
  };
  // Straight up or down there is no way round to face, and nearer than nothing there is no view.
  range.far[0] = Math.max(range.far[0], start.far / 1000);
  range.pitch = [Math.max(range.pitch[0], -89.9), Math.min(range.pitch[1], 89.9)];
  let now = { ...start };

  const putBack = () => {
    now = { ...start };
    camera.position.copy(begin.position);
    camera.quaternion.copy(begin.turn);
    if (lens && lens.near !== begin.near) {
      lens.near = begin.near;
      lens.updateProjectionMatrix();
    }
    moved();
  };
  const look = (yaw: number, pitch: number, closer = 1) => {
    now = {
      far: MathUtils.clamp(now.far / closer, ...range.far),
      pitch: MathUtils.clamp(now.pitch + pitch, ...range.pitch),
      yaw: MathUtils.clamp(now.yaw + yaw, ...range.yaw),
    };
    const [up, round] = [MathUtils.degToRad(now.pitch), MathUtils.degToRad(now.yaw)];
    camera.position.set(
      target[0] + now.far * Math.cos(up) * Math.sin(round),
      target[1] + now.far * Math.sin(up),
      target[2] + now.far * Math.cos(up) * Math.cos(round)
    );
    camera.lookAt(...target);
    // Things nearer than this are cut open, so it comes along when the view does.
    const near = Math.min(begin.near, now.far / 20);
    if (lens && lens.near !== near) {
      lens.near = near;
      lens.updateProjectionMatrix();
    }
    moved();
  };

  const down = new Map<number, Point>();
  let began: Point = [0, 0];
  let dragging = false;
  let dragged = false; // so the click that ends it is not one; the next press starts afresh
  /** The middle of what is down, and how far apart it is. */
  const grip = () => {
    const [a, b = a] = [...down.values()];
    return {
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      apart: Math.hypot(a[0] - b[0], a[1] - b[1]),
    };
  };

  const listeners: [string, (event: never) => void][] = [
    [
      'pointerdown',
      (event: PointerEvent) => {
        if (event.button !== 0 || down.size === 2) return;
        if (!down.size) {
          began = [event.clientX, event.clientY];
          dragging = dragged = false;
        }
        down.set(event.pointerId, [event.clientX, event.clientY]);
        if (down.size === 2) dragging = dragged = true;
      },
    ],
    [
      'pointermove',
      (event: PointerEvent) => {
        if (!down.has(event.pointerId)) return;
        const at: Point = [event.clientX, event.clientY];
        if (!dragging) {
          const [across, along] = [Math.abs(at[0] - began[0]), Math.abs(at[1] - began[1])];
          const touch = event.pointerType === 'touch';
          if (Math.hypot(across, along) <= (touch ? STEADY.touch : STEADY.other)) return;
          if (touch && along > across) return; // the page is about to scroll
          dragging = dragged = true;
          canvas.setPointerCapture(event.pointerId);
        }
        const before = grip();
        down.set(event.pointerId, at);
        const after = grip();
        const turn = TURN / (canvas.clientHeight || 400);
        const closer = before.apart > 0 && after.apart > 0 ? after.apart / before.apart : 1;
        look((before.x - after.x) * turn, (after.y - before.y) * turn, closer);
      },
    ],
    ['pointerup', (event: PointerEvent) => void down.delete(event.pointerId)],
    ['pointercancel', (event: PointerEvent) => void down.delete(event.pointerId)],
    [
      'click',
      (event: MouseEvent) => {
        if (dragged) event.stopImmediatePropagation();
      },
    ],
    [
      'touchmove',
      (event: TouchEvent) => {
        if (event.touches.length > 1 && event.cancelable) event.preventDefault();
      },
    ],
    [
      'wheel',
      (event: WheelEvent) => {
        if (!event.ctrlKey) return; // how a browser says "pinch" for a trackpad
        event.preventDefault();
        look(0, 0, Math.exp(MathUtils.clamp(-event.deltaY, -50, 50) / 100));
      },
    ],
    [
      'keydown',
      (event: KeyboardEvent) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'ArrowRight') look(-KEY_TURN, 0);
        else if (event.key === 'ArrowLeft') look(KEY_TURN, 0);
        else if (event.key === 'ArrowDown') look(0, KEY_TURN);
        else if (event.key === 'ArrowUp') look(0, -KEY_TURN);
        else if (event.key === '+' || event.key === '=') look(0, 0, KEY_CLOSER);
        else if (event.key === '-' || event.key === '_') look(0, 0, 1 / KEY_CLOSER);
        else if (event.key === '0') putBack();
        else return;
        event.preventDefault();
      },
    ],
  ];
  const how = { capture: true, passive: false };
  for (const [type, act] of listeners) canvas.addEventListener(type, act as EventListener, how);
  const style = {
    touchAction: canvas.style.touchAction ?? '',
    cursor: canvas.parentElement?.style.cursor ?? '',
  };
  canvas.style.touchAction = 'pan-y';
  if (canvas.parentElement) canvas.parentElement.style.cursor = 'grab';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute(
    'aria-label',
    '3D scene. Drag or use the arrow keys to look around, plus and minus to come closer or go back, 0 to start again.'
  );

  return () => {
    for (const [type, act] of listeners)
      canvas.removeEventListener(type, act as EventListener, how);
    canvas.style.touchAction = style.touchAction;
    if (canvas.parentElement) canvas.parentElement.style.cursor = style.cursor;
    putBack();
  };
}
