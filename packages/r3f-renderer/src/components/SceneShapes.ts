/**
 * The controls drawn as shapes, on the glass between the visitor and the scene. For a finger they
 * are what is pressed; for a mouse and keys they show the key. They are real shapes held in front
 * of the eyes, not a layer of the page, so a window that has no page around it can show them too.
 */
import { createElement, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, Mesh, MeshMatcapMaterial, PerspectiveCamera } from 'three';
import { getGeometry } from '../utils/materialUtils';
import { SHAPES, shapeLabel, shapesNow, spotOf, type ControlShape, type ShapeOf } from '../utils/controlShapes';
import type { Hands } from '../utils/walkAround';
import { drawSign } from './TextSign';

/** How far from the eyes, in metres: nearer than anything they can walk into. */
const AWAY = 0.2;
/** How strong one is drawn before it has been used, and after, for a finger that still needs it. */
const FRESH = 0.95;
const FAINT = 0.6;
/** How far the ball goes out of the middle of its ring, in pixels. */
const OUT = 34;
const ALL = Object.keys(SHAPES) as ShapeOf[];
const rad = (turn: readonly number[] = [0, 0, 0]) => turn.map((n) => (n * Math.PI) / 180) as [number, number, number];

export interface SceneShapesProps {
  hands: { current: Hands | null };
  hand: { current: 'touch' | 'keys' | null };
  /** Words under them as well? */
  words: boolean;
  /** Has it been shown for long enough? */
  over(what: ShapeOf): boolean;
  shapes?: Partial<Record<ShapeOf, Partial<ControlShape>>>;
}

function Label({ text, name }: { text: string; name: string }): ReactElement | null {
  const sign = useMemo(() => drawSign([text], '#ffffff'), [text]);
  // No wider than what it is written on.
  const high = sign ? Math.min(0.5, 1.5 / sign.aspect) : 0;
  useEffect(() => () => sign?.texture.dispose(), [sign]);
  if (!sign) return null;
  return createElement(
    'mesh',
    { name, scale: [high * sign.aspect, high, 1], renderOrder: 1003 },
    createElement('planeGeometry', { args: [1, 1] }),
    createElement('meshBasicMaterial', { map: sign.texture, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false })
  );
}

export function SceneShapes({ hands, hand, words, over, shapes = {} }: SceneShapesProps): ReactElement {
  const glass = useRef<Group>(null);

  useEffect(
    () => () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the hands in use when it goes away
      if (hands.current) hands.current.buttons = [];
    },
    [hands]
  );
  useFrame(({ camera, size }) => {
    const all = glass.current;
    const mine = hands.current;
    if (!all || !mine || !hand.current) return;
    const lens = camera as PerspectiveCamera;
    camera.updateMatrixWorld();
    all.position.setFromMatrixPosition(camera.matrixWorld);
    all.quaternion.setFromRotationMatrix(camera.matrixWorld);
    /** The size of a pixel, that far away. */
    const pixel = (2 * AWAY * Math.tan((lens.fov * Math.PI) / 360)) / size.height;
    const touch = hand.current === 'touch';
    const now = shapesNow(mine.may, mine.flying);
    mine.buttons = [];
    for (const what of ALL) {
      const holder = all.getObjectByName(what)!;
      const place = now.indexOf(what);
      const used = over(what);
      // A finger has nothing else to press, so for it they only grow faint.
      holder.visible = place >= 0 && (touch || !used);
      if (!holder.visible) continue;
      const spot = spotOf(place, size.width, size.height);
      const thumb = what === 'walk' ? mine.thumb : null;
      if (thumb) [spot.x, spot.y] = thumb.from;
      const [x, y, big] = [(spot.x - size.width / 2) * pixel, (size.height / 2 - spot.y) * pixel, spot.half * 2 * pixel];
      // Leaning towards the eyes, so that near the edge of the glass a ball is still round.
      holder.matrix.set(big, 0, (-x / AWAY) * big, x, 0, big, (-y / AWAY) * big, y, 0, 0, big, -AWAY, 0, 0, 0, 1);
      holder.matrixWorldNeedsUpdate = true;
      if (touch && what !== 'walk') mine.buttons.push({ press: what, x: spot.x, y: spot.y, reach: spot.half + 12 });
      if (what === 'walk') {
        const [dx, dy] = thumb ? [thumb.at[0] - thumb.from[0], thumb.at[1] - thumb.from[1]] : [0, 0];
        const far = Math.min(1, OUT / (Math.hypot(dx, dy) || 1)) / (spot.half * 2);
        holder.getObjectByName('shape')!.position.set(dx * far, -dy * far, 0);
      }
      holder.traverse((thing) => {
        const surface = (thing as Mesh).material as MeshMatcapMaterial | undefined;
        if (surface) surface.opacity = (used ? FAINT : FRESH) * (thing.name === 'plate' ? 0.35 : 1);
      });
      for (const side of ['touch', 'keys']) {
        const label = holder.getObjectByName(side);
        // The words have done their work once it has been used; the shape is still there to press.
        if (label) label.visible = side === hand.current && !used;
      }
    }
  });

  const flat = { transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false };
  return createElement(
    'group',
    { ref: glass, name: 'scene-shapes' },
    ...ALL.map((what) => {
      const shape = { ...SHAPES[what], ...shapes[what] };
      return createElement(
        'group',
        { key: what, name: what, matrixAutoUpdate: false },
        // Something dark behind it, so that it is seen against sand and sky alike.
        createElement(
          'mesh',
          { name: 'plate', renderOrder: 1000, scale: what === 'walk' ? 2.6 : 1.7 },
          createElement('circleGeometry', { args: [0.5, 40] }),
          createElement('meshBasicMaterial', { ...flat, color: '#101014' })
        ),
        what === 'walk'
          ? createElement(
              'mesh',
              { name: 'ring', renderOrder: 1001, scale: 2.6 },
              createElement('ringGeometry', { args: [0.46, 0.5, 40] }),
              createElement('meshBasicMaterial', { ...flat, color: shape.color })
            )
          : null,
        createElement(
          'mesh',
          { name: 'shape', renderOrder: 1002, rotation: rad(shape.rotation), scale: shape.scale ?? 1 },
          getGeometry(shape.geometry, what === 'walk' ? 1 : 0.8, {}, 'high'),
          createElement('meshMatcapMaterial', { ...flat, color: shape.color })
        ),
        ...(['touch', 'keys'] as const).map((side) => {
          const text = shapeLabel(what, side, words);
          return text
            ? createElement('group', { key: side, name: side, position: [0, what === 'walk' ? -1.6 : -0.6, 0] }, createElement(Label, { text, name: 'label' }))
            : null;
        })
      );
    })
  );
}
