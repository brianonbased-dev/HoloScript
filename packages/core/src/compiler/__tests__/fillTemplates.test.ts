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

describe('a part said again, where the template is used', () => {
  const flame = 'object "Flame" { geometry: "sphere" radius: 0.2 position: [0, 1, 0] material: { color: "#ff8800" emissive: "#ff8800" } }';
  const lamp = `template "Lamp" { object "Post" { geometry: "cylinder" } ${flame} object "Cap" { geometry: "cone" } }`;
  const parts = (inside: string, of = 'A') => find(scene(inside), of).children!;
  const blue = 'object "Flame" { material: { color: "#0000ff" } }';

  it('is that part changed, and not one more', () => {
    const [plain, changed] = ['', blue].map((own) => parts(`${lamp} object "A" using "Lamp" { ${own} }`));
    expect(changed.map(({ id }) => id)).toEqual(['Post', 'Flame', 'Cap']);
    expect(changed[1].props).toEqual({ ...plain[1].props, materialProps: { ...(plain[1].props.materialProps as object), color: '#0000ff' } });
    expect([changed[0], changed[2]]).toEqual([plain[0], plain[2]]);
  });
  it('leaves the others made with the template alone, and still follows it', () => {
    const three = (text: string) => ['A', 'B', 'C'].map((id) => {
      const { materialProps, args } = parts(`${text} object "A" using "Lamp" { } object "B" using "Lamp" { ${blue} } object "C" using "Lamp" { }`, id)[1].props;
      return [(materialProps as { color: string }).color, (args as number[])[0]];
    });
    expect(three(lamp)).toEqual([['#ff8800', 0.2], ['#0000ff', 0.2], ['#ff8800', 0.2]]);
    expect(three(lamp.replace('color: "#ff8800"', 'color: "#ff0000"').replace('0.2', '0.4'))).toEqual([['#ff0000', 0.4], ['#0000ff', 0.4], ['#ff0000', 0.4]]);
  });
  it('is found in a part of a part, in a template of a template, and among repeated ones', () => {
    const street = `${lamp} template "Street" { object "First" using "Lamp" { } object "Last" using "Lamp" { } }`;
    const [first, last] = parts(`${street} object "A" using "Street" { object "Last" { ${blue} } }`);
    expect([first, last].map(({ children }) => children!.map(({ id, props }) => [id, (props.materialProps as { color?: string })?.color]))).toEqual([
      [['Post', undefined], ['Flame', '#ff8800'], ['Cap', undefined]],
      [['Post', undefined], ['Flame', '#0000ff'], ['Cap', undefined]],
    ]);
    const steps = parts('template "Stair" { repeat 3 { move: [0, 1, 0] object "Step" { geometry: "box" } } } object "A" using "Stair" { object "Step 2" { color: "red" } }');
    expect(steps.map(({ id, props }) => [id, props.position?.[1] ?? 0, props.color ?? (props.materialProps as { color?: string })?.color])).toEqual([['Step 1', 0, undefined], ['Step 2', 1, 'red'], ['Step 3', 2, undefined]]);
  });
  it('keeps all the change does not say: its own parts and holes, what it knows, what it does, and what it is made with', () => {
    const cup = 'object "Cup" using "Round" { state { full: true } on_click() { this.color = "red" } @collidable object "Hole" { geometry: "box" cut { geometry: "sphere" } } }';
    const cupOf = (own: string) => fillTemplates(read(`template "Round" { geometry: "sphere" } template "Tray" { ${cup} } object "A" using "Tray" { ${own} }`).ast!).objects[0].children![0];
    const [plain, { properties, loc: _loc, ...rest }] = [cupOf(''), cupOf('object "Cup" { opacity: 0.5 }')];
    expect(properties.map(({ key }) => key)).toEqual([...plain.properties.map(({ key }) => key), 'opacity']);
    expect({ ...rest, properties: plain.properties, loc: plain.loc }).toEqual(plain);
    expect([rest.template, !!rest.state, rest.children!.length, rest.keptHandlers!.length > 0, rest.directives!.length > 0]).toEqual(['Round', true, 1, true, true]);
  });
  it('is named, and is no box, when the template has no such part', () => {
    const text = (own: string) => `${lamp} template "Street" { object "First" using "Lamp" { } } object "A" using "Lamp" { ${own} }`;
    const said = (inside: string) => read(inside).warnings.map(({ message }) => message);
    const wrong = text('object "Flaem" { color: "blue" }');
    expect(said(wrong)).toEqual(['"Lamp" has no part called "Flaem" for "A" to change']);
    expect(parts(wrong).map(({ id, props }) => [id, props.visible])).toEqual([['Post', undefined], ['Flame', undefined], ['Cap', undefined], ['Flaem', false]]);
    expect(said(`${lamp} template "Street" { object "First" using "Lamp" { } } object "A" using "Street" { object "First" { object "Flaem" { color: "blue" } } }`)).toEqual(['"Lamp" has no part called "Flaem" for "First" to change']);
    const added = `${lamp} template "Street" { object "First" using "Lamp" { object "Moth" { geometry: "sphere" } } } object "A" using "Street" { object "First" { object "Moth" { color: "red" } } }`;
    expect(said(added)).toEqual([]);
    for (const fine of [blue, 'object "Moth" { geometry: "sphere" }', 'object "Moth" using "Lamp" { }', 'behavior "Glow" { power: 3 }']) expect(said(text(fine))).toEqual([]);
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
