/**
 * Material keys authors write must reach the 3D material under the names the renderer reads.
 *
 * 2026-12-21 3D check: the quickstart scenes write `material: { baseColor, metallic }` (and the
 * install page teaches `@material { baseColor: ... }`), but the Scene IR contract
 * (R3FMaterialProps) and @holoscript/r3f-renderer use `color` and `metalness`. The compiler
 * spread material objects raw, so every baseColor scene drew in the default colour.
 *
 * **See**: packages/core/src/compiler/SceneIRCompiler.ts (material property and @material trait)
 */
import { describe, it, expect } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler } from '../SceneIRCompiler';

type Node = { type: string; id?: string; props: Record<string, unknown>; children?: Node[] };

function meshes(code: string): Record<string, Record<string, unknown>> {
  const parsed = parseHolo(code);
  expect(parsed.success, JSON.stringify(parsed.errors)).toBe(true);
  const root = new SceneIRCompiler({}).compileComposition(parsed.ast!) as unknown as Node;
  const out: Record<string, Record<string, unknown>> = {};
  (function walk(n: Node) {
    if (n.type === 'mesh' && n.id) out[n.id] = (n.props.materialProps ?? {}) as Record<string, unknown>;
    (n.children ?? []).forEach(walk);
  })(root);
  return out;
}

describe('Scene IR material keys', () => {
  it('a material block written with baseColor and metallic reaches color and metalness', () => {
    const m = meshes(`composition "T" {
      object "A" { geometry: "cube" material: { baseColor: "#e74c3c", metallic: 0.3, roughness: 0.4 } }
    }`).A;
    expect(m.color).toBe('#e74c3c');
    expect(m.metalness).toBe(0.3);
    expect(m.roughness).toBe(0.4);
    expect(m).not.toHaveProperty('baseColor');
    expect(m).not.toHaveProperty('metallic');
  });

  it('snake_case keys reach the renderer names too', () => {
    const m = meshes(`composition "T" {
      object "A" { geometry: "cube" material: { base_color: "#2ecc71", emissive: "#112233", emissive_intensity: 0.6 } }
    }`).A;
    expect(m.color).toBe('#2ecc71');
    expect(m.emissiveIntensity).toBe(0.6);
    expect(m).not.toHaveProperty('base_color');
    expect(m).not.toHaveProperty('emissive_intensity');
  });

  it('a preset material keeps the author colour over the preset', () => {
    const m = meshes(`composition "T" {
      object "A" { geometry: "sphere" material: { preset: "glass", baseColor: "#00ff00" } }
    }`).A;
    expect(m.color).toBe('#00ff00');
    expect(m).not.toHaveProperty('baseColor');
  });

  it('the @material trait written with baseColor and metallic reaches color and metalness', () => {
    const all = meshes(`composition "T" {
      object "A" { geometry: "sphere" @material { baseColor: "#00e5ff" } }
      object "B" { geometry: "sphere" @material(baseColor: "#3498db", metallic: 0.7) }
    }`);
    expect(all.A.color).toBe('#00e5ff');
    expect(all.B.color).toBe('#3498db');
    expect(all.B.metalness).toBe(0.7);
    expect(all.A).not.toHaveProperty('baseColor');
    expect(all.B).not.toHaveProperty('metallic');
  });

  it('a preset @material trait keeps the author colour over the preset', () => {
    const m = meshes(`composition "T" {
      object "A" { geometry: "sphere" @material(preset: "glass", baseColor: "#ff00ff") }
    }`).A;
    expect(m.color).toBe('#ff00ff');
    expect(m.transmission).toBe(0.95);
    expect(m).not.toHaveProperty('baseColor');
  });

  it('when both names are written, the renderer name wins and the other is dropped', () => {
    const m = meshes(`composition "T" {
      object "A" { geometry: "cube" material: { color: "#111111", baseColor: "#222222", metalness: 0.2, metallic: 0.9 } }
    }`).A;
    expect(m.color).toBe('#111111');
    expect(m.metalness).toBe(0.2);
    expect(m).not.toHaveProperty('baseColor');
    expect(m).not.toHaveProperty('metallic');
  });

  it('scenes already written with color and metalness are unchanged', () => {
    const m = meshes(`composition "T" {
      object "A" { geometry: "cube" material: { color: "#abcdef", metalness: 0.5, roughness: 0.25 } }
      object "B" { geometry: "cube" @material(color: "#7c3aed", roughness: 0.4, metalness: 0.0) }
    }`);
    expect(m.A).toMatchObject({ color: '#abcdef', metalness: 0.5, roughness: 0.25 });
    expect(m.B).toMatchObject({ color: '#7c3aed', roughness: 0.4, metalness: 0 });
  });
});
