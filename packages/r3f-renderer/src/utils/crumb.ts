/**
 * Bread: a crust that is browner here and paler there, and crumb with holes in it where it was cut. They belong to
 * what it is made of, so whatever shape a scene gives it has them. The holes are 2 to 7 mm wide, which is a guess.
 */
import type { MeshPhysicalMaterial, WebGLProgramParametersWithUniforms } from 'three';
import { FLESH } from './seeds';

/** Of its crust, when a scene does not say. */
export const CRUST = '#b9722f';
const PARTS = /* glsl */ `
varying vec3 vCrumbAt; varying float vCrumbFlesh;
float crumbDice(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float crumbNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(crumbDice(i), crumbDice(i + vec3(1, 0, 0)), f.x), mix(crumbDice(i + vec3(0, 1, 0)), crumbDice(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(crumbDice(i + vec3(0, 0, 1)), crumbDice(i + vec3(1, 0, 1)), f.x), mix(crumbDice(i + vec3(0, 1, 1)), crumbDice(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Turned, and added to one that is not, so that the squares of the noise do not show.
const mat3 crumbTurn = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
/** How deep in a hole, 0 to 1. None from so far off that they are smaller than a dot on the screen. */
float crumbHole(vec3 at) {
  float near = 1.0 - smoothstep(0.35, 1.0, length(fwidth(vCrumbAt)) * 400.0);
  return near * max(smoothstep(0.52, 0.72, 0.5 * crumbNoise(at * 240.0) + 0.5 * crumbNoise(crumbTurn * at * 210.0)), 0.6 * smoothstep(0.5, 0.8, 0.5 * crumbNoise(at * 560.0) + 0.5 * crumbNoise(crumbTurn * at * 490.0)));
}
`;

function onBeforeCompile(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${FLESH}\nvarying vec3 vCrumbAt; varying float vCrumbFlesh;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vCrumbAt = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vCrumbFlesh = flesh;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PARTS}`)
    // Before all else that changes its colour, so that mould goes over it.
    .replace('#include <color_fragment>', `
float hole = vCrumbFlesh > 0.5 ? crumbHole(vCrumbAt) : 0.0;
diffuseColor.rgb = vCrumbFlesh > 0.5
  ? vec3(0.82, 0.66, 0.42) * (1.0 - 0.45 * hole) * (0.94 + 0.12 * crumbNoise(vCrumbAt * 90.0))
  : diffuseColor.rgb * mix(0.45, 1.25, 0.5 * crumbNoise(vCrumbAt * 40.0) + 0.3 * crumbNoise(crumbTurn * vCrumbAt * 95.0) + 0.2 * crumbNoise(vCrumbAt * 400.0));
#include <color_fragment>`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (vCrumbFlesh > 0.5) {
  // By the way it grows and not by its height, which would show the dots of the screen.
  vec3 more = vec3(crumbHole(vCrumbAt + vec3(0.0004, 0, 0)), crumbHole(vCrumbAt + vec3(0, 0.0004, 0)), crumbHole(vCrumbAt + vec3(0, 0, 0.0004)));
  vec3 ways = -0.0012 * (more - hole) / 0.0004, ax = dFdx(vCrumbAt), ay = dFdy(vCrumbAt);
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  normal = normalize(abs(det) * normal + sign(det) * (dot(ways, ax) * r1 + dot(ways, ay) * r2));
}`);
}

/** What a surface that is bread has that another has not. */
export const CRUMB: Pick<MeshPhysicalMaterial, 'onBeforeCompile' | 'customProgramCacheKey'> = { onBeforeCompile, customProgramCacheKey: () => 'crumb' };
