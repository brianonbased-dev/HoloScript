/** Scales are drawn on a smooth shape that asks for them, and on no other. */
import { describe, expect, it } from 'vitest';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { getMaterialProps, isScaledBody } from '../utils/materialUtils';
import type { R3FNode } from '@holoscript/core';

const BLOBS = 'blobs: [{ center: [0, 0, 0], radius: [1, 1, 1] }]';
/** What a scene that says this is drawn with. */
function drawn(shape: string, words: string) {
  const { ast } = parseHolo(`composition "S" { object "It" { geometry: "${shape}" ${BLOBS} ${words} } }`);
  const { children } = new SceneIRCompiler().compileComposition(ast!) as unknown as { children: R3FNode[] };
  const it = children.find(({ id }) => id === 'It')!;
  const look = getMaterialProps(it);
  return { color: look.color, scales: isScaledBody(String(it.props.hsType), look) };
}

describe('scales', () => {
  it.each(['hull', 'metaball', 'blob'])('leaves a white %s white', (shape) => {
    expect(drawn(shape, 'color: "#ffffff"')).toEqual({ color: '#ffffff', scales: false });
  });

  it.each(['material: "leather"', 'material: "dragon_leather"', 'material: { color: "#ffffff" roughness: 0.4 }', ''])(
    'draws none on a hull that says %s',
    (words) => expect(drawn('hull', words).scales).toBe(false)
  );

  it.each(['hull', 'metaball', 'blob'])('draws them on a %s of dragon_scale', (shape) => {
    expect(drawn(shape, 'material: "dragon_scale"').scales).toBe(true);
  });

  it.each(['material: { preset: "dragon_scale" color: "#ffffff" }', '@material(preset: "dragon_scale")'])(
    'draws them however it is asked for: %s',
    (words) => expect(drawn('hull', words).scales).toBe(true)
  );

  it('draws none on a ball, as before', () => {
    expect(drawn('sphere', 'material: "dragon_scale"').scales).toBe(false);
  });
});
