// Shared geometry resolution — Slice 1 of the RenderModule architecture.
//
// Single home for `mesh:` name -> primitive resolution (previously an inline map
// in WebGPUCompiler with a hard cube fallback). Growing the shape vocabulary is a
// data edit HERE, not compiler surgery — and because resolution is separated from
// target emission, non-render consumers (physics colliders, vfx emitters, simsci
// domains) can resolve the SAME primitive vocabulary and translate it their own way.
//
// `kind` is the target-agnostic canonical primitive; `webgpuVertexFn` is the exact
// generator-call string the sovereign WebGPU compiler emits (kept byte-identical to
// the legacy `geometryVertexDataFn` so the render-module extraction is provably
// behavior-preserving under the webgpu-golden snapshot).

export type GeometryPrimitiveKind = 'box' | 'sphere' | 'plane' | 'cylinder' | 'cone' | 'torus';

export interface GeometryResolution {
  /** Target-agnostic canonical primitive (consumed by render AND future physics/vfx/sim). */
  readonly kind: GeometryPrimitiveKind;
  /** Exact WebGPU vertex-generator call emitted into the surface (interleaved pos+normal). */
  readonly webgpuVertexFn: string;
}

// Canonical primitives + their exact WebGPU generator calls. The parameter values
// here reproduce the historical `geometryVertexDataFn` output byte-for-byte.
const PRIMITIVE: Record<GeometryPrimitiveKind, GeometryResolution> = {
  box: { kind: 'box', webgpuVertexFn: 'generateCubeVertices(1.0)' },
  sphere: { kind: 'sphere', webgpuVertexFn: 'generateSphereVertices(0.5, 16, 16)' },
  plane: { kind: 'plane', webgpuVertexFn: 'generatePlaneVertices(1.0, 1.0)' },
  cylinder: { kind: 'cylinder', webgpuVertexFn: 'generateCylinderVertices(0.5, 1.0, 16)' },
  cone: { kind: 'cone', webgpuVertexFn: 'generateConeVertices(0.5, 1.0, 16)' },
  torus: { kind: 'torus', webgpuVertexFn: 'generateTorusVertices(0.5, 0.15, 16, 32)' },
};

/** Stands in a generator call for the radius the thing says, or else half a unit. */
export const HALF = '$radius';

// Shapes that only a renderer tells from their canonical primitive. `kind` stays what it was, so a
// physics or simulation consumer is given the same body for them as before.
const DRAWN: Record<string, GeometryResolution> = {
  tetrahedron: { kind: 'box', webgpuVertexFn: `generateSolidVertices(4, ${HALF})` },
  octahedron: { kind: 'box', webgpuVertexFn: `generateSolidVertices(8, ${HALF})` },
  dodecahedron: { kind: 'box', webgpuVertexFn: `generateSolidVertices(12, ${HALF})` },
  icosahedron: { kind: 'box', webgpuVertexFn: `generateSolidVertices(20, ${HALF})` },
  circle: { kind: 'box', webgpuVertexFn: `generateFlatRingVertices(0, ${HALF}, 32)` },
  disc: { kind: 'box', webgpuVertexFn: `generateFlatRingVertices(0, ${HALF}, 32)` },
  ring: { kind: 'torus', webgpuVertexFn: 'generateFlatRingVertices(0.3, 0.5, 32)' },
};

/** Whether a page needs FLAT_FACED_HELPERS to make this shape. */
export const needsFlatFaces = (mesh: unknown): boolean =>
  /^generate(?:Solid|FlatRing)/.test(resolveGeometry(String(mesh)).webgpuVertexFn);

/**
 * What a WebGPU page needs to make them. A solid is worked out from its corners: any three with all
 * others on one side of them lie in a face, and a face is drawn as a fan about its first corner.
 */
export const FLAT_FACED_HELPERS: readonly string[] = [
  'function generateSolidVertices(faces, radius) {',
  '  const g = (1 + Math.sqrt(5)) / 2, h = 1 / g, pm = [1, -1], c = [], out = [];',
  '  const turns = (a, b) => { for (const s of pm) for (const t of pm) c.push([0, s*a, t*b], [s*a, t*b, 0], [t*b, 0, s*a]); };',
  '  if (faces === 8) for (const s of pm) c.push([s, 0, 0], [0, s, 0], [0, 0, s]);',
  '  else if (faces === 20) turns(1, g);',
  '  else for (const x of pm) for (const y of pm) for (const z of pm) if (faces === 12 || x*y*z > 0) c.push([x, y, z]);',
  '  if (faces === 12) turns(h, g);',
  '  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], sub = (a, b) => a.map((n, i) => n - b[i]);',
  '  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];',
  '  const unit = (a) => a.map((n) => n / Math.hypot(...a)), size = radius / Math.hypot(...c[0]);',
  '  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) for (let k = j + 1; k < c.length; k++) {',
  '    let n = unit(cross(sub(c[j], c[i]), sub(c[k], c[i]))); if (dot(n, c[i]) < 0) n = n.map((x) => -x);',
  '    const far = dot(n, c[i]), face = c.filter((p) => Math.abs(dot(n, p) - far) < 1e-6);',
  '    if (far < 1e-6 || c.some((p) => dot(n, p) > far + 1e-6) || face[0] !== c[i] || face[1] !== c[j] || face[2] !== c[k]) continue;',
  '    const mid = n.map((x) => x * far), u = unit(sub(face[0], mid)), v = cross(n, u);',
  '    const at = (p) => { const d = sub(p, mid), a = Math.atan2(dot(d, v), dot(d, u)); return a < -1e-6 ? a + 2*Math.PI : a; };',
  '    face.sort((p, q) => at(p) - at(q));',
  '    for (let f = 1; f + 1 < face.length; f++) for (const p of [face[0], face[f], face[f + 1]]) out.push(...p.map((x) => x * size), ...n);',
  '  }',
  '  return new Float32Array(out);',
  '}',
  'function generateFlatRingVertices(inner, outer, segments) {',
  '  const out = [], P = (r, i) => [r*Math.cos(2*Math.PI*i/segments), r*Math.sin(2*Math.PI*i/segments), 0, 0, 0, 1];',
  '  for (let i = 0; i < segments; i++) {',
  '    const a = P(inner, i), b = P(outer, i), c = P(outer, i + 1), d = P(inner, i + 1);',
  '    out.push(...a, ...b, ...c); if (inner > 0) out.push(...a, ...c, ...d);',
  '  }',
  '  return new Float32Array(out);',
  '}',
];

// mesh-name aliases -> canonical primitive. This is the growable vocabulary; adding a
// domain mesh name is one line here. Names are matched case-insensitively.
const ALIAS: Record<string, GeometryPrimitiveKind> = {
  // box family (panels, rounded boxes read as boxes)
  cube: 'box',
  box: 'box',
  rounded_panel: 'box',
  rounded_box: 'box',
  panel: 'box',
  card: 'box',
  // sphere family
  sphere: 'sphere',
  orb: 'sphere',
  ball: 'sphere',
  bubble: 'sphere',
  procedural_upper_body: 'sphere',
  avatar: 'sphere',
  // plane / surface family
  plane: 'plane',
  quad: 'plane',
  surface: 'plane',
  full_screen_fluid_plane: 'plane',
  fluid_plane: 'plane',
  water: 'plane',
  // cylinder family
  cylinder: 'cylinder',
  tube: 'cylinder',
  pillar: 'cylinder',
  capsule: 'cylinder',
  // cone family
  cone: 'cone',
  pyramid: 'cone',
  spike: 'cone',
  crystal: 'cone',
  diamond: 'cone',
  gem: 'cone',
  // torus family
  torus: 'torus',
  donut: 'torus',
};

/** Every name this registry knows. Any other is given a box. */
export const REGISTERED_SHAPES: readonly string[] = [...Object.keys(DRAWN), ...Object.keys(ALIAS)];

/**
 * Resolve a HoloScript `mesh:` name (or template mesh) to a canonical primitive.
 * Unknown names fall back to `box` — the safe universal placeholder.
 */
export function resolveGeometry(meshType: string | undefined | null): GeometryResolution {
  const key = String(meshType ?? '')
    .trim()
    .toLowerCase();
  if (Object.prototype.hasOwnProperty.call(DRAWN, key)) return DRAWN[key];
  const kind = ALIAS[key] ?? 'box';
  return PRIMITIVE[kind];
}

/** All mesh names the registry currently understands (for diagnostics/tests). */
export function knownMeshNames(): string[] {
  return [...Object.keys(ALIAS), ...Object.keys(DRAWN)];
}
