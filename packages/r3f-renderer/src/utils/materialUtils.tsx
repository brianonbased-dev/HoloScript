/**
 * Shared material and geometry utilities for MeshNode, AnimatedMeshNode,
 * and StaticChildMesh — single source of truth for material property
 * resolution and geometry factory.
 */

import type { R3FNode } from '@holoscript/core';
import { CRUMB, CRUST } from './crumb';
import { PEEL } from './peel';
import { SEEDS } from './seeds';
import { skinOf } from './skins';
import { MATERIAL_PRESETS } from '@holoscript/core/compiler/scene-render-helpers';
import { ProceduralGeometryComponent } from '../components/ProceduralMesh';
import { traitMapOf } from './traitMap';
import { gearGeometry, outlineGeometry } from './outlineGeometry';
import { cutShape } from './cutShape';
import { hollowBox, hollowWalls } from './hollowBox';

// =============================================================================
// Geometry Factory
// =============================================================================

/** Segment counts for LOD levels: [high, medium, low] */
const LOD_SEGMENTS = { high: 32, medium: 16, low: 8 } as const;
export type LODDetail = keyof typeof LOD_SEGMENTS;

/**
 * Plane subdivisions for @displacement (and props-only hologram pipeline).
 * `auto_segments` / trait without numeric `segments` picks tier from LOD detail.
 */
export function resolveDisplacementPlaneSegments(
  node: R3FNode | undefined,
  props: Record<string, any>,
  detail: LODDetail
): [number, number] | null {
  const traits = traitMapOf(node);
  const cfg = traits.has('displacement')
    ? ((traits.get('displacement') || {}) as Record<string, unknown>)
    : {};

  let seg: number | undefined =
    typeof cfg.segments === 'number' ? (cfg.segments as number) : undefined;
  if (seg == null && typeof props.segments === 'number') seg = props.segments;
  if (seg == null && typeof props.displacementSegments === 'number')
    seg = props.displacementSegments;

  const auto =
    cfg.auto_segments === true || props.auto_segments === true || props.autoSegments === true;

  const hasTrait = traits.has('displacement');

  if (seg == null && !hasTrait && !auto) {
    return null;
  }

  if (seg == null) {
    seg = detail === 'high' ? 64 : detail === 'medium' ? 32 : 16;
  }

  const n = Math.max(1, Math.floor(seg));
  return [n, n];
}

export function getGeometry(
  hsType: string,
  size: number,
  props: Record<string, any> = {},
  detail: LODDetail = 'high',
  node?: R3FNode
) {
  const s = size || 1;
  const seg = LOD_SEGMENTS[detail];
  const torusTube = detail === 'high' ? 16 : detail === 'medium' ? 8 : 4;
  // Explicit primitive parameters (optional). When a prop is absent the value
  // falls back to the size-derived default, so existing size-only callers render
  // byte-identically — this only ADDS the ability to specify real dimensions
  // (e.g. a tapered stem, a sized disc) for compiled-from-`.holo` scaffolds.
  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
  const radius = num(props.radius, s * 0.5);
  const height = num(props.height, s);
  const radiusTop = num(props.radiusTop, num(props.radius, s * 0.5));
  const radiusBottom = num(props.radiusBottom, num(props.radius, s * 0.5));
  const radialSegments = num(props.radialSegments, seg);
  const planeW = num(props.width, s);
  const planeH = num(props.height, s);
  if (props.cut) return cutShape(hsType, props);
  switch (hsType) {
    case 'sphere':
    case 'orb':
      return <sphereGeometry args={[radius, seg, seg]} />;
    case 'cube':
    case 'box': {
      const walls = hollowWalls(props);
      return walls ? hollowBox(s, walls) : <boxGeometry args={[s, s, s]} />;
    }
    case 'cylinder':
    case 'tube':
      return <cylinderGeometry args={[radiusTop, radiusBottom, height, radialSegments]} />;
    case 'pyramid':
      // A 4-sided pyramid is a distinct shape — never smoothed.
      return <coneGeometry args={[s * 0.5, s, 4]} />;
    case 'cone':
      // Default 4 segments preserves prior behaviour; pass radialSegments for a smooth cone.
      return <coneGeometry args={[radius, height, num(props.radialSegments, 4)]} />;
    case 'circle':
    case 'disc':
      // Flat disc (leaf blade). radius + radialSegments, both optional.
      return <circleGeometry args={[radius, radialSegments]} />;
    case 'lilypad': {
      // A lotus PAD: a disc with the characteristic radial SINUS notch (a wedge gap
      // from the rim to the centre) — the single most recognisable pad feature. The
      // gap is centred on local +x; the node's own rotation orients it per pad.
      const notch = num(props.notchAngle, 0.55);
      const segs = typeof props.radialSegments === 'number' ? props.radialSegments : 56;
      return <circleGeometry args={[radius, segs, notch / 2, Math.PI * 2 - notch]} />;
    }
    case 'plane': {
      const dsp = resolveDisplacementPlaneSegments(node, props, detail);
      if (dsp) return <planeGeometry args={[planeW, planeH, dsp[0], dsp[1]]} />;
      return <planeGeometry args={[planeW, planeH]} />;
    }
    // Solids with flat faces, their corners on a ball.
    case 'tetrahedron':
      return <tetrahedronGeometry args={[radius, 0]} />;
    case 'octahedron':
      return <octahedronGeometry args={[radius, 0]} />;
    case 'dodecahedron':
      return <dodecahedronGeometry args={[radius, 0]} />;
    case 'icosahedron':
      return <icosahedronGeometry args={[radius, 0]} />;
    case 'torus':
      return <torusGeometry args={[s * 0.5, s * 0.15, torusTube, seg]} />;
    case 'ring':
      return <ringGeometry args={[s * 0.3, s * 0.5, seg]} />;
    case 'star':
    case 'heart':
    case 'lightning':
      return outlineGeometry(hsType, s);
    case 'gear':
      return gearGeometry(s, props);
    case 'crystal':
    case 'gem':
    case 'diamond':
      return outlineGeometry('crystal', s);
    case 'capsule':
      return <capsuleGeometry args={[s * 0.3, s * 0.5, detail === 'low' ? 2 : 4, seg / 2]} />;
    // ── Advanced procedural geometry ─────────────────────────
    case 'hull':
    case 'metaball':
    case 'blob':
      if (props.blobs && Array.isArray(props.blobs)) {
        const resolution =
          detail === 'high' ? props.resolution || 24 : detail === 'medium' ? 12 : 8;
        return (
          <ProceduralGeometryComponent
            type="hull"
            blobs={props.blobs}
            resolution={resolution}
            threshold={props.threshold || 1.0}
          />
        );
      }
      return <sphereGeometry args={[s * 0.5, seg, seg]} />;
    case 'spline':
      if (props.points && Array.isArray(props.points)) {
        return (
          <ProceduralGeometryComponent
            type="spline"
            points={props.points}
            radii={props.radii || [0.1]}
          />
        );
      }
      return <cylinderGeometry args={[s * 0.1, s * 0.1, s, seg / 2]} />;
    case 'membrane':
      if (props.anchors && Array.isArray(props.anchors)) {
        const subdivisions =
          detail === 'high' ? props.subdivisions || 8 : detail === 'medium' ? 4 : 2;
        return (
          <ProceduralGeometryComponent
            type="membrane"
            anchors={props.anchors}
            subdivisions={subdivisions}
            bulge={props.bulge || 0.15}
          />
        );
      }
      return <planeGeometry args={[s, s]} />;
    default:
      if (hsType && hsType !== 'box' && hsType !== 'cube') {
        console.warn(`[HoloScript] Unknown geometry type "${hsType}" — falling back to box.`);
      }
      return <boxGeometry args={[s, s, s]} />;
  }
}

// =============================================================================
// Material Property Resolution
// =============================================================================

/** The scene gives a picture for its colour, in any of the ways that useHoloTextures.ts reads. */
const pictured = ({ map, albedo_map, textureMaps, textures }: Record<string, any>) =>
  [map, albedo_map, textureMaps?.map, textureMaps?.albedo_map, textureMaps?.baseColor].some(Boolean) ||
  (Array.isArray(textures) && textures.some((one) => one?.path && ['map', 'albedo_map', 'baseColor'].includes(one.type)));

export function getMaterialProps(
  node: R3FNode,
  options?: { detail?: LODDetail }
): Record<string, any> {
  const props = node.props;
  const detail = options?.detail ?? 'high';
  const materialName = props.material || props.materialPreset;
  const preset = materialName
    ? (MATERIAL_PRESETS as Record<string, Record<string, any>>)[materialName]
    : undefined;

  const matProps: Record<string, any> = {
    ...(preset || {}),
  };

  // Override with explicit props — basic PBR
  if (props.color) matProps.color = props.color;
  if (props.emissive) matProps.emissive = props.emissive;
  if (props.emissiveIntensity !== undefined) matProps.emissiveIntensity = props.emissiveIntensity;
  if (props.opacity !== undefined) matProps.opacity = props.opacity;
  if (props.transparent !== undefined) matProps.transparent = props.transparent;
  if (props.metalness !== undefined) matProps.metalness = props.metalness;
  if (props.roughness !== undefined) matProps.roughness = props.roughness;
  if (props.wireframe !== undefined) matProps.wireframe = props.wireframe;

  // Override with explicit props — advanced PBR (meshPhysicalMaterial)
  if (props.transmission !== undefined) matProps.transmission = props.transmission;
  if (props.thickness !== undefined) matProps.thickness = props.thickness;
  if (props.ior !== undefined) matProps.ior = props.ior;
  if (props.clearcoat !== undefined) matProps.clearcoat = props.clearcoat;
  if (props.clearcoatRoughness !== undefined)
    matProps.clearcoatRoughness = props.clearcoatRoughness;
  if (props.sheen !== undefined) matProps.sheen = props.sheen;
  if (props.sheenRoughness !== undefined) matProps.sheenRoughness = props.sheenRoughness;
  if (props.sheenColor) matProps.sheenColor = props.sheenColor;
  if (props.iridescence !== undefined) matProps.iridescence = props.iridescence;
  if (props.iridescenceIOR !== undefined) matProps.iridescenceIOR = props.iridescenceIOR;
  if (props.iridescenceThicknessRange !== undefined)
    matProps.iridescenceThicknessRange = props.iridescenceThicknessRange;
  if (props.anisotropy !== undefined) matProps.anisotropy = props.anisotropy;
  if (props.anisotropyRotation !== undefined)
    matProps.anisotropyRotation = props.anisotropyRotation;
  if (props.attenuationColor) matProps.attenuationColor = props.attenuationColor;
  if (props.attenuationDistance !== undefined)
    matProps.attenuationDistance = props.attenuationDistance;
  if (props.specularIntensity !== undefined) matProps.specularIntensity = props.specularIntensity;
  if (props.specularColor) matProps.specularColor = props.specularColor;
  if (props.envMapIntensity !== undefined) matProps.envMapIntensity = props.envMapIntensity;
  if (props.reflectivity !== undefined) matProps.reflectivity = props.reflectivity;
  if (props.flatShading !== undefined) matProps.flatShading = props.flatShading;
  if (props.side !== undefined) matProps.side = props.side;
  if (props.dispersion !== undefined) matProps.dispersion = props.dispersion;

  // Copy any materialProps from compilation
  if (props.materialProps) {
    Object.assign(matProps, props.materialProps);
  }

  // @displacement trait — mesh displacement scale/bias (depth map wired by hologram pipeline)
  const traits = traitMapOf(node);
  if (traits.has('displacement')) {
    const cfg = (traits.get('displacement') || {}) as Record<string, unknown>;
    const scale =
      (typeof cfg.scale === 'number' ? cfg.scale : undefined) ??
      (typeof props.displacementScale === 'number'
        ? (props.displacementScale as number)
        : undefined);
    if (scale !== undefined) matProps.displacementScale = scale;
    const bias =
      (typeof cfg.bias === 'number' ? cfg.bias : undefined) ??
      (typeof props.displacementBias === 'number' ? (props.displacementBias as number) : undefined);
    if (bias !== undefined) matProps.displacementBias = bias;
  }

  // Plane subdivision hints for displacement-mapped meshes (trait or props)
  const dsp = resolveDisplacementPlaneSegments(node, props, detail);
  if (dsp) {
    const prev = matProps.userData;
    matProps.userData = {
      ...(typeof prev === 'object' && prev !== null ? prev : {}),
      holoscriptDisplacementPlaneSegments: { width: dsp[0], height: dsp[1] },
    };
  }

  // Auto-enable transparency for transmission materials
  if (matProps.transmission > 0 && matProps.transparent === undefined) {
    matProps.transparent = true;
  }

  // Its own, and not the preset's: what is written on it later would be on all of them.
  const { seeds, peel, crumb, ...userData } = matProps.userData ?? {};
  if (seeds || peel || crumb) Object.assign(matProps, seeds ? SEEDS : peel ? PEEL : CRUMB, { userData });
  else if (!pictured(matProps)) Object.assign(matProps, skinOf(props.madeOf?.name, props.hsType, node.id ?? ''));
  // The preset has a colour, which would go before what the scene says.
  if (crumb) matProps.color = props.color ?? CRUST;

  // Default color if none set
  if (!matProps.color) matProps.color = '#8888cc';

  return matProps;
}

// =============================================================================
// Helpers
// =============================================================================

/** A smooth shape gets scales when it is made of `dragon_scale`. Any other keeps the color it was given. */
export function isScaledBody(hsType: string, matProps: Record<string, any> = {}): boolean {
  return matProps.userData?.scales === true && ['hull', 'metaball', 'blob'].includes(hsType);
}

/** Check if a mesh represents fire effects */
export function isFireMesh(node: R3FNode): boolean {
  const name = (node.id || '').toLowerCase();
  return name.includes('fire') || name.includes('flame') || name.includes('breath');
}
