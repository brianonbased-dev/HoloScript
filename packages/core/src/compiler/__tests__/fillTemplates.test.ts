/** What an object is made with is written into it once, for the drawn scene and for every other target. */
import { describe, expect, it, vi } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { fillTemplates, MOST_FILLED } from '../fillTemplates';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';
import { UnityCompiler } from '../UnityCompiler';
import { GodotCompiler } from '../GodotCompiler';
import { UnrealCompiler } from '../UnrealCompiler';
import { URDFCompiler } from '../URDFCompiler';
import { SDFCompiler } from '../SDFCompiler';
import { USDPhysicsCompiler } from '../USDPhysicsCompiler';
import { MJCFCompiler } from '../MJCFCompiler';
import { STLExportCompiler } from '../STLExportCompiler';
import { WebGPUCompiler } from '../WebGPUCompiler';
import { USDZExportCompiler } from '../USDZExportCompiler';
import { HSIIRCompiler } from '../HSIIRCompiler';
import { VRChatCompiler } from '../VRChatCompiler';
import { PhysicsColliderCompiler } from '../PhysicsColliderCompiler';
import { ComputePhysicsCompiler } from '../ComputePhysicsCompiler';
import { DesktopGPUCompiler } from '../DesktopGPUCompiler';
import { PathTracerCompiler } from '../PathTracerCompiler';

vi.mock('../identity/AgentRBAC', async (original) => ({
  ...(await original<object>()),
  getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
}));

const read = (inside: string) => parseHolo(`composition "T" { ${inside} }`);
const scene = (inside: string) => new SceneIRCompiler().compileComposition(read(inside).ast as never);
function find(at: R3FNode, id: string): R3FNode {
  return at.id === id ? at : (at.children ?? []).map((child) => find(child, id)).find(Boolean)!;
}
const look = (inside: string) => find(scene(inside), 'A').props.materialProps;

describe('an object made with a template', () => {
  it('has the parts of the template, and its own', () => {
    const a = find(scene('template "Lamp" { object "Post" { geometry: "cylinder" } } object "A" using "Lamp" { object "Moth" { geometry: "sphere" } }'), 'A');
    expect(a.children!.map(({ id, props }) => [id, props.hsType])).toEqual([['Post', 'cylinder'], ['Moth', 'sphere']]);
    expect(a.props.holds).toBe(true);
  });
  it('keeps every setting it does not change', () => {
    const metal = 'roughness: 0.2 metalness: 0.9';
    const red = 'object "A" using "Metal" { material: { color: "#ff0000" } }';
    const all = { color: '#ff0000', roughness: 0.2, metalness: 0.9 };
    expect(look(`template "Metal" { material: { color: "#111111" ${metal} } } ${red}`)).toEqual(all);
    expect(look(`material "Iron" { color: "#111111" ${metal} } template "Metal" { material: "Iron" } ${red}`)).toEqual(all);
    const glass = look('object "A" { material: "glass" }') as object;
    expect(look('template "G" { material: "glass" } object "A" using "G" { material: { color: "#ff0000" } }')).toEqual({ ...glass, color: '#ff0000' });
  });
  it('keeps what a trait says too', () => {
    const { ast } = read('template "Ball" { @physics(mass: 5, restitution: 0.7) } object "A" using "Ball" { @physics(mass: 2) }');
    expect(fillTemplates(ast!).objects[0].traits.map(({ name, config }) => [name, config])).toEqual([['physics', { mass: 2, restitution: 0.7 }]]);
  });
  it('takes nothing over from another kind of thing', () => {
    const { ast } = read('template "T" { shape: { type: "box" depth: 3 } } object "A" using "T" { shape: { type: "sphere" radius: 1 } }');
    expect(fillTemplates(ast!).objects[0].properties[0].value).toEqual({ type: 'sphere', radius: 1 });
  });
  it('is named, and is a gap and not a box, when the template is not here', () => {
    const text = 'object "A" using "Nope" { position: [1, 0, 0] } object "B" using "Nope" { geometry: "sphere" }';
    expect(read(text).warnings.map(({ message }) => message)).toEqual(['A', 'B'].map((one) => `"${one}" is made with the template "Nope", which is not here`));
    expect(['A', 'B'].map((id) => find(scene(text), id).props.visible)).toEqual([false, undefined]);
    expect(read('template "Nope" { geometry: "sphere" } object "A" using "Nope" { }').warnings).toEqual([]);
  });
});

describe('filling in', () => {
  it('leaves the scene it is given alone, and gives back one with nothing to fill', () => {
    const { ast } = read('template "T" { material: { color: "red" } object "P" { } } object "A" using "T" { material: { roughness: 1 } }');
    const before = JSON.stringify(ast);
    expect(fillTemplates(ast!)).not.toBe(ast);
    expect(JSON.stringify(ast)).toBe(before);
    const plain = read('template "T" { } object "A" { }').ast;
    expect(fillTemplates(plain)).toBe(plain);
  });
  it('gives each its own parts, and leaves none loose in the template', () => {
    const { ast } = read('template "Lamp" { object "Post" { } } object "A" using "Lamp" { } object "B" using "Lamp" { }');
    const { objects, templates } = fillTemplates(ast!);
    expect(objects[0].children).toEqual(objects[1].children);
    expect(objects[0].children![0]).not.toBe(objects[1].children![0]);
    expect(templates[0].children).toBeUndefined();
  });
  it('has what the object says itself last', () => {
    const { ast } = read('template "T" { color: "red" size: 1 } object "A" using "T" { position: [0, 0, 0] color: "blue" }');
    expect(fillTemplates(ast!).objects[0].properties.map(({ key }) => key)).toEqual(['size', 'position', 'color']);
  });
  it('goes on into parts, and stops at a template that holds itself', () => {
    const { ast } = read('template "Bar" { geometry: "cylinder" } template "Cage" { object "One" using "Bar" { } object "Me" using "Cage" { } } object "A" using "Cage" { }');
    const [one, me] = fillTemplates(ast!).objects[0].children!;
    expect(one.properties[0].value).toBe('cylinder');
    expect(me.children).toBeUndefined();
  });
  it('does not let a few lines ask for a million things', () => {
    const doubling = Array.from({ length: 22 }, (_, i) => `template "T${i}" { object "a" using "T${i + 1}" { } object "b" using "T${i + 1}" { } }`);
    const filled = fillTemplates(read(`${doubling.join(' ')} template "T22" { } object "A" using "T0" { }`).ast!);
    expect(JSON.stringify(filled.objects).split('"template"').length).toBeLessThan(3 * MOST_FILLED);
  });
});

describe('every target gives the same for a template as for the same thing written out', () => {
  const part = 'object "Cap" { geometry: "sphere" radius: 0.2 position: [0, 2, 0] } object "Edge" { geometry: "cube" purpose: "collision" }';
  const post = (color: string) => `geometry: "cylinder" radius: 0.1 height: 2 material: { color: "${color}" roughness: 0.3 metalness: 0.9 } @collidable`;
  const made = `template "Post" { ${post('#111111')} ${part} } object "A" using "Post" { position: [1, 0, 0] material: { color: "#b87333" } }`;
  const written = `object "A" { ${post('#b87333').replace(/material: \{.*?\}/, '')} position: [1, 0, 0] material: { color: "#b87333" roughness: 0.3 metalness: 0.9 } ${part} }`;
  const targets = { UnityCompiler, GodotCompiler, UnrealCompiler, URDFCompiler, SDFCompiler, USDPhysicsCompiler, MJCFCompiler, STLExportCompiler, WebGPUCompiler, USDZExportCompiler, VRChatCompiler, PhysicsColliderCompiler, ComputePhysicsCompiler, DesktopGPUCompiler, PathTracerCompiler };
  it.each(Object.entries(targets))('%s', (_name, Target) => {
    const out = (text: string) => {
      const result = new (Target as new () => { compile(...args: unknown[]): unknown })().compile(read(text).ast, 'token');
      return JSON.stringify(result).replace('  <!-- Templates: Post -->\\n', '').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '');
    };
    const plain = out(written);
    expect(plain.length).toBeGreaterThan(100);
    expect(plain).not.toBe(out('object "A" { }'));
    expect(out(made)).toBe(plain);
  });  it('is refused, and not cut short, where there can be no parts', () => {
    const text = 'template "T" { object "P" { } } object "A" using "T" { }';
    expect(() => new HSIIRCompiler().compile(read(text).ast!, 'token')).toThrow('nested children');
  });
});
