/**
 * proceduralGeometryData — pure adapter from ProceduralMesh props to the
 * shared core generators. Kept free of React and three so it can be tested
 * on its own and so the argument shapes are checked against the generators'
 * real signatures (radii is an array, the membrane takes its bulge).
 */

import {
  generateSplineGeometry,
  generateHullGeometry,
  generateMembraneGeometry,
  type GeometryData,
  type BlobDef,
} from '@holoscript/core/compiler/scene-render-helpers';

export type ProceduralGeometryType = 'hull' | 'spline' | 'membrane';

export interface ProceduralGeometryInput {
  blobs?: BlobDef[];
  resolution?: number;
  threshold?: number;
  points?: number[][];
  radii?: number[];
  anchors?: number[][];
  subdivisions?: number;
  bulge?: number;
}

const DEFAULT_SPLINE_RADII = [0.1];

/** Geometry data for a procedural type, or null for a type it does not know. */
export function proceduralGeometryData(
  type: string,
  props: ProceduralGeometryInput
): GeometryData | null {
  switch (type) {
    case 'hull':
      return generateHullGeometry(props.blobs || [], props.resolution || 24, props.threshold || 1.0);
    case 'spline':
      return generateSplineGeometry(
        props.points || [],
        props.radii && props.radii.length > 0 ? props.radii : DEFAULT_SPLINE_RADII,
        32,
        12
      );
    case 'membrane':
      return generateMembraneGeometry(
        props.anchors || [],
        props.subdivisions || 8,
        props.bulge ?? 0.15
      );
    default:
      return null;
  }
}
