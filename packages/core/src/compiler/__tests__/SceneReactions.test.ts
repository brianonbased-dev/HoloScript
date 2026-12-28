/**
 * "When this, then that" (docs/proposals/when-this-then-that.md): what an object does when it is
 * clicked or pointed at, from the words to the picture data. Written before the code it tests.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';
import type { SceneIRNode } from '../scene-ir-types';
import { applySceneReaction, reactingKey, sceneWithChanges, type SceneChanges } from '../SceneReactions';

function scene(body: string): SceneIRNode {
  const read = parseHolo(`composition "S" {\n${body}\n}`);
  expect(read.errors ?? []).toEqual([]);
  return toPlainSceneIR(new SceneIRCompiler({}).compileComposition(read.ast!)) as SceneIRNode;
}
const ball = (inside: string) => `object "Ball" {\n geometry: "sphere"\n color: "#cc3333"\n${inside}\n}`;
const find = (root: SceneIRNode, id: string): SceneIRNode =>
  root.id === id ? root : (root.children ?? []).map((c) => find(c, id)).find(Boolean)!;
const keyOf = (root: SceneIRNode, id: string, at = ''): string | undefined =>
  root.id === id ? at : (root.children ?? []).map((c, i) => keyOf(c, id, at ? `${at}.${i}` : `${i}`)).find((k) => k !== undefined);
/** Do `moments` to things in turn; what does `id` look like after? */
function after(root: SceneIRNode, id: string, ...moments: Array<[string, 'click' | 'hover_enter' | 'hover_exit']>) {
  let changes: SceneChanges = {};
  for (const [who, moment] of moments) changes = applySceneReaction(root, changes, keyOf(root, who)!, moment);
  return find(sceneWithChanges(root, changes), id).props as Record<string, any>;
}

describe('the reader keeps what is inside a reaction', () => {
  const body = 'this.color = "#2255cc"';
  it.each([
    `on_click() { ${body} }`, `on_click(event) { ${body} }`, `on_click { ${body} }`, `on_click: { ${body} }`,
    `onClick() { ${body} }`, `onClick { ${body} }`, `onClick: { ${body} }`,
    `on_click() {\n // turn blue\n ${body}\n }`,
  ])('%s', (text) => {
    for (const root of [
      scene(ball(text)),
      scene(`template "T" {\n geometry: "sphere"\n color: "#cc3333"\n${text}\n}\nobject "Ball" using "T" { position: [0, 1, 0] }`),
      scene(`spatial_group "G" {\n${ball(text)}\n}`),
    ]) {
      expect(after(root, 'Ball').color).toBe('#cc3333');
      expect(after(root, 'Ball', ['Ball', 'click']).color).toBe('#2255cc');
    }
  });

  it('an object that says its own reaction does not also do its template\'s', () => {
    const root = scene(
      `template "T" { geometry: "sphere"\n on_click() { this.scale = 3 }\n on_hover_enter() { this.scale = 2 } }\nobject "Ball" using "T" { on_click() { ${body} } }`
    );
    expect(after(root, 'Ball', ['Ball', 'click']).scale).toBeUndefined();
    expect(after(root, 'Ball', ['Ball', 'hover_enter']).scale).toEqual([2, 2, 2]);
  });

  it('gives everything else exactly as before: old place empty, later things still there', () => {
    const read = parseHolo(
      `composition "S" {\n${ball('on_click() { const a = () => { b(); }; }\n on_grab: { "x": [ { } ] }')}\nobject "Next" { geometry: "cube" }\n}`
    );
    expect(read.errors ?? []).toEqual([]);
    expect(read.ast!.objects.map((o) => o.name)).toEqual(['Ball', 'Next']);
    expect(read.ast!.objects[0].properties.slice(2)).toEqual([
      { type: 'ObjectProperty', key: 'on_click', value: { type: 'EventHandler', parameters: [], body: [] } },
      { type: 'ObjectProperty', key: 'on_grab', value: [] },
    ]);
  });

  it('a scene with no reactions carries nothing new', () => {
    expect(JSON.stringify(scene(ball('animate: "spin"')))).not.toMatch(/whenThen|keptHandlers/);
  });
});

describe('what a reaction can change', () => {
  it('each look on the list, on the thing itself', () => {
    const root = scene(
      ball(`on_click() {
        this.color = "red"
        this.scale = 1.5
        this.position = [0, -1, 2.5]
        this.rotation = [0, 45, 0]
        this.opacity = 0.4
        this.emissive = "#ffee88"
        this.emissiveIntensity = 2
        this.animate = "spin"
        this.animSpeed = 0.5
        this.visible = false
      }`)
    );
    const now = after(root, 'Ball', ['Ball', 'click']);
    expect(now).toMatchObject({
      color: 'red', scale: [1.5, 1.5, 1.5], position: [0, -1, 2.5], rotation: [0, 45, 0], animate: 'spin', animSpeed: 0.5, visible: false,
      materialProps: { color: 'red', opacity: 0.4, transparent: true, emissive: '#ffee88', emissiveIntensity: 2 },
    });
  });

  it('another thing by its name, and every thing of that name', () => {
    const root = scene(`${ball('on_click() { Lamp.emissive = "#ffee88" }')}\nobject "Lamp" { geometry: "cone" }\nobject "Lamp" { geometry: "cone" }`);
    const lit = sceneWithChanges(root, applySceneReaction(root, {}, keyOf(root, 'Ball')!, 'click'));
    expect((lit.children ?? []).filter((c) => c.type === 'mesh').map((c) => (c.props.materialProps as any)?.emissive)).toEqual([undefined, '#ffee88', '#ffee88']);
  });

  it('back and forth, and round three colours', () => {
    const two = scene(ball('on_click() { this.color = this.color == "#CC3333" ? "#2255cc" : "#cc3333" }'));
    const click: [string, 'click'] = ['Ball', 'click'];
    expect([1, 2, 3].map((n) => after(two, 'Ball', ...Array(n).fill(click)).color)).toEqual(['#2255cc', '#cc3333', '#2255cc']);
    const three = scene(ball('on_click() { this.color = this.color == "#cc3333" ? "#0f0" : this.color === "#0f0" ? "#00f" : "#cc3333" }'));
    expect([1, 2, 3, 4].map((n) => after(three, 'Ball', ...Array(n).fill(click)).color)).toEqual(['#0f0', '#00f', '#cc3333', '#0f0']);
    const not = scene(ball('on_click() { this.color = this.color != "#cc3333" ? "#cc3333" : "#2255cc" }'));
    expect([1, 2].map((n) => after(not, 'Ball', ...Array(n).fill(click)).color)).toEqual(['#2255cc', '#cc3333']);
  });

  it('the short way to write a colour is the same colour', () => {
    const root = scene('object "Ball" { geometry: "sphere"\n color: "#C33"\n on_click() { this.color = this.color == "#cc3333" ? "#00f" : "#0f0" } }');
    expect(after(root, 'Ball', ['Ball', 'click']).color).toBe('#00f');
  });

  it('asks about things the scene left unsaid by what they are', () => {
    const root = scene(ball('on_click() {\n this.scale = this.scale == 1 ? 2 : 1\n this.animate = this.animate == "spin" ? "none" : "spin"\n Box.visible = Box.visible == true ? false : true\n }') + '\nobject "Box" { geometry: "cube" }');
    const click: [string, 'click'] = ['Ball', 'click'];
    expect(after(root, 'Ball', click)).toMatchObject({ scale: [2, 2, 2], animate: 'spin' });
    expect(after(root, 'Ball', click, click)).toMatchObject({ scale: [1, 1, 1], animate: 'none' });
    expect([1, 2].map((n) => after(root, 'Box', ...Array(n).fill(click)).visible)).toEqual([false, true]);
  });

  it('lines run in order, and see what the lines before them did', () => {
    const root = scene(ball('on_click() {\n this.color = "#00f"\n this.scale = this.color == "#00f" ? 2 : 3\n }'));
    expect(after(root, 'Ball', ['Ball', 'click']).scale).toEqual([2, 2, 2]);
  });

  it('a glow that came from the colour follows the colour; a glow of its own does not', () => {
    const own = scene(ball('@glowing\n on_click() { this.color = "#2255cc" }'));
    expect(after(own, 'Ball').materialProps.emissive).toBe('#cc3333');
    expect(after(own, 'Ball', ['Ball', 'click']).materialProps.emissive).toBe('#2255cc');
    const set = scene(ball('emissive: "#ffee88"\n on_click() { this.color = "#2255cc" }'));
    expect(after(set, 'Ball', ['Ball', 'click']).materialProps.emissive).toBe('#ffee88');
  });

  it('see-through comes back solid, and glass stays glass', () => {
    const root = scene(ball('opacity: 0.4\n on_click() { this.opacity = 1 }'));
    expect(after(root, 'Ball', ['Ball', 'click']).materialProps).toMatchObject({ opacity: 1, transparent: false });
    const glass = scene(ball('material: "glass"\n on_click() { this.opacity = 1 }'));
    expect(after(glass, 'Ball', ['Ball', 'click']).materialProps.transparent).toBe(true);
  });

  it('signs, groups and lights take the looks they have', () => {
    const root = scene(
      `${ball('on_click() {\n Sign.color = "#f00"\n Row.position = [0, 1, 0]\n Sun.color = "#f00"\n }')}
      object "Sign" { geometry: "text"\n text: "HI" }\nspatial_group "Row" { object "A" { geometry: "cube" } }\nlight "Sun" { type: "point"\n color: "#ffffff" }`
    );
    expect(after(root, 'Sign', ['Ball', 'click']).color).toBe('#f00');
    expect(after(root, 'Row', ['Ball', 'click']).position).toEqual([0, 1, 0]);
    expect(after(root, 'Sun', ['Ball', 'click']).color).toBe('#f00');
  });

  it('never touches the scene it was given', () => {
    const root = scene(ball('material { color: "#cc3333" }\n on_click() { this.color = "#2255cc"\n this.opacity = 0.5 }'));
    const text = JSON.stringify(root);
    after(root, 'Ball', ['Ball', 'click']);
    expect(JSON.stringify(root)).toBe(text);
  });
});

describe('who reacts', () => {
  const root = scene(`object "Table" { geometry: "cube"\n on_click() { this.color = "#00f" }\n object "Leg" { geometry: "cube" }\n object "Drawer" { geometry: "cube"\n on_click() { this.scale = 2 } } }\nobject "Rug" { geometry: "cube" }`);
  it('a part passes a click up to the thing it is part of, unless it has its own', () => {
    expect(reactingKey(root, keyOf(root, 'Leg')!, 'click')).toBe(keyOf(root, 'Table'));
    expect(reactingKey(root, keyOf(root, 'Drawer')!, 'click')).toBe(keyOf(root, 'Drawer'));
    expect(reactingKey(root, keyOf(root, 'Rug')!, 'click')).toBeNull();
    expect(reactingKey(root, keyOf(root, 'Table')!, 'hover')).toBeNull();
    expect(reactingKey(root, '9.9', 'click')).toBeNull();
  });
  it('a thing with no such reaction changes nothing', () => {
    const none: SceneChanges = {};
    expect(applySceneReaction(root, none, keyOf(root, 'Rug')!, 'click')).toBe(none);
    expect(sceneWithChanges(root, none)).toBe(root);
  });
});

describe('anything not on the list: none of that reaction, and it is counted as left out', () => {
  it.each([
    ['a function', 'play_sound("ding")'],
    ['a function that opens an address', 'window.open("https://example.com")'],
    ['fetching', 'fetch("https://example.com/x")'],
    ['an address for a colour', 'this.color = "https://example.com/a.png"'],
    ['script for a colour', 'this.color = "javascript:alert(1)"'],
    ['CSS that loads', 'this.color = "url(https://example.com)"'],
    ['an endless loop', 'while (true) { this.color = "#00f" }'],
    ['a for loop', 'for (let i = 0; i < 9; i = i + 1) { this.scale = 2 }'],
    ['an emit', 'emit("x")'],
    ['more than solid', 'this.opacity = 1.5'],
    ['less than clear', 'this.opacity = -0.1'],
    ['a word off the list', 'this.geometry = "cube"'],
    ['a picture', 'this.src = "a.png"'],
    ['the inside of things', 'this.constructor = "x"'],
    ['the inside of things, deeper', 'this.__proto__.color = "red"'],
    ['state', 'state.on = true'],
    ['a name nobody has', 'Ghost.color = "#00f"'],
    ['adding', 'this.scale += 1'],
    ['a sum', 'this.scale = this.scale * 2'],
    ['another thing\'s value', 'this.color = Box.color'],
    ['a function in a question', 'this.color = ask() == 1 ? "#00f" : "#f00"'],
    ['a question about something else', 'this.color = state.on == true ? "#00f" : "#f00"'],
    ['a movement there is not', 'this.animate = "explode"'],
    ['a size that is not a number', 'this.scale = "big"'],
    ['two numbers for a place', 'this.position = [1, 2]'],
    ['words for a switch', 'this.visible = "no"'],
    ['a look a light does not have', 'Sun.scale = 2'],
    ['code it cannot read', 'const f = () => { x?.y(); }; f`a`;'],
    ['nothing at all', ''],
  ])('%s', (_what, line) => {
    // The good line first: had half of it been kept, the ball would grow.
    const root = scene(`${ball(`on_click() {\n${line ? 'this.scale = 5\n' : ''}${line}\n }`)}\nobject "Box" { geometry: "cube"\n color: "#0f0" }\nlight "Sun" { type: "point" }`);
    expect(after(root, 'Ball', ['Ball', 'click'])).toEqual(after(root, 'Ball'));
    expect(reactingKey(root, keyOf(root, 'Ball')!, 'click')).toBeNull();
    expect(find(root, 'Ball').whenThenLeftOut).toEqual(['click']);
  });

  it('one bad reaction does not take the good ones with it', () => {
    const root = scene(ball('on_click() { boom() }\n on_hover_enter() { this.scale = 2 }\n on_hover_exit() { this.scale = 1 }'));
    expect(after(root, 'Ball', ['Ball', 'hover_enter']).scale).toEqual([2, 2, 2]);
    expect(after(root, 'Ball', ['Ball', 'hover_enter'], ['Ball', 'hover_exit']).scale).toEqual([1, 1, 1]);
    expect(find(root, 'Ball').whenThenLeftOut).toEqual(['click']);
  });

  it('very long and very deep ones are left out, quickly', () => {
    const long = scene(ball(`on_click() {\n${'this.scale = 2\n'.repeat(500)}}`));
    expect(find(long, 'Ball').whenThenLeftOut).toEqual(['click']);
    const deep = scene(ball(`on_click() { this.scale = ${'this.scale == 1 ? 2 : '.repeat(60)}3 }`));
    expect(find(deep, 'Ball').whenThenLeftOut).toEqual(['click']);
  });

  it('a stranger\'s hand-made scene data is checked again when it runs', () => {
    const root = scene(ball('on_click() { this.color = "#00f" }'));
    const bad = JSON.parse(JSON.stringify(root)) as SceneIRNode;
    const target = find(bad, 'Ball').whenThen![0].then[0] as any;
    for (const change of [{ look: '__proto__' }, { look: 'textures' }, { to: { is: 'https://example.com/a.png' } }, { of: 'nobody' }]) {
      const was = { ...target };
      Object.assign(target, change);
      expect(applySceneReaction(bad, {}, keyOf(bad, 'Ball')!, 'click')).toEqual({});
      Object.assign(target, was);
    }
  });
});
