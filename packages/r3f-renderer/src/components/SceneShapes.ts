/**
 * The controls as shapes, where a scene asks for them: real shapes held in front of the eyes, each
 * behind the page button it belongs to (utils/controlsOverlay.ts), which is what is pressed.
 */
import { createElement, useRef, type ReactElement } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group, PerspectiveCamera } from 'three';
import { getGeometry } from '../utils/materialUtils';
import { OWN_SHAPE, SHAPES, type ControlShape } from '../utils/controlShapes';
import type { Face } from '../utils/controlsOverlay';

/** How far from the eyes, in metres: nearer than anything they can walk into. */
const AWAY = 0.2;
const rad = (turn: readonly number[] = [0, 0, 0]) => turn.map((n) => (n * Math.PI) / 180) as [number, number, number];

export interface SceneShapesProps {
  /** Where each goes now, in pixels. */
  faces: () => readonly Face[];
  /** The world's own moves, which have a shape as well. */
  own: readonly string[];
  shapes?: Partial<Record<string, Partial<ControlShape>>>;
}

export function SceneShapes({ faces, own, shapes = {} }: SceneShapesProps): ReactElement {
  const glass = useRef<Group>(null);
  const all = [...Object.keys(SHAPES), ...own];
  useFrame(({ camera, size }) => {
    if (!glass.current) return;
    camera.updateMatrixWorld();
    glass.current.position.setFromMatrixPosition(camera.matrixWorld);
    glass.current.quaternion.setFromRotationMatrix(camera.matrixWorld);
    /** The size of a pixel, that far away. */
    const pixel = (2 * AWAY * Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360)) / size.height;
    const now = faces();
    for (const holder of glass.current.children) {
      const face = now.find(({ part }) => part === holder.name);
      holder.visible = !!face;
      if (!face) continue;
      const [x, y, big] = [(face.x - size.width / 2) * pixel, (size.height / 2 - face.y) * pixel, face.size * pixel];
      // Leaning towards the eyes, so that near the edge of the glass a ball is still round.
      holder.matrix.set(big, 0, (-x / AWAY) * big, x, 0, big, (-y / AWAY) * big, y, 0, 0, big, -AWAY, 0, 0, 0, 1);
      holder.matrixWorldNeedsUpdate = true;
      for (const plate of holder.children) {
        if (plate.name === 'shape') continue;
        plate.visible = !!face.plate && face.plate.round === (plate.name === 'round');
        if (!face.plate) continue;
        plate.position.set((face.plate.x - face.x) / face.size, (face.y - face.plate.y) / face.size, 0);
        plate.scale.setScalar(face.plate.size / face.size);
      }
    }
  });

  const flat = { transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false };
  return createElement(
    'group',
    { ref: glass, name: 'scene-shapes' },
    ...all.map((part) => {
      const shape = { ...(SHAPES[part] ?? OWN_SHAPE), ...shapes[part] };
      return createElement(
        'group',
        { key: part, name: part, matrixAutoUpdate: false, visible: false },
        // Something dark behind it, so that it is seen against sand and sky alike.
        ...(['round', 'square'] as const).map((name) =>
          createElement(
            'mesh',
            { key: name, name, renderOrder: 1000 },
            createElement(name === 'round' ? 'circleGeometry' : 'planeGeometry', { args: name === 'round' ? [0.5, 40] : [1, 1] }),
            createElement('meshBasicMaterial', { ...flat, color: '#18181b', opacity: 0.8 })
          )
        ),
        createElement(
          'mesh',
          { name: 'shape', renderOrder: 1002, rotation: rad(shape.rotation), scale: shape.scale ?? 1 },
          getGeometry(shape.geometry, 1, {}, 'high'),
          createElement('meshMatcapMaterial', { ...flat, color: shape.color })
        )
      );
    })
  );
}
