/** A scene written for each engine, and played by the stand-ins of engineStandIns.ts. */
import { expect } from 'vitest';
import { parseHolo } from '../../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../../parser/HoloCompositionTypes';
import { GodotCompiler } from '../../GodotCompiler';
import { quaternionOf } from '../../SceneClips';
import { UnityCompiler } from '../../UnityCompiler';
import { placeOf, playGodot, playUnity, turnOf } from './engineStandIns';

export const scene = (body: string): HoloComposition => {
  const { ast, errors } = parseHolo(`composition "S" { ${body} }`);
  expect(errors).toEqual([]);
  return ast as HoloComposition;
};

export interface Seen {
  wait(seconds: number): void;
  start(clip: string): void;
  place(name?: string): number[];
  /** The game puts it somewhere itself. */
  put(place: number[]): void;
  turn(name?: string): number[];
  size(name?: string): number[];
  /** Red, green, blue and how much is seen. */
  color(name?: string): number[];
  glow(name?: string): number[];
  /** Whether it is drawn as something one can see through. */
  seeThrough(name?: string): boolean;
  seen(name?: string): boolean;
  /** The pointer goes over [x, y] of the scene, seen from the front, or away from everything. */
  point(at: [number, number] | null): void;
  click(at: [number, number]): void;
  /** Something that is no click is done there, such as pressing another button. */
  otherwise(at: [number, number]): void;
  thing(name: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const rgba = ({ r, g, b, a }: { r: number; g: number; b: number; a: number }) => [r, g, b, a];

export const engines = {
  Unity: {
    compiler: () => new UnityCompiler(),
    play(code: string): Seen {
      const { thing, ...rest } = playUnity(code);
      const paint = (name: string) => thing(name).parts.Renderer.material;
      return {
        ...rest,
        thing,
        place: (name = 'Box') => placeOf(thing(name).transform.localPosition),
        put([x, y, z]) {
          thing('Box').transform.localPosition = { x, y, z };
        },
        turn: (name = 'Box') => turnOf(thing(name).transform.localRotation),
        size: (name = 'Box') => placeOf(thing(name).transform.localScale),
        color: (name = 'Box') => rgba(paint(name)._color),
        glow(name = 'Box') {
          expect([...paint(name).words]).toContain('_EMISSION');
          return rgba(paint(name).set._EmissionColor).slice(0, 3);
        },
        seeThrough: (name = 'Box') => paint(name).set._ZWrite === 0,
        seen: (name = 'Box') => thing(name).seen,
      };
    },
  },
  Godot: {
    compiler: () => new GodotCompiler(),
    play(code: string): Seen {
      const { thing, ...rest } = playGodot(code);
      const paint = (name: string) => thing(name).material_override;
      return {
        ...rest,
        thing,
        place: (name = 'Box') => placeOf(thing(name).position),
        put([x, y, z]) {
          thing('Box').position = { x, y, z };
        },
        turn: (name = 'Box') => turnOf(thing(name).turned),
        size: (name = 'Box') => placeOf(thing(name).scale),
        color: (name = 'Box') => rgba(paint(name).albedo_color),
        glow(name = 'Box') {
          const { emission, emission_enabled, emission_energy_multiplier } = paint(name);
          expect(emission_enabled).toBe(true);
          return rgba(emission)
            .slice(0, 3)
            .map((n) => n * emission_energy_multiplier);
        },
        seeThrough: (name = 'Box') => paint(name).transparency === 1,
        seen: (name = 'Box') => thing(name).is_visible_in_tree(),
      };
    },
  },
};
export const near = (found: number[], wanted: number[], by = 2) => {
  expect(found).toHaveLength(wanted.length);
  wanted.forEach((n, i) => expect(found[i], `${found} for ${wanted}`).toBeCloseTo(n, by));
};
/** How far the turn `found` is from these degrees. */
export const turned = (found: number[], degrees: number[]) => {
  const dot = quaternionOf(degrees).reduce((sum, n, i) => sum + n * found[i], 0);
  expect((Math.acos(Math.min(1, Math.abs(dot))) * 360) / Math.PI).toBeLessThan(1);
};
