/**
 * The skin of an apple and the grain of wood. They belong to what a thing is made of, so whatever shape a scene
 * gives it has them, and no two things have quite the same. None is a thing by itself.
 *
 * An apple has 1000 to 1200 specks, its pores, three and a half times as close at its foot as at its stem: as counted
 * on Golden Delicious (1985). Its streaks, and how large a speck is, are guesses.
 *
 * Wood has a ring for each year, 2.4 mm wide, as measured in the younger wood of pines: pale from spring, darker from
 * summer. They stand round the middle of the tree, which is the middle of a log. Anything else is sawn from beside it,
 * along its longest side. So the end of a board shows arcs, and its sides show lines. How dark they are is a guess.
 */
import { Vector4, type MeshPhysicalMaterial, type Vector3, type WebGLProgramParametersWithUniforms } from 'three';
import { FLESH } from './seeds';
import { WORN } from './worn';

const NOISE = /* glsl */ `
float skinNoise(vec3 p) {
  p += skinOwn;
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec3 a = fract(i * 0.3183099 + 0.1) * 17.0, b = fract((i + 1.0) * 0.3183099 + 0.1) * 17.0;
  vec4 x = vec4(a.x, b.x, a.x, b.x), y = vec4(a.y, a.y, b.y, b.y), xy = x * y, sum = x + y;
  vec4 four = mix(fract(xy * a.z * (sum + a.z)), fract(xy * b.z * (sum + b.z)), f.z);
  vec2 two = mix(four.xz, four.yw, f.x);
  return mix(two.x, two.y, f.y);
}`;

const APPLE = /* glsl */ `
float skinDice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + skinOwn) * 43758.5453); }
/** How much of a speck is there. In rows round it, each lower one narrower than the last. */
float skinSpeck(vec3 to, float down) {
  const float FIRST = 0.147, LESS = 0.0218; // About 1050 in all.
  float row = floor(-log(1.0 - LESS * down / FIRST) / LESS), dot1 = length(fwidth(to)), sum = 0.0;
  for (float i = row - 1.0; i <= row + 1.0; i++) {
    if (i < 0.0) continue;
    float high = FIRST * exp(-LESS * (i + 0.5)), at = (FIRST - FIRST * exp(-LESS * i)) / LESS + high * (0.2 + 0.6 * skinDice(vec2(i, 3.0)));
    float ring = sin(at), many = max(1.0, floor(PI2 * ring / high + 0.5)), turn = fract(atan(to.z, to.x) / PI2 + skinDice(vec2(i, 1.0))) * many, own = floor(turn);
    vec2 off = vec2((fract(turn) - 0.25 - 0.5 * skinDice(vec2(own, i))) * PI2 * ring / many, down - at - high * 0.5 * (skinDice(vec2(i, own + 9.0)) - 0.5));
    // One smaller than a dot of the screen is as much fainter.
    float big = 0.006 + 0.009 * pow(skinDice(vec2(own + 5.0, i)), 2.0), soft = max(big, dot1);
    sum = max(sum, (1.0 - smoothstep(0.5 * soft, 1.1 * soft, length(off))) * big * big / (soft * soft));
  }
  return sum;
}
vec3 skinColour(vec3 colour) {
  vec3 to = normalize(vSkinAt);
  float down = acos(clamp(to.y, -1.0, 1.0)), ring = max(length(to.xz), 1e-4);
  // From its stem to its foot, and fainter where they would run together.
  vec2 round = to.xz / ring;
  float streak = 0.6 * skinNoise(vec3(round * 9.0, down * 1.1)) + 0.4 * skinNoise(vec3(round * 26.0, down * 2.3));
  colour *= 1.0 + 0.38 * (streak - 0.5) * smoothstep(0.1, 0.5, ring);
  return mix(colour, colour * 0.45 + vec3(0.42, 0.33, 0.19), 0.8 * skinSpeck(to, down));
}`;

const WOOD = /* glsl */ `
vec3 skinColour(vec3 colour) {
#ifdef SKIN_LOG
  vec3 p = vSkinAt.xzy; vec2 middle = vec2(0.0);
#else
  // Along z the tree. Its middle is 2 to 6 cm beside the board.
  vec3 p = vSkinLong.x > 0.5 ? vSkinAt.yzx : vSkinLong.y > 0.5 ? vSkinAt.xzy : vSkinAt;
  vec2 middle = vec2(0.03 * sin(skinOwn), -vSkinLong.w - 0.02 - 0.04 * fract(skinOwn * 0.37));
#endif
  vec2 bends = vec2(skinNoise(vec3(p.xy * 9.0, p.z * 3.0)), skinNoise(vec3(p.xy * 9.0, p.z * 3.0 + 40.0))) - 0.5;
  float out1 = length(p.xy - middle + 0.012 * bends);
  float years = out1 / 0.0024 + 1.6 * skinNoise(vec3(out1 * 170.0, 0.0, 0.0)), year = fract(years);
  float near = 1.0 - smoothstep(0.3, 0.8, fwidth(years));
  float late = mix(0.35, smoothstep(0.3, 0.85, year) * (1.0 - smoothstep(0.92, 1.0, year)), near);
  float fine = skinNoise(vec3(p.xy * 1400.0, p.z * 30.0)), seen = 1.0 - smoothstep(0.4, 1.0, length(fwidth(p.xy)) * 1400.0);
  float tone = skinNoise(vec3(p.xy * 30.0, p.z * 4.0)) - 0.5;
  return colour * (1.0 - 0.42 * (late - 0.35) + 0.16 * tone + 0.14 * seen * (fine - 0.5)) * mix(vec3(1.0), vec3(1.0, 0.95, 0.86), late - 0.35);
}`;

/** What each has of its own. */
const ownOf = (id: string) => [...id].reduce((sum, one) => (sum * 31 + one.charCodeAt(0)) % 64, 7);
/** The middle of the tree for cracks, as WOOD has it, how far that is, and which way the grain goes: 0 x, 1 y, 2 z. */
export function heartOf(id: string, { x, y, z }: Vector3, log: boolean, across: number): Vector4 {
  if (log) return new Vector4(0, 0, across / 4, 1);
  const own = ownOf(id);
  const long = x >= y && x >= z ? 0 : y >= z ? 1 : 2;
  const middle = [0.03 * Math.sin(own), -0.5 * (long === 2 ? y : z) - 0.02 - 0.04 * ((own * 0.37) % 1)];
  return new Vector4(...middle, Math.hypot(...middle) + 0.25 * across, long);
}

type Look = Pick<MeshPhysicalMaterial, 'onBeforeCompile' | 'customProgramCacheKey'>;
function look(key: string, pattern: string, own: number, flesh: string): Look {
  return {
    customProgramCacheKey: () => key,
    onBeforeCompile(shader: WebGLProgramParametersWithUniforms) {
      shader.uniforms.skinOwn = { value: own };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${FLESH}\n${WORN}\nvarying vec3 vSkinAt; varying vec4 vSkinLong; varying float vSkinFlesh;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 wide = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
  vSkinAt = (position + broke) * wide; vSkinFlesh = flesh;
  // Which way is longest, and half of how wide it is across that.
  vSkinLong = wide.x >= wide.y && wide.x >= wide.z ? vec4(1, 0, 0, 0.5 * wide.z) : wide.y >= wide.z ? vec4(0, 1, 0, 0.5 * wide.z) : vec4(0, 0, 1, 0.5 * wide.y);
}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vSkinAt; varying vec4 vSkinLong; varying float vSkinFlesh;\nuniform float skinOwn;\n${NOISE}\n${pattern}`)
        // Before all else that changes its colour, so that rot and mould go over it.
        .replace('#include <color_fragment>', `${flesh}diffuseColor.rgb = skinColour(diffuseColor.rgb);\n#include <color_fragment>`);
    },
  };
}

/** One for each, kept, so that what rot has written on a surface is not written over when it is drawn again. */
const kept = new Map<string, Look>();
/** The skin of what is made of that and has that name, if it has one. */
export function skinOf(made: unknown, type: string, id: string): Look | undefined {
  if (made !== 'apple' && made !== 'wood') return undefined;
  const own = ownOf(id);
  const key = made === 'apple' ? 'apple skin' : type === 'cylinder' ? 'log' : 'board';
  const skin = kept.get(key + own) ?? look(key, made === 'apple' ? APPLE : `${key === 'log' ? '#define SKIN_LOG\n' : ''}${WOOD}`, own, made === 'apple' ? 'if (vSkinFlesh < 0.5) ' : '');
  kept.set(key + own, skin);
  return skin;
}
