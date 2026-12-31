/** `ask_first`, everywhere the word goes (docs/proposals/ask-first.md). The agreed scene itself is a golden one. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HoloScriptPlusParser } from '../../parser/HoloScriptPlusParser';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { validateCanonicalSource } from '../../validation/CanonicalSourceValidator';
import { ExportManager } from '../ExportManager';
import { ASK_FIRST_KINDS, needsAsking, readAskFirst } from '../SceneAskFirst';
import type { SceneIRNode } from '../scene-ir-types';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { lostAskFirst } from '../lostAskFirst';

const read = (inside: string) => parseHolo(`composition "S" {\n${inside}\n}`).ast as HoloComposition;
const thing = (name: string, more = '') => `object "${name}" { geometry: "cylinder"\n ${more} }`;
const drawn = (scene: HoloComposition) => new SceneIRCompiler({}).compileComposition(scene) as SceneIRNode;
/** Every thing's own list, by its name. */
function lists(node: SceneIRNode, into: Record<string, string> = {}): Record<string, string> {
  if (node.id && node.askFirst) into[node.id] = node.askFirst.join(' ');
  node.children?.forEach((child) => lists(child, into));
  return into;
}
const said = (inside: string) => lists(drawn(read(inside)));
const [USUAL, ALL] = ['contents remove', ASK_FIRST_KINDS.join(' ')];

describe('the agreed table', () => {
  const file = readFileSync(`${__dirname}/golden-output/new-words/scenes/ask-first-kitchen.holo`, 'utf8');
  const table = (text: string) => {
    const root = drawn(parseHolo(text).ast as HoloComposition);
    return ['Cup', 'Vase', 'Jug'].map((name) => {
      const asks = root.children!.find(({ id }) => id === name)!.askFirst;
      return [name, ...ASK_FIRST_KINDS.map((kind) => (needsAsking(kind, asks) ? 'yes' : 'no'))].join(' ');
    });
  };
  it('is what the scene gives', () => {
    expect(table(file)).toEqual(['Cup no no no yes yes', 'Vase yes yes yes yes yes', 'Jug no yes no yes yes']);
  });
  it('and without the word, what may lose something is still asked about', () => {
    const without = file.split('\n').filter((line) => !line.trimEnd().endsWith('//~')).join('\n');
    expect(table(without)).toEqual(['Cup no no no yes yes', 'Vase no no no yes yes', 'Jug no no no yes yes']);
    expect(JSON.stringify(drawn(parseHolo(without).ast as HoloComposition))).not.toContain('askFirst');
  });
  it('a kind nobody named is asked about', () => {
    for (const kind of ['', 'paint', 'sell', 'Look']) expect(needsAsking(kind, [])).toBe(true);
  });
});

describe('the word only adds', () => {
  it('what holds a thing adds to what it says itself', () => {
    expect(said(`ask_first: "look"\n${thing('Jug', 'ask_first: ["size"]')}`)).toEqual({ Jug: 'look size contents remove' });
    expect(said(`spatial_group "Shelf" { ask_first: "place"\n ${thing('Cup')} }\n${thing('Mug')}`)).toEqual({ Shelf: 'place contents remove', Cup: 'place contents remove', Mug: USUAL });
    expect(said(thing('Jar', `ask_first: ["size"]\n ${thing('Lid', 'ask_first: ["look"]')}`))).toEqual({ Jar: 'size contents remove', Lid: 'look size contents remove' });
  });
  it('a template adds to what is made from it', () => {
    const pot = 'template "Pot" { geometry: "cylinder"\n ask_first: ["size"] }';
    expect(said(`${pot}\nobject "A" using "Pot" { ask_first: ["look"] }\nobject "B" using "Pot" { }`)).toEqual({ A: 'look size contents remove', B: 'size contents remove' });
  });
  it('said twice, both hold', () => {
    expect(said(`ask_first: "look"\nask_first: "place"\n${thing('Cup', 'ask_first: "size"\n ask_first: []')}`)).toEqual({ Cup: ALL });
  });
  it('an empty one takes nothing away', () => {
    expect(said(`ask_first: "any"\n${thing('Cup', 'ask_first: []')}`)).toEqual({ Cup: ALL });
  });
  it('one that cannot be read asks about everything', () => {
    for (const odd of ['["paint"]', '"Any"', 'true', '3', 'null']) expect(said(thing('Cup', `ask_first: ${odd}`))).toEqual({ Cup: ALL });
    expect(readAskFirst(['size', 'paint'])).toEqual({ kinds: [...ASK_FIRST_KINDS], unknown: ['paint'] });
  });
  it('holds for each copy a repeat makes', () => {
    const all = said(`repeat 3 { move: [1, 0, 0]\n ${thing('Mug', 'ask_first: "size"')} }`);
    expect(Object.values(all)).toEqual(Array(3).fill('size contents remove'));
  });
});

describe('the reader and the scene', () => {
  it('the reader keeps it as it is written', () => {
    const ast = read(`ask_first: ["remove"]\n${thing('Vase', 'ask_first: "any"')}`);
    expect(ast.askFirst).toEqual(['remove']);
    expect(ast.objects[0].properties.find(({ key }) => key === 'ask_first')!.value).toBe('any');
  });
  it('the scene and the thing keep what they said themselves', () => {
    const root = drawn(read(`ask_first: ["remove"]\n${thing('Jug', 'ask_first: ["size", "contents"]')}\n${thing('Cup')}`));
    expect(root.askFirstSaid).toEqual(['remove']);
    const by = (name: string) => root.children!.find(({ id }) => id === name)!;
    expect(by('Jug').askFirstSaid).toEqual(['size', 'contents']);
    expect(by('Cup')).not.toHaveProperty('askFirstSaid');
  });
  it('it is no setting of what is drawn', () => {
    expect(JSON.stringify(drawn(read(`ask_first: "any"\n${thing('Vase', 'ask_first: "any"')}`)))).not.toContain('ask_first');
  });
  it('a `.hsplus` file says it too', () => {
    const text = `composition "S" {\n ask_first: ["look"]\n ${thing('Cup')}\n ${thing('Jug', 'ask_first: ["size"]')}\n}`;
    const root = new SceneIRCompiler({}).compile(new HoloScriptPlusParser().parse(text).ast as never) as SceneIRNode;
    expect(lists(root)).toMatchObject({ Cup: 'look contents remove', Jug: 'look size contents remove' });
  });
});

describe('a kind there is none of', () => {
  const errors = (inside: string, surface: 'holo' | 'hsplus' = 'holo') =>
    validateCanonicalSource({ source: `composition "S" {\n${inside}\n}`, surface }).errors.filter(({ code }) => code === 'HS1020');
  it.each(['holo', 'hsplus'] as const)('is refused by name, with the kinds there are (%s)', (surface) => {
    const [first, ...more] = errors(thing('Cup', 'ask_first: ["size", "paint"]'), surface);
    expect(more).toEqual([]);
    expect(first.message).toBe('"Cup" asks first about "paint", and there is no such kind of change.');
    expect(first.suggestion).toBe('Use any of "look", "size", "place", "contents", "remove", or "any" for every change.');
  });
  it('on the scene too, on its line', () => {
    expect(errors(`${thing('Cup')}\nask_first: "paint"`)).toMatchObject([{ message: 'The scene asks first about "paint", and there is no such kind of change.', line: 4 }]);
  });
  it('and what is right is not refused', () => {
    expect(errors(`ask_first: "any"\n${thing('Cup', 'ask_first: ["look", "size", "place", "contents", "remove"]')}\n${thing('Mug', 'ask_first: []')}`)).toEqual([]);
  });
});

describe('an export that cannot keep the word', () => {
  const kitchen = () => read(`ask_first: ["remove"]\n${thing('Cup')}\n${thing('Vase', 'ask_first: "any"')}\n${thing('Jug', 'ask_first: "size"')}`);
  it.each([true, false])('says so with the result (circuit breaker %s)', async (useCircuitBreaker) => {
    const manager = new ExportManager({ useCircuitBreaker, useMemoryMonitoring: false });
    for (const target of ['unity', 'unreal', 'godot', 'usdz', 'urdf', 'webgpu'] as const) {
      const { success, warnings } = await manager.export(target, kitchen());
      expect(success).toBe(true);
      expect(warnings).toContain('Ask first is lost: Vase, Jug, and the whole scene');
      expect((await manager.export(target, read(thing('Cup')))).warnings.join()).not.toContain('Ask first');
    }
  });
  it('names what says it, wherever that is, and stays short', () => {
    const lost = (inside: string) => lostAskFirst(read(inside), 'unity');
    expect(lost(`ask_first: "any"\n${thing('Cup')}`)).toEqual(['Ask first is lost: the whole scene']);
    expect(lost(thing('Jar', thing('Lid', 'ask_first: "look"')))).toEqual(['Ask first is lost: Lid']);
    expect(lost(`template "Pot" { geometry: "cylinder"\n ask_first: "size" }\nobject "Mine" using "Pot" { }\n${thing('Cup', 'ask_first: "look"')}`)).toEqual(['Ask first is lost: Mine and Cup']);
    expect(lost(Array.from({ length: 8 }, (_, i) => thing(`T${i}`, 'ask_first: "look"')).join('\n'))).toEqual(['Ask first is lost: T0, T1, T2, T3, T4, and 3 more']);
    expect(lostAskFirst(kitchen(), 'r3f')).toEqual([]);
  });
});
