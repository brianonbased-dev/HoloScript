/**
 * A thing with other shapes taken out of it: `cut { ... }` (core's CutShape.ts works it out).
 * Its solid pieces go with it, so what falls goes into the hole and not on top of it.
 */
import { createElement, type ReactElement } from 'react';
import { extend } from '@react-three/fiber';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { cutThing } from '@holoscript/core/compiler/scene-render-helpers';

export class HoloCutGeometry extends BufferGeometry {
  /** `asked` is text, so that it is worked out again only when the scene changes it. */
  constructor(asked: string) {
    super();
    const { shape, said, cuts } = JSON.parse(asked);
    const made = cutThing(shape, said, cuts);
    if (!made) return;
    this.setAttribute('position', new Float32BufferAttribute(made.positions, 3));
    this.setAttribute('normal', new Float32BufferAttribute(made.normals, 3));
    // What was inside, for fruit (rot.ts). More than 1, by how far its skin goes from its middle (peel.ts).
    let far = 0;
    for (let i = 0; i < made.outer; i++) far = Math.max(far, Math.hypot(...made.positions.slice(3 * i, 3 * i + 3)));
    this.setAttribute('flesh', new Float32BufferAttribute(Array.from({ length: made.positions.length / 3 }, (_, i) => (i < made.outer ? 0 : 1 + far)), 1));
    this.setIndex(made.indices);
    this.userData.parts = made.parts;
  }
}

extend({ HoloCutGeometry });

export function cutShape(shape: string, props: Record<string, unknown>): ReactElement {
  const { size, scale, radius, height, radiusTop, radiusBottom, radialSegments, cut: cuts } = props;
  const said = { size, scale, radius, height, radiusTop, radiusBottom, radialSegments };
  return createElement('holoCutGeometry', { args: [JSON.stringify({ shape, said, cuts })] });
}
