/**
 * Two things HoloScript's own starter scenes say that a compiled scene used to lose
 * (found 2026-12-23 by reading all 388 example scenes in the repo):
 *
 *   lamps    `type: "ambient_light"` on an object made a white box, not a light
 *   shadows  `environment { shadows: true }` went nowhere
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';

const compile = (body: string): R3FNode => {
  const parsed = parseHolo(`composition "T" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return new SceneIRCompiler({}).compileComposition(parsed.ast!);
};
const named = (root: R3FNode, id: string) => root.children!.find((child) => child.id === id)!;

describe('a lamp written as an object', () => {
  it.each([
    ['ambient', 'ambientLight'],
    ['directional', 'directionalLight'],
    ['point', 'pointLight'],
    ['spot', 'spotLight'],
    ['hemisphere', 'hemisphereLight'],
    ['area', 'rectAreaLight'],
  ])('%s and %s_light are the same lamp', (word, type) => {
    for (const said of [word, `${word}_light`]) {
      const lamp = named(
        compile(`object "L" { type: "${said}" intensity: 0.5 color: "#ffeedd" position: [1, 2, 3] }`),
        'L'
      );
      expect(lamp.type, said).toBe(type);
      expect(lamp.props, said).toMatchObject({
        intensity: 0.5,
        color: '#ffeedd',
        position: [1, 2, 3],
      });
    }
  });

  it('means the same in a light block, which used to turn every one into sunlight', () => {
    expect(named(compile('light "L" { type: "point_light" }'), 'L').type).toBe('pointLight');
    expect(named(compile('light "L" { type: "point" }'), 'L').type).toBe('pointLight');
  });

  it('casts shadows the same way in a light block and in an object', () => {
    for (const block of ['light', 'object']) {
      const casts = (body: string) => named(compile(`${block} "L" { ${body} }`), 'L').props.castShadow;
      for (const word of ['cast_shadow', 'castShadow', 'cast_shadows', 'castShadows']) {
        expect(casts(`type: "point_light" ${word}: true`), `${block} ${word}`).toBe(true);
        expect(casts(`type: "directional_light" ${word}: false`), `${block} ${word}`).toBe(false);
      }
      expect(casts('type: "directional"'), block).toBe(true);
      expect(casts('type: "point"'), block).toBeUndefined();
    }
  });

  it('is the only light: the stand-in lights stay out when a scene brings its own', () => {
    const lights = compile('object "L" { type: "ambient_light" intensity: 0.5 }').children!.filter(
      (child) => /Light$/.test(child.type)
    );
    expect(lights.map((light) => light.id)).toEqual(['L']);
  });

  it('control: a kind that is no lamp is still a shape', () => {
    for (const said of ['traffic_light', 'light', 'constructor_light', '_light']) {
      expect(named(compile(`object "L" { type: "${said}" }`), 'L').type, said).toBe('mesh');
    }
  });
});

describe('shadows for the whole scene', () => {
  const environment = (body: string) =>
    compile(`environment { ${body} }\nobject "A" { geometry: "cube" }`).children!.find(
      (child) => child.type === 'Environment'
    )!.props;

  it('is kept, with and without a sky', () => {
    expect(environment('shadows: true')).toEqual({ shadows: true });
    expect(environment('shadows: false')).toEqual({ shadows: false });
    expect(environment('shadows: "pcf_soft"')).toEqual({ shadows: true });
    expect(environment('skybox: "sunset"\n shadows: true')).toMatchObject({ shadows: true });
    expect(environment('skybox: "#112233"\n shadows: true')).toMatchObject({
      preset: '#112233',
      shadows: true,
    });
  });

  it('control: nothing is added when the scene does not say, or says something else', () => {
    expect(environment('ambient_light: 0.5')).toEqual({});
    expect(environment('shadows: "purple"')).toEqual({});
  });
});
