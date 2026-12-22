/** Star, heart, gear, lightning and crystal, about one unit across and centred like the other shapes. */
import { createElement, type ReactElement } from 'react';
import { extend } from '@react-three/fiber';
import { ExtrudeGeometry, OctahedronGeometry, Shape } from 'three';

type Point = readonly [x: number, y: number];

/** Points on a ring that goes in and out: a star's tips, or a gear's teeth. */
function ring(count: number, radiusOf: (i: number) => number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = Math.PI / 2 + (i / count) * Math.PI * 2;
    return [Math.cos(angle) * radiusOf(i), Math.sin(angle) * radiusOf(i)] as const;
  });
}

const OUTLINES = {
  star: ring(10, (i) => (i % 2 ? 0.21 : 0.5)),
  gear: ring(40, (i) => (i % 4 < 2 ? 0.5 : 0.38)),
  heart: Array.from({ length: 48 }, (_, i): Point => {
    const t = (i / 48) * Math.PI * 2;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return [(16 * Math.sin(t) ** 3) / 32, y / 32];
  }),
  lightning: [
    [0.12, 0.5], [-0.28, -0.06], [-0.02, -0.06], [-0.12, -0.5], [0.28, 0.1], [0.03, 0.1], [0.24, 0.5],
  ],
} satisfies Record<string, Point[]>;

export type OutlineWord = keyof typeof OUTLINES | 'crystal';

export class HoloOutlineGeometry extends ExtrudeGeometry {
  constructor(word: keyof typeof OUTLINES, size: number) {
    const shape = new Shape();
    OUTLINES[word].forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    shape.closePath();
    super(shape, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2 });
    this.center();
    this.scale(size, size, size);
  }
}

export class HoloCrystalGeometry extends OctahedronGeometry {
  constructor(size: number) {
    super(size * 0.5);
    this.scale(0.7, 1.1, 0.7);
  }
}

extend({ HoloOutlineGeometry, HoloCrystalGeometry });

export function outlineGeometry(word: OutlineWord, size: number): ReactElement {
  return word === 'crystal'
    ? createElement('holoCrystalGeometry', { args: [size] })
    : createElement('holoOutlineGeometry', { args: [word, size] });
}
