/**
 * The seeds on a strawberry's skin, each in its own small pit. They belong to what it is made of, so whatever
 * shape a scene gives it has them, and they go where its skin goes. About 150, in rows round it, each 1 mm by 0.75
 * on a fruit 33 mm long, and level with its skin: as measured for the variety Limvalnera (US plant patent 31,774). How wide
 * and deep the pits are is a guess. None is a thing by itself, so many cost a phone what a few do.
 */
import type { MeshPhysicalMaterial, WebGLProgramParametersWithUniforms } from 'three';

const ROWS = 11;
/** 1 where it was cut, and there are no seeds. Rot reads it as well. */
export const FLESH = '#ifndef FLESH\n#define FLESH\nattribute float flesh;\n#endif';
const PLACES = /* glsl */ `
varying vec3 vSeedAt; varying float vSeedBig;
float seedDice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
/** The nearest seed: how far into it, and how far into its pit. Both from 0 to 1. */
vec2 seedHere() {
  vec3 to = normalize(vSeedAt);
  float down = acos(clamp(to.y, -1.0, 1.0)), high = PI / ${ROWS}.0, row = min(floor(down / high), ${ROWS - 1}.0);
  float ring = sin((row + 0.5) * high), many = floor(PI2 * ring / high + 0.5);
  float round = fract(atan(to.z, to.x) / PI2 + row * 0.382) * many;
  vec2 own = vec2(seedDice(vec2(floor(round), row)), seedDice(vec2(row, floor(round) + 7.0))) - 0.5;
  // Along the row and down it, as parts of its radius. A seed is longer than wide, and points down.
  vec2 off = vec2((fract(round) - 0.5 - 0.3 * own.x) * PI2 * ring / many, down - (row + 0.5 + 0.2 * own.y) * high);
  return vec2(1.0 - smoothstep(0.75, 1.1, length(off / vec2(0.024, 0.032))), 1.0 - smoothstep(0.0, 1.0, length(off / vec2(0.08, 0.09))));
}
`;

function onBeforeCompile(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${FLESH}\nvarying vec3 vSeedAt; varying float vSeedBig;`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeedAt = position; vSeedBig = length(mat3(modelMatrix) * position) * (1.0 - flesh);');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PLACES}`)
    // Before all else that changes its colour, so that rot and mould go over them.
    .replace('#include <color_fragment>', `
vec2 seed = vSeedBig > 0.0 ? seedHere() : vec2(0.0);
diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.35 * seed.y), vec3(0.62, 0.36, 0.07), seed.x);
#include <color_fragment>`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float high = vSeedBig * -0.16 * seed.y * (1.0 - seed.y);
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  normal = normalize(abs(det) * normal + sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));
}`);
}

/** What a surface with seeds has that another has not. */
export const SEEDS: Pick<MeshPhysicalMaterial, 'onBeforeCompile' | 'customProgramCacheKey'> = { onBeforeCompile, customProgramCacheKey: () => 'seeds' };
