/**
 * An orange's peel, dimpled by its oil glands, and what is under it where it was cut: white pith, and about ten
 * segments with white walls round a white middle. They belong to what it is made of, so whatever shape a scene
 * gives it has them. The segments stand round its own up, so a cut across it shows a wheel. How wide each part is
 * is a guess. None is a thing by itself.
 */
import type { MeshPhysicalMaterial, WebGLProgramParametersWithUniforms } from 'three';
import { FLESH } from './seeds';

const SEGMENTS = 10;
const PARTS = /* glsl */ `
varying vec3 vPeelAt; varying float vPeelFlesh; varying float vPeelBig;
float peelDice(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float peelNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(peelDice(i), peelDice(i + vec3(1, 0, 0)), f.x), mix(peelDice(i + vec3(0, 1, 0)), peelDice(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(peelDice(i + vec3(0, 0, 1)), peelDice(i + vec3(1, 0, 1)), f.x), mix(peelDice(i + vec3(0, 1, 1)), peelDice(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/**
 * How far down in a dimple, 0 to 1, and which way that grows. From far off, where they are smaller than a dot on the
 * screen, there are none.
 */
vec4 peelPit() {
  vec3 p = normalize(vPeelAt) * 30.0;
  float near = 1.0 - smoothstep(0.35, 0.9, length(fwidth(p))), here = peelNoise(p);
  vec3 more = vec3(peelNoise(p + vec3(0.1, 0, 0)), peelNoise(p + vec3(0, 0.1, 0)), peelNoise(p + vec3(0, 0, 0.1)));
  vec4 pit = smoothstep(0.45, 0.95, vec4(more, here));
  return near * vec4((pit.xyz - pit.w) * 300.0, pit.w);
}
/** The colour of what was inside there, \`skin\` being that of its outside. */
vec3 peelInside(vec3 skin) {
  vec3 p = vPeelAt / (vPeelFlesh - 1.0);
  float out1 = length(p), ring = length(p.xz), turn = fract(atan(p.z, p.x) / PI2 * ${SEGMENTS}.0), soft = 0.008 + fwidth(ring);
  float wall = min(min(turn, 1.0 - turn) * PI2 * ring / ${SEGMENTS}.0 - 0.01, ring - 0.075);
  vec3 pulp = vec3(0.86, 0.24, 0.01) * (0.72 + 0.4 * peelNoise(vec3(ring * 14.0, p.y * 14.0, turn * 9.0)));
  vec3 colour = mix(vec3(0.86, 0.72, 0.42), pulp, smoothstep(0.0, soft, wall) * (1.0 - smoothstep(0.88, 0.88 + soft, out1)));
  return mix(colour, skin, smoothstep(0.96, 0.96 + soft, out1));
}
`;

function onBeforeCompile(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${FLESH}\nvarying vec3 vPeelAt; varying float vPeelFlesh; varying float vPeelBig;`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPeelAt = position; vPeelFlesh = flesh; vPeelBig = length(mat3(modelMatrix) * position);');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PARTS}`)
    // Before all else that changes its colour, so that rot and mould go over it.
    .replace('#include <color_fragment>', `
vec4 pit = vPeelFlesh > 0.5 ? vec4(0.0) : peelPit();
diffuseColor.rgb = vPeelFlesh > 0.5 ? peelInside(diffuseColor.rgb) : diffuseColor.rgb * (1.0 - 0.12 * pit.w);
#include <color_fragment>`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // By the way it grows and not by its height, which would show the dots of the screen.
  vec3 ways = -0.007 * vPeelBig * pit.xyz, ax = dFdx(normalize(vPeelAt)), ay = dFdy(normalize(vPeelAt));
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  normal = normalize(abs(det) * normal + sign(det) * (dot(ways, ax) * r1 + dot(ways, ay) * r2));
}`);
}

/** What a surface that is peel has that another has not. */
export const PEEL: Pick<MeshPhysicalMaterial, 'onBeforeCompile' | 'customProgramCacheKey'> = { onBeforeCompile, customProgramCacheKey: () => 'peel' };
