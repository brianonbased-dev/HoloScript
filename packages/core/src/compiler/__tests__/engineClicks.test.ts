/**
 * What a click, or pointing, does in the Unity and Godot files we write. Each file is run with
 * stand-ins for the engine (helpers/engineStandIns.ts): the pointer goes to a place, what is drawn
 * there is found by the file's own code, and what changes has to be what Studio changes. The
 * engines themselves are not here.
 */
import { describe, expect, it, vi } from 'vitest';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { applySceneReaction, sceneWithChanges, type SceneChanges } from '../SceneReactions';
import { engines, near, scene, turned } from './helpers/engineScenes';

vi.mock('../identity/AgentRBAC', async (real) => ({
  ...(await real<object>()),
  getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
}));

const RED = [0.8, 0.2, 0.2, 1];
const BLUE = [0.133, 0.333, 0.8, 1];
const FAR: [number, number] = [40, 40];

describe.each(Object.entries(engines))('a click in %s', (_, { compiler, play }) => {
  const write = (body: string) => compiler().compile(scene(body), 'test');
  const run = (body: string) => play(write(body));
  const warnings = (code: string) => code.match(/WARNING: .*/g) ?? [];

  it('writes nothing new for a scene without clicks', () => {
    const plain = 'object "Box" { geometry: "cube" }';
    const same = compiler();
    expect(
      same.compile(scene(`object "Box" { geometry: "cube" on_click() { this.scale = 2 } }`), 'test')
    ).toMatch(/holo_?when/i);
    expect(same.compile(scene(plain), 'test')).toBe(write(plain));
    expect(write(plain)).not.toMatch(
      /holo_?(when|answer|at|touch|look)|raycast|_input|=== Clicks/i
    );
  });

  it('turns a thing blue and back, and only that thing', () => {
    const film = run(`object "Box" { geometry: "sphere" color: "#CC3333"
        on_click() { this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333" } }
      object "Other" { geometry: "cube" color: "#cc3333" position: [3, 0, 0] }`);
    near(film.color(), RED);
    film.click([3, 0]);
    film.click(FAR);
    near(film.color(), RED);
    film.click([0, 0]);
    near(film.color(), BLUE);
    near(film.color('Other'), RED);
    film.click([0, 0]);
    near(film.color(), RED);
  });

  it('does not take a click beside a round thing, in the corner of its box', () => {
    const film = run('object "Box" { geometry: "sphere" on_click() { this.scale = 2 } }');
    film.click([0.45, 0.45]);
    near(film.size(), [1, 1, 1]);
    film.click([0.3, 0.3]);
    near(film.size(), [2, 2, 2]);
    // It is where it now is, and as large.
    film.click([0.6, 0.6]);
    near(film.size(), [2, 2, 2]);
  });

  it('finds a thing where it has gone', () => {
    const film = run(
      'object "Box" { geometry: "cube" on_click() { this.position = this.position == [0, 0, 0] ? [5, 0, 0] : [0, 0, 0] } }'
    );
    film.click([0, 0]);
    near(film.place(), [5, 0, 0]);
    film.click([0, 0]);
    near(film.place(), [5, 0, 0]);
    film.click([5, 0]);
    near(film.place(), [0, 0, 0]);
  });

  it('a thing in front hides the one behind it, and one that is hidden does not', () => {
    const wall = (more: string) => `object "Box" { geometry: "cube" on_click() { this.scale = 2 } }
      object "Wall" { geometry: "cube" position: [0, 0, 3] ${more} }`;
    const film = run(wall(''));
    film.click([0, 0]);
    near(film.size(), [1, 1, 1]);
    const open = run(wall('visible: false'));
    open.click([0, 0]);
    near(open.size(), [2, 2, 2]);
  });

  it('a click goes through a place that only notices who walks in', () => {
    const film = run(`object "Box" { geometry: "cube" on_click() { this.scale = 2 } }
      zone "Yard" { shape: "box" size: [4, 4, 4] position: [0, 0, 1] }`);
    film.click([0, 0]);
    near(film.size(), [2, 2, 2]);
  });

  it('writing can be clicked', () => {
    const film =
      run(`object "Box" { geometry: "text" text: "Hi" color: "#cc3333" on_click() { this.color = "#2255cc" Lamp.scale = 2 } }
      object "Lamp" { geometry: "cube" position: [9, 0, 0] }`);
    film.click([0, 0]);
    near(film.size('Lamp'), [2, 2, 2]);
  });

  it('a click on a part is one on the thing, unless the part has its own', () => {
    const body = (
      more: string
    ) => `object "Box" { geometry: "cube" on_click() { this.color = "#2255cc" } color: "#cc3333"
      object "Knob" { geometry: "sphere" position: [2, 0, 0] ${more} } }`;
    const film = run(body(''));
    film.click([2, 0]);
    near(film.color(), BLUE);
    const own = run(body('on_click() { this.scale = 3 }'));
    own.click([2, 0]);
    near(own.color(), RED);
    near(own.size('Knob'), [3, 3, 3]);
    // One that only answers pointing leaves the click to the thing it is in.
    const points = run(body('on_hover_enter() { this.scale = 3 }'));
    points.click([2, 0]);
    near(points.color(), BLUE);
  });

  it.each(['cylinder', 'cone', 'capsule', 'pyramid', 'torus', 'plane'])('finds a %s', (shape) => {
    const film =
      run(`object "Box" { geometry: "${shape}" ${shape === 'plane' ? '' : 'rotation: [20, 0, 0]'} position: [1, 1, 0] on_click() { Lamp.visible = false } }
      object "Lamp" { geometry: "cube" position: [9, 0, 0] }`);
    film.click([1 + (shape === 'torus' ? 0.5 : 0), 1]);
    expect(film.seen('Lamp')).toBe(false);
  });

  it('starts an animation of another thing by its name', () => {
    const film =
      run(`object "Button" { geometry: "cube" position: [4, 0, 0] on_click() { animate "Box" { animation: "open" } } }
      object "Box" { geometry: "cube" animation "open" { property: "position.y" from: 0 to: 3 duration: 1000 } }`);
    film.wait(2);
    near(film.place(), [0, 0, 0]);
    film.click([4, 0]);
    film.wait(0.5);
    near(film.place(), [0, 1.5, 0], 1);
    film.wait(1);
    near(film.place(), [0, 3, 0]);
    film.click([4, 0]);
    film.wait(0.5);
    near(film.place(), [0, 1.5, 0], 1);
  });

  it('starts again an animation that also begins by itself, once', () => {
    const film =
      run(`object "Box" { geometry: "cube" on_click() { animate "Box" { animation: "rise" } }
      animation "rise" { property: "position.x" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true } }`);
    film.wait(3);
    near(film.place(), [2, 0, 0]);
    film.click([2, 0]);
    film.wait(0.5);
    near(film.place(), [1, 0, 0], 1);
    film.wait(3);
    near(film.place(), [2, 0, 0]);
  });

  it('begins a motion, and stops it where the thing was put', () => {
    const film = run(
      `object "Box" { geometry: "cube" rotation: [0, 30, 0] on_click() { this.animate = this.animate == "spin" ? "none" : "spin" } }`
    );
    film.wait(1);
    turned(film.turn(), [0, 30, 0]);
    film.click([0, 0]);
    film.wait(Math.PI / 4);
    turned(film.turn(), [0, 120, 0]);
    film.click([0, 0]);
    film.wait(1);
    turned(film.turn(), [0, 30, 0]);
  });

  it('a motion that goes on already does not begin again', () => {
    const film = run(
      `object "Box" { geometry: "cube" animate: "spin" on_click() { this.animate = "spin" } }`
    );
    film.wait(Math.PI / 4);
    turned(film.turn(), [0, 90, 0]);
    film.click([0, 0]);
    film.wait(Math.PI / 8);
    turned(film.turn(), [0, 135, 0]);
  });

  it('puts, turns, sizes, hides and shows', () => {
    const film = run(`object "Box" { geometry: "cube" on_click() {
        Other.position = [1, 2, 3]
        Other.rotation = [30, 40, 50]
        Other.scale = [2, 3, 4]
        Lamp.visible = true } }
      object "Other" { geometry: "cube" position: [9, 9, 0] }
      object "Lamp" { geometry: "cube" position: [9, 0, 0] visible: false }`);
    expect(film.seen('Lamp')).toBe(false);
    film.click([0, 0]);
    near(film.place('Other'), [1, 2, 3]);
    turned(film.turn('Other'), [30, 40, 50]);
    near(film.size('Other'), [2, 3, 4]);
    expect(film.seen('Lamp')).toBe(true);
  });

  it('a colour leaves alone how much is seen, and that leaves alone the colour', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#cc3333" opacity: 0.4
      on_click() { this.color = "#2255cc" } on_hover_enter() { this.opacity = 0.7 } }`);
    film.point([0, 0]);
    near(film.color(), [...RED.slice(0, 3), 0.7]);
    film.click([0, 0]);
    near(film.color(), [...BLUE.slice(0, 3), 0.7]);
    expect(film.seeThrough()).toBe(true);
  });

  it('a solid thing can become glass', () => {
    const film = run(
      'object "Box" { geometry: "cube" color: "#cc3333" on_click() { this.opacity = 0.5 } }'
    );
    film.click([0, 0]);
    near(film.color(), [...RED.slice(0, 3), 0.5]);
    expect(film.seeThrough()).toBe(true);
  });

  it('a glow keeps its strength, and a strength its glow', () => {
    const film = run(`object "Box" { geometry: "cube" emissive: "#ff0000" emissiveIntensity: 2
      on_click() { this.emissive = "#00ff00" } on_hover_enter() { this.emissiveIntensity = 3 } }`);
    near(film.glow(), [2, 0, 0]);
    film.point([0, 0]);
    near(film.glow(), [3, 0, 0]);
    film.click([0, 0]);
    near(film.glow(), [0, 3, 0]);
  });

  it('is one press of the first button', () => {
    const film = run(
      'object "Box" { geometry: "cube" on_click() { this.scale = this.scale == 1 ? 2 : 3 } }'
    );
    film.otherwise([0, 0]);
    near(film.size(), [1, 1, 1]);
    film.click([0, 0]);
    film.otherwise([0, 0]);
    film.wait(1);
    near(film.size(), [2, 2, 2]);
  });

  it('of three in a line the one in front, however they are written', () => {
    const box = (name: string, z: number) =>
      `object "${name}" { geometry: "cube" position: [0, 0, ${z}] on_click() { this.scale = 0.5 } }`;
    const film = run(`${box('Far', -3)} ${box('Near', 3)} ${box('Middle', 0)}`);
    film.click([0, 0]);
    expect(['Far', 'Middle', 'Near'].map((name) => film.size(name)[0])).toEqual([1, 1, 0.5]);
  });

  it('a motion goes on for as long as nobody stops it', () => {
    const film = run('object "Box" { geometry: "cube" on_click() { this.animate = "spin" } }');
    film.click([0, 0]);
    film.wait(Math.PI * 1.25);
    turned(film.turn(), [0, 90, 0]);
  });

  it('a click can make a solid thing flicker', () => {
    const film = run(
      'object "Box" { geometry: "cube" color: "#cc3333" on_click() { this.animate = "flicker" } }'
    );
    film.click([0, 0]);
    expect(film.seeThrough()).toBe(true);
    const seen = Array.from({ length: 40 }, () => (film.wait(0.1), film.color()[3]));
    expect(Math.min(...seen)).toBeLessThan(0.95);
  });

  it('knows that a thing is hidden at first', () => {
    const film =
      run(`object "Box" { geometry: "cube" on_click() { Lamp.visible = Lamp.visible == false ? true : false } }
      object "Lamp" { geometry: "cube" position: [9, 0, 0] visible: false }`);
    film.click([0, 0]);
    expect(film.seen('Lamp')).toBe(true);
    film.click([0, 0]);
    expect(film.seen('Lamp')).toBe(false);
  });

  it('a capsule that is given another size has it once', () => {
    const film = run(
      'object "Box" { geometry: "capsule" scale: [2, 6, 2] on_click() { this.scale = [2, 8, 2] } }'
    );
    near(film.size(), [2, 6, 2]);
    film.click([0, 0]);
    near(film.size(), [2, 8, 2]);
  });

  it('answers being pointed at, and the pointer going away, once each', () => {
    const film =
      run(`object "Box" { geometry: "cube" on_hover_enter() { this.scale = this.scale == 1 ? 1.5 : 9 } on_hover_exit() { this.scale = 1 } }
      object "Other" { geometry: "cube" position: [4, 0, 0] on_hover_enter() { Box.position = [0, 0.1, 0] } }`);
    film.point([0, 0]);
    film.point([0.1, 0]);
    near(film.size(), [1.5, 1.5, 1.5]);
    film.point([4, 0]);
    near(film.size(), [1, 1, 1]);
    near(film.place(), [0, 0.1, 0]);
    film.point([0, 0]);
    near(film.size(), [1.5, 1.5, 1.5]);
    film.point(null);
    near(film.size(), [1, 1, 1]);
  });

  it('leaves the one thing before it is over the next', () => {
    const film = run(`object "Box" { geometry: "cube" on_hover_exit() { Mark.scale = 2 } }
      object "Other" { geometry: "cube" position: [4, 0, 0] on_hover_enter() { Mark.scale = 3 } }
      object "Mark" { geometry: "cube" position: [9, 9, 0] }`);
    film.point([0, 0]);
    film.point([4, 0]);
    near(film.size('Mark'), [3, 3, 3]);
  });

  it('a later line knows what an earlier one did', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#cc3333" on_click() {
      this.color = "#2255cc"
      this.scale = this.color != "#2255cc" ? 5 : 2 } }`);
    film.click([0, 0]);
    near(film.size(), [2, 2, 2]);
  });

  it('goes through more than two', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#ff0000" on_click() {
      this.color = this.color == "#f00" ? "#0f0" : this.color == "#0f0" ? "#00f" : "#f00" } }`);
    for (const wanted of [
      [0, 1, 0, 1],
      [0, 0, 1, 1],
      [1, 0, 0, 1],
    ]) {
      film.click([0, 0]);
      near(film.color(), wanted);
    }
  });

  it('a switch: each thing remembers for itself', () => {
    const lamp = (
      name: string,
      x: number,
      on: boolean
    ) => `object "${name}" { geometry: "cube" position: [${x}, 0, 0]
      state { on: ${on} } on_click() { state.on = !state.on
        if (state.on) { this.scale = 2 } else { this.scale = 1 } } }`;
    const film = run(`${lamp('Box', 0, false)} ${lamp('Other', 5, true)}`);
    film.click([0, 0]);
    film.click([5, 0]);
    near(film.size(), [2, 2, 2]);
    near(film.size('Other'), [1, 1, 1]);
    film.click([0, 0]);
    near(film.size(), [1, 1, 1]);
  });

  it('writes no empty way, and nothing that nobody asks about', () => {
    const code = write(
      `object "Box" { geometry: "cube" state { on: false, idle: "" } on_click() {
      if (state.on) { state.idle = "x" } else { state.idle = "y"
        this.scale = 2 } } }`
    );
    expect(code).not.toContain('idle');
    const only =
      write(`object "Box" { geometry: "cube" state { b: true, on: false, idle: "" } on_click() {
      this.scale = 2
      if (state.b) { state.on = true }
      if (state.on) { state.idle = "x" } } }`);
    expect(only).toBe(write(`object "Box" { geometry: "cube" on_click() { this.scale = 2 } }`));
    play(code).click([0, 0]);
    expect(code).not.toMatch(/:\n\s*(else:|\))/);
  });

  it('an animation that began by itself begins again, in an if', () => {
    const film = run(`object "Box" { geometry: "cube" state { on: true }
      animation "up" { property: "position.y" from: 0 to: 3 duration: 1 autoplay: true }
      on_click() { if (state.on) { animate "Box" { animation: "up" } } } }`);
    film.wait(2);
    near(film.place(), [0, 3, 0]);
    film.click([0, 3]);
    film.wait(0.5);
    near(film.place(), [0, 1.5, 0], 1);
  });

  it('a word for a movement, in an if', () => {
    const film = run(`object "Box" { geometry: "cube" state { on: false } on_click() {
      state.on = !state.on
      if (state.on) { this.animate = "spin" } else { this.animate = "none" } } }`);
    film.wait(0.4);
    turned(film.turn(), [0, 0, 0]);
    film.click([0, 0]);
    film.wait(0.4);
    expect(() => turned(film.turn(), [0, 0, 0])).toThrow();
  });

  it('its own memory comes before the one of the scene', () => {
    const film = run(`state { on: true }
      object "Box" { geometry: "cube" state { on: false } on_click() { state.on = !state.on
        this.scale = state.on ? 2 : 1 } }
      object "Other" { geometry: "cube" position: [5, 0, 0] on_click() {
        this.scale = state.on ? 1.2 : 1.4 } }`);
    film.click([0, 0]);
    near(film.size(), [2, 2, 2]);
    film.click([5, 0]);
    near(film.size('Other'), [1.2, 1.2, 1.2]);
  });

  it('an animation that waits for the second click', () => {
    const film = run(`object "Box" { geometry: "cube" state { on: false }
      animation "up" { property: "position.y" from: 0 to: 3 duration: 1 }
      on_click() { if (state.on) { animate "Box" { animation: "up" } }
        state.on = true } }`);
    film.click([0, 0]);
    film.wait(2);
    near(film.place(), [0, 0, 0]);
    film.click([0, 0]);
    film.wait(2);
    near(film.place(), [0, 3, 0]);
  });

  it.each([
    ['only remembers', 'state.on = !state.on'],
    ['asks a size for a yes or no', 'if (this.scale) { this.color = "#f00" }'],
    ['turns a yes or no into a word', 'state.on = "yes"\n this.scale = state.on ? 2 : 1'],
  ])('names a click that %s', (_what, steps) => {
    const code = write(
      `object "Box" { geometry: "cube" state { on: false } on_click() { ${steps} } }`
    );
    expect(warnings(code)).toEqual([expect.stringContaining('"Box"')]);
  });

  it('does what Studio does, whatever the steps', () => {
    let seed = 7;
    const pick = <T>(...some: T[]): T => {
      seed = (seed * 48271) % 2147483647;
      return some[seed % some.length];
    };
    const names = ['Box', 'Other', 'Third'];
    const ask = (deep: number): string =>
      pick(
        () =>
          pick(
            'state.on',
            '!this.state.on',
            'state.day',
            'Other.state.on == true',
            'state.word != "a"'
          ),
        () =>
          pick('this.scale == 1', 'Box.color == "#f00"', 'Third.visible', 'Box.state.word == "b"'),
        () => (deep > 1 ? 'state.on' : `!(${ask(deep + 1)} ${pick('&&', '||')} ${ask(deep + 1)})`)
      )();
    const step = (deep: number): string =>
      pick(
        () => `${pick('this', ...names)}.scale = ${pick('1', '1.2', `${ask(1)} ? 1 : 0.8`)}`,
        () =>
          `${pick('this', ...names)}.color = ${pick('"#ff0000"', '"#00f"', `${ask(1)} ? "#0f0" : "#f00"`)}`,
        () => `Third.visible = ${pick('true', ask(1))}`,
        () =>
          `${pick('state.on', 'state.day', 'Other.state.on')} = ${pick('true', '!state.on', ask(1))}`,
        () =>
          `${pick('state.word', 'Box.state.word')} = ${pick('"a"', '"b"', `${ask(1)} ? "a" : "b"`)}`,
        () =>
          deep > 1
            ? 'state.on = !state.on'
            : `if (${ask(0)}) { ${steps(deep + 1)} }${pick('', ` else { ${steps(deep + 1)} }`)}`
      )();
    const steps = (deep: number): string =>
      Array.from({ length: pick(1, 2, 3) }, () => step(deep)).join('\n');
    let followed = 0;
    for (let round = 0; round < 60; round++) {
      const body = `state { day: ${pick(true, false)} } ${names
        .map(
          (name, i) => `object "${name}" { geometry: "cube" color: "#f00" position: [${i * 4}, 0, 0]
          state { on: ${pick(true, false)}, word: "${pick('a', 'b')}" } on_click() { ${steps(0)} } }`
        )
        .join('\n')}`;
      const film = run(body);
      const root = new SceneIRCompiler({}).compileComposition(scene(body));
      const at = names.map((name) => root.children!.findIndex(({ id }) => id === name));
      followed += at.filter((i) => root.children![i].whenThen).length;
      let changes: SceneChanges = {};
      for (let i = 0; i < 6; i++) {
        const which = pick(0, 1, 2);
        // What is hidden cannot be clicked. In Studio the window sees to that.
        if (sceneWithChanges(root, changes).children![at[which]].props.visible !== false)
          changes = applySceneReaction(root, changes, `${at[which]}`, 'click');
        film.click([which * 4, 0]);
        const now = sceneWithChanges(root, changes);
        names.forEach((name, n) => {
          const { scale, color, visible } = now.children![at[n]].props as {
            scale?: number[];
            color: string;
            visible?: boolean;
          };
          const said = `${body}\n${name}, click ${i}`;
          expect(film.seen(name), said).toBe(visible !== false);
          expect(film.size(name)[0], said).toBeCloseTo(scale?.[0] ?? 1, 4);
          const wanted = {
            '#f00': [1, 0, 0],
            '#ff0000': [1, 0, 0],
            '#0f0': [0, 1, 0],
            '#00f': [0, 0, 1],
          }[color]!;
          near(film.color(name).slice(0, 3), wanted);
        });
      }
    }
    expect(followed).toBeGreaterThan(150);
  });

  it('names what it leaves out, whole, and keeps the rest', () => {
    const code = write(`object "Box" { geometry: "cube" on_click() { this.scale = 2
        Ghost.scale = 3 } on_hover_enter() { this.scale = 4 } }
      object "Other" { geometry: "cube" position: [5, 0, 0] on_click() { play_sound("x") } }`);
    expect(warnings(code)).toEqual([
      'WARNING: what "Other" does on a click is not in this file',
      'WARNING: what "Box" does on a click is not in this file',
    ]);
    const film = play(code);
    film.click([0, 0]);
    near(film.size(), [4, 4, 4]);
  });

  it.each([
    [
      'a look that an animation changes',
      'object "Box" { geometry: "cube" animate: "bounce" on_click() { this.position = [1, 0, 0] } }',
    ],
    [
      'a speed',
      'object "Box" { geometry: "cube" animate: "spin" on_click() { this.animSpeed = 2 } }',
    ],
    [
      'an animation that is not there',
      'object "Box" { geometry: "cube" on_click() { animate "Box" { animation: "fly" } } }',
    ],
    [
      'a glow of writing',
      'object "Box" { geometry: "text" text: "Hi" on_click() { this.emissive = "#f00" } }',
    ],
  ])('leaves out %s', (__, body) => {
    const code = write(body);
    expect(warnings(code)).toEqual(['WARNING: what "Box" does on a click is not in this file']);
    expect(code).not.toMatch(/holo_?when/i);
  });

  it('a name cannot end the comment it is in', () => {
    const code = write(`object "Box\\nDanger()" { geometry: "cube" on_click() { boom() } }`);
    expect(code).not.toMatch(/^\s*Danger\(\)/m);
  });
});

it('a Unity thing with a `size` keeps it when its scale changes', () => {
  const film = engines.Unity.play(
    engines.Unity.compiler().compile(
      scene('object "Box" { geometry: "cube" size: [2, 4, 6] on_click() { this.scale = 2 } }'),
      'test'
    )
  );
  film.click([0, 0]);
  near(film.size(), [4, 8, 12]);
});

it('a Unity zone is as large as it says, in words that C# knows', () => {
  const code = engines.Unity.compiler().compile(
    scene('zone "Yard" { shape: "box" size: [4, 5, 6] }'),
    'test'
  );
  expect(code).not.toMatch(/ == .*;/);
  near(engines.Unity.play(code).size('Yard'), [4, 5, 6]);
});
