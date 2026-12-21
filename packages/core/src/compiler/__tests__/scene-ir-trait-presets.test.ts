/**
 * A trait's preset look fills in only what the scene left out.
 *
 * 2026-12-21 (Studio start-over, Job 1 "see it"): measured in the 3D check, a scene's glowing
 * buttons, written red, blue, green and yellow, all came out yellow, and a cyan ball turned gold.
 * The scene compiler merged each trait's preset material (TraitCompositor) over the scene's own:
 * @glowing's preset glow (#FFDD44 at 0.4) replaced the scene's own material glow, a glow written
 * as a plain setting, and the colour given to @glowing itself, which the compiler ignored.
 *
 * Joseph's ruling A (2026-12-21): the scene's own colours win; a trait's glow fills in only when
 * the scene gave none. The glow trait's own documentation (docs/traits/visual.md, @glowing) gives
 * its colour as "object color" by default, so the scene's own glow is, in order: its material or
 * plain emissive setting, then the colour and intensity given to @glowing (or @emissive), then the
 * object's own colour. The preset fills in every setting the scene did not give.
 *
 * **See**: packages/core/src/compiler/SceneIRCompiler.ts (batch composition of trait visuals)
 */
import { describe, it, expect } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler } from '../SceneIRCompiler';

type Node = { type: string; id?: string; props: Record<string, unknown>; children?: Node[] };

function mesh(body: string): { props: Record<string, unknown>; material: Record<string, unknown> } {
  const parsed = parseHolo(`composition "T" {\n${body}\n}`);
  expect(parsed.success, JSON.stringify(parsed.errors)).toBe(true);
  const root = new SceneIRCompiler({}).compileComposition(parsed.ast!) as unknown as Node;
  let found: Node | undefined;
  (function walk(n: Node) {
    if (!found && n.type === 'mesh') found = n;
    (n.children ?? []).forEach(walk);
  })(root);
  expect(found, 'a mesh').toBeDefined();
  return { props: found!.props, material: (found!.props.materialProps ?? {}) as Record<string, unknown> };
}

describe('trait presets fill in only what the scene left out', () => {
  it("the scene's own material glow wins over @glowing's preset", () => {
    const { material } = mesh(`object "A" {
  geometry: "cube"
  color: "#ff0000"
  material: { emissive: "#ff0000", emissiveIntensity: 0.5 }
  @glowing
}`);
    expect(material.emissive).toBe('#ff0000');
    expect(material.emissiveIntensity).toBe(0.5);
    // What the scene left out, the preset still fills in.
    expect(material.roughness).toBe(0.3);
  });

  it('a glow written as a plain setting wins too', () => {
    const { material } = mesh(`object "B" {
  geometry: "cube"
  color: "#0000ff"
  emissive: "#0000ff"
  roughness: 0.9
  @glowing
}`);
    expect(material.emissive).toBe('#0000ff');
    expect(material.roughness).toBe(0.9);
    expect(material.emissiveIntensity).toBe(0.4);
  });

  it("the colour and intensity given to @glowing are the scene's own glow", () => {
    const { material } = mesh(`object "C" {
  geometry: "sphere"
  @glowing { color: "#00ff00", intensity: 2 }
}`);
    expect(material.emissive).toBe('#00ff00');
    expect(material.emissiveIntensity).toBe(2);
  });

  it('an intensity of 0 given to @glowing is kept', () => {
    const { material } = mesh(`object "C0" {
  geometry: "sphere"
  @glowing { color: "#ff6600", intensity: 0 }
}`);
    expect(material.emissive).toBe('#ff6600');
    expect(material.emissiveIntensity).toBe(0);
  });

  it("a glow with no colour of its own takes the object's colour, as @glowing's docs say", () => {
    const { props, material } = mesh(`object "D" {
  geometry: "cube"
  color: "#00c000"
  @glowing
}`);
    expect(props.color).toBe('#00c000');
    expect(material.emissive).toBe('#00c000');
    expect(material.emissiveIntensity).toBe(0.4);
  });

  it("a trait preset's colour never covers the object's own colour", () => {
    // @high_contrast's preset carries a colour (white). Whether an accessibility trait should
    // repaint an object the scene coloured is a reviewer's question; under the ruling it does not.
    const { props, material } = mesh(`object "E" {
  geometry: "cube"
  color: "#ff0000"
  @high_contrast
}`);
    expect(props.color).toBe('#ff0000');
    // The renderer applies the material after the object's colour, so a preset colour here
    // would paint over it.
    expect(material.color).toBeUndefined();
  });

  it('control: with nothing of its own, the object gets the full preset look', () => {
    const glow = mesh(`object "F" {
  geometry: "cube"
  @glowing
}`).material;
    expect(glow).toEqual({ roughness: 0.3, emissive: '#FFDD44', emissiveIntensity: 0.4 });
    const contrast = mesh(`object "G" {
  geometry: "cube"
  @high_contrast
}`).material;
    expect(contrast).toEqual({ roughness: 0.3, color: '#FFFFFF' });
  });
});
