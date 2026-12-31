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

describe('a thing remembers from one click to the next', () => {
  const lamp = (steps: string, state = 'on: false', more = '') =>
    `object "Lamp" {\n geometry: "cube"\n state { ${state} }\n on_click() {\n${steps}\n }\n${more}\n}`;
  const click: [string, 'click'] = ['Lamp', 'click'];
  const sizes = (root: SceneIRNode, times: number, id = 'Lamp') =>
    Array.from({ length: times }, (_, n) => (after(root, id, ...Array(n + 1).fill(click)).scale as number[] | undefined)?.[0]);

  it.each([
    ['state.on = !state.on\n this.scale = state.on ? 2 : 1'],
    ['this.state.on = !this.state.on\n if (this.state.on) { this.scale = 2 } else { this.scale = 1 }'],
    ['Lamp.state.on = Lamp.state.on == false\n if (!state.on) { this.scale = 1 } else { this.scale = 2 }'],
    ['state.on = state.on ? false : true\n if (state.on != true) { this.scale = 1 } else { this.scale = 2 }'],
    ['if (state.on) { state.on = false\n this.scale = 1 } else { state.on = true\n this.scale = 2 }'],
  ])('on, and off again: %s', (steps) => {
    const root = scene(lamp(steps));
    expect(sizes(root, 4)).toEqual([2, 1, 2, 1]);
    expect(find(root, 'Lamp').whenThenLeftOut).toBeUndefined();
    // What is remembered is nothing to see.
    expect(Object.keys(after(root, 'Lamp', click)).filter((key) => key.startsWith('state'))).toEqual([]);
  });

  it('goes the other way when it begins the other way', () => {
    expect(sizes(scene(lamp('state.on = !state.on\n this.scale = state.on ? 2 : 1', 'on: true')), 2)).toEqual([1, 2]);
  });

  it('words and numbers too, exactly as they are said', () => {
    const steps = 'if (state.step == "one") { state.step = "Two"\n this.scale = 2 } else if (state.step == "Two") { state.step = "two"\n this.scale = 3 } else { state.step = "one"\n this.scale = 4 }';
    expect(sizes(scene(lamp(steps, 'step: "one"')), 4)).toEqual([2, 3, 4, 2]);
    expect(sizes(scene(lamp('this.scale = state.n == 3 ? 5 : 6\n state.n = 4', 'n: 3')), 2)).toEqual([5, 6]);
  });

  it('asks once, before either way', () => {
    expect(sizes(scene(lamp('if (state.on) { this.scale = 1 } else { state.on = true\n this.scale = 2 }')), 2)).toEqual([2, 1]);
  });

  it('and, or, and not', () => {
    for (const a of [true, false])
      for (const b of [true, false]) {
        const is = (test: string) => sizes(scene(lamp(`if (${test}) { this.scale = 2 } else { this.scale = 1 }`, `a: ${a}, b: ${b}`)), 1)[0] === 2;
        expect([is('state.a && state.b'), is('state.a || state.b'), is('!(state.a && !state.b)'), is('!(state.a || state.b) || state.a == state.b')], `${a} ${b}`)
          // The last asks whether two are the same, which is no question it knows.
          .toEqual([a && b, a || b, !(a && !b), false]);
      }
  });

  it('that of another thing, and that of the scene', () => {
    const root = scene(`state { day: true }
      ${lamp('state.day = !state.day\n Sign.state.lit = true')}
      object "Sign" { geometry: "cube"\n state { lit: false }\n on_click() { this.scale = state.day ? 2 : 3\n this.color = state.lit ? "#f00" : "#00f" } }`);
    const sign: [string, 'click'] = ['Sign', 'click'];
    expect(after(root, 'Sign', sign)).toMatchObject({ scale: [2, 2, 2], color: '#00f' });
    expect(after(root, 'Sign', click, sign)).toMatchObject({ scale: [3, 3, 3], color: '#f00' });
  });

  it('its own comes before the one of the scene', () => {
    const root = scene(`state { on: true }\n${lamp('state.on = !state.on\n this.scale = state.on ? 2 : 1')}
      object "Other" { geometry: "cube"\n on_click() { this.scale = state.on ? 5 : 6 } }`);
    expect(after(root, 'Lamp', click).scale).toEqual([2, 2, 2]);
    expect(after(root, 'Other', click, ['Other', 'click']).scale).toEqual([5, 5, 5]);
  });

  it('each made with a template for itself, from where it says', () => {
    const root = scene(`template "L" { geometry: "cube"\n state { on: false, size: 1 }\n on_click() { state.on = !state.on\n this.scale = state.on ? 2 : 1 } }
      object "A" using "L" {}\n object "B" using "L" { state { on: true } }`);
    expect(after(root, 'A', ['A', 'click'], ['B', 'click']).scale).toEqual([2, 2, 2]);
    expect(after(root, 'B', ['A', 'click'], ['B', 'click']).scale).toEqual([1, 1, 1]);
  });

  it.each([
    ['nothing by that name is remembered', 'state.off = true\n this.scale = 2'],
    ['a yes or no would become a word', 'state.on = "yes"\n this.scale = 2'],
    ['a yes or no is compared with a word', 'this.scale = state.on == "yes" ? 2 : 3'],
    ['a number is asked for a yes or no', 'if (state.n) { this.scale = 2 }'],
    ['a sum', 'state.n = state.n + 1\n this.scale = 2'],
    ['counting up', 'state.n += 1\n this.scale = 2'],
    ['a list', 'state.l = [1]\n this.scale = 2'],
    ['a name every object has', 'state.constructor = "x"\n this.scale = 2'],
    ['one bad line in an if', 'if (state.on) { this.scale = 2 } else { boom() }'],
    ['a thing that is not there, in an if', 'if (state.on) { Nobody.scale = 2 } else { this.scale = 2 }'],
    ['a size asked for a yes or no', 'if (this.scale) { this.color = "#f00" }'],
    ['an empty if', 'if (state.on) { }'],
    ['it is remembered, and nobody asks', 'state.on = true'],
    ['only it asks, and nothing is seen', 'state.on = !state.on'],
    ['more than anyone writes', `if (${'state.on || '.repeat(11)}state.on) {\n${'this.scale = 2\n'.repeat(40)}}`],
  ])('leaves out, and says so: %s', (_what, steps) => {
    const root = scene(lamp(steps, 'on: false, n: 1, l: [1]'));
    expect(find(root, 'Lamp').whenThen).toBeUndefined();
    expect(find(root, 'Lamp').whenThenLeftOut).toEqual(['click']);
    expect(find(root, 'Lamp').remembers).toBeUndefined();
  });

  it('a few words that come to billions of choices are left out at once', () => {
    const test = `(${Array(12).fill('state.on').join(' || ')})`;
    const choice = Array.from({ length: 11 }).reduce<string>((inner) => `${test} ? (${inner}) : 1`, '2');
    const fork = Array.from({ length: 11 }).reduce<string>((inner) => `if (${test}) { ${inner} }`, 'this.scale = 2');
    const began = performance.now();
    for (const steps of [`this.scale = ${choice}`, fork]) {
      expect(find(scene(lamp(steps)), 'Lamp').whenThenLeftOut).toEqual(['click']);
    }
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it('carries only what is asked about', () => {
    const root = scene(`state { day: true, score: 3 }\n${lamp('state.on = !state.on\n state.idle = "x"\n this.scale = state.on ? 2 : 1', 'on: false, idle: "", never: 2')}`);
    expect(find(root, 'Lamp').remembers).toEqual({ on: false, idle: '' });
    expect(root.remembers).toBeUndefined();
  });

  it('an animation can wait for the second click', () => {
    const root = scene(lamp('if (state.on) { animate "Lamp" { animation: "up" } }\n state.on = true', 'on: false', 'animation "up" { property: "position.y" from: 0 to: 1 duration: 1 }'));
    const plays = (n: number) => {
      let changes: SceneChanges = {};
      for (let i = 0; i < n; i++) changes = applySceneReaction(root, changes, keyOf(root, 'Lamp')!, 'click');
      return find(sceneWithChanges(root, changes), 'Lamp').plays?.length ?? 0;
    };
    expect([plays(1), plays(2), plays(3)]).toEqual([0, 1, 2]);
    expect(find(root, 'Lamp').animationsLeftOut).toBeUndefined();
  });

  it('hand-made data cannot reach what every object has', () => {
    const root = JSON.parse(JSON.stringify(scene(lamp('state.on = !state.on\n this.scale = state.on ? 2 : 1')))) as SceneIRNode;
    const step = find(root, 'Lamp').whenThen![0].then[0] as any;
    for (const look of ['state.__proto__', 'state.constructor', 'state.', 'state.on.x']) {
      step.look = look;
      expect(applySceneReaction(root, {}, keyOf(root, 'Lamp')!, 'click')).toEqual({});
    }
  });
});
