/** Star, heart, gear, lightning and crystal, about one unit across and centred like the other shapes. */
import { createElement, type ReactElement } from 'react';
import { extend } from '@react-three/fiber';
import { ExtrudeGeometry, OctahedronGeometry, Shape } from 'three';
import type { ToothList } from '@holoscript/core/compiler/scene-render-helpers';

type Point = readonly [x: number, y: number];

/** Points on a ring that goes in and out: a star's tips, or a gear's teeth. */
function ring(count: number, radiusOf: (i: number) => number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = Math.PI / 2 + (i / count) * Math.PI * 2;
    return [Math.cos(angle) * radiusOf(i), Math.sin(angle) * radiusOf(i)] as const;
  });
}

/** A wheel with unequal teeth: each as long as its list says, in the order a latch meets them, with a gap between. */
function unequal({ way, arcs }: ToothList): Point[] {
  const at = (part: number, far: number): Point => [Math.sin(part * way * Math.PI * 2) * far, Math.cos(part * way * Math.PI * 2) * far];
  return arcs.flatMap(([from, to]) => {
    const steps = Math.ceil((to - from) * 60);
    return [at(from, 0.42), ...Array.from({ length: steps + 1 }, (_, i) => at(from + ((to - from) * i) / steps, 0.5)), at(to, 0.42)];
  });
}
/** A wheel with equal teeth, as deep as real ones. */
const equal = (teeth: number) => ring(teeth * 4, (i) => (i % 4 < 2 ? 0.5 : 0.5 - 2.25 / (teeth + 2)));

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
  /** A gear can say its teeth, and how thick it is (`height`). */
  constructor(word: keyof typeof OUTLINES, size: number, teeth: number | ToothList = 0, height = 0) {
    const shape = new Shape();
    (!teeth ? OUTLINES[word] : typeof teeth === 'number' ? equal(teeth) : unequal(teeth)).forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    shape.closePath();
    super(shape, teeth ? { depth: 1, bevelEnabled: false } : { depth: 0.2, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2 });
    this.center();
    this.scale(size, size, height ? height / (teeth ? 1 : 0.26) : size / (teeth ? 5 : 1));
  }
}

export class HoloCrystalGeometry extends OctahedronGeometry {
  constructor(size: number) {
    super(size * 0.5);
    this.scale(0.7, 1.1, 0.7);
  }
}

extend({ HoloOutlineGeometry, HoloCrystalGeometry });

/** How a gear's own words are drawn. Without any it is the plain gear it always was. */
export function gearGeometry(size: number, { teeth, toothList, height }: Record<string, unknown>): ReactElement {
  const said = toothList ?? (Number.isInteger(teeth) && (teeth as number) > 4 && (teeth as number) <= 1000 ? teeth : 0);
  return createElement('holoOutlineGeometry', { args: said || height ? ['gear', size, said, height] : ['gear', size] });
}

export function outlineGeometry(word: OutlineWord, size: number): ReactElement {
  return word === 'crystal'
    ? createElement('holoCrystalGeometry', { args: [size] })
    : createElement('holoOutlineGeometry', { args: [word, size] });
}
