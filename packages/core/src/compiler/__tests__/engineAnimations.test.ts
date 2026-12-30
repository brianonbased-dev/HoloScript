/**
 * What moves in the Unity and Godot files we write. Each file is run, line by line, with stand-ins
 * for what the engine gives it (helpers/engineStandIns.ts), and what is where at a moment has to be
 * what docs/guides/animations.md says. The engines themselves are not here.
 */
import { describe, expect, it, vi } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { GodotCompiler } from '../GodotCompiler';
import { UnityCompiler } from '../UnityCompiler';
import { quaternionOf } from '../SceneClips';
import { placeOf, playGodot, playUnity, turnOf } from './helpers/engineStandIns';

vi.mock('../identity/AgentRBAC', async (real) => ({
  ...(await real<object>()),
  getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
}));

const scene = (body: string): HoloComposition => {
  const { ast, errors } = parseHolo(`composition "S" { ${body} }`);
  expect(errors).toEqual([]);
  return ast as HoloComposition;
};

interface Seen {
  wait(seconds: number): void;
  start(clip: string): void;
  place(name?: string): number[];
  /** The game puts it somewhere itself. */
  put(place: number[]): void;
  turn(name?: string): number[];
  size(name?: string): number[];
  /** Red, green, blue and how much is seen. */
  color(name?: string): number[];
  glow(name?: string): number[];
  /** Whether it is drawn as something one can see through. */
  seeThrough(name?: string): boolean;
}
const rgba = ({ r, g, b, a }: { r: number; g: number; b: number; a: number }) => [r, g, b, a];

const engines = {
  Unity: {
    compiler: () => new UnityCompiler(),
    play(code: string): Seen {
      const { thing, ...rest } = playUnity(code);
      const paint = (name: string) => thing(name).parts.Renderer.material;
      return {
        ...rest,
        place: (name = 'Box') => placeOf(thing(name).transform.localPosition),
        put([x, y, z]) {
          thing('Box').transform.localPosition = { x, y, z };
        },
        turn: (name = 'Box') => turnOf(thing(name).transform.localRotation),
        size: (name = 'Box') => placeOf(thing(name).transform.localScale),
        color: (name = 'Box') => rgba(paint(name)._color),
        glow(name = 'Box') {
          expect([...paint(name).words]).toContain('_EMISSION');
          return rgba(paint(name).set._EmissionColor).slice(0, 3);
        },
        seeThrough: (name = 'Box') => paint(name).set._ZWrite === 0,
      };
    },
  },
  Godot: {
    compiler: () => new GodotCompiler(),
    play(code: string): Seen {
      const { thing, ...rest } = playGodot(code);
      const paint = (name: string) => thing(name).material_override;
      return {
        ...rest,
        place: (name = 'Box') => placeOf(thing(name).position),
        put([x, y, z]) {
          thing('Box').position = { x, y, z };
        },
        turn: (name = 'Box') => turnOf(thing(name).quaternion ?? { x: 0, y: 0, z: 0, w: 1 }),
        size: (name = 'Box') => placeOf(thing(name).scale),
        color: (name = 'Box') => rgba(paint(name).albedo_color),
        glow(name = 'Box') {
          const { emission, emission_enabled, emission_energy_multiplier } = paint(name);
          expect(emission_enabled).toBe(true);
          return rgba(emission)
            .slice(0, 3)
            .map((n) => n * emission_energy_multiplier);
        },
        seeThrough: (name = 'Box') => paint(name).transparency === 1,
      };
    },
  },
};
const near = (found: number[], wanted: number[], by = 2) => {
  expect(found).toHaveLength(wanted.length);
  wanted.forEach((n, i) => expect(found[i], `${found} for ${wanted}`).toBeCloseTo(n, by));
};
/** How far the turn `found` is from these degrees. */
const turned = (found: number[], degrees: number[]) => {
  const dot = quaternionOf(degrees).reduce((sum, n, i) => sum + n * found[i], 0);
  expect((Math.acos(Math.min(1, Math.abs(dot))) * 360) / Math.PI).toBeLessThan(1);
};

describe.each(Object.entries(engines))('what moves in %s', (_, { compiler, play }) => {
  const write = (body: string) => compiler().compile(scene(body), 'test');
  const run = (body: string) => play(write(body));

  it('writes nothing new for a scene where nothing moves', () => {
    expect(write('object "Box" { geometry: "cube" }')).not.toMatch(/holo_?(move|clip)/i);
    // Nor for one after a scene where something did.
    const same = compiler();
    expect(same.compile(scene('object "Box" { animate: "spin" }'), 'test')).toMatch(/holo_?move/i);
    expect(same.compile(scene('object "Box" { geometry: "cube" }'), 'test')).not.toMatch(
      /holo_?(move|clip)/i
    );
  });

  it('goes there and back for ever, from the first moment', () => {
    const film = run(`object "Box" { geometry: "cube" position: [1, 5, 2] animation "bob" {
      property: "position.y" from: 1 to: 3 duration: 2000 loop: infinite } }`);
    near(film.place(), [1, 1, 2]);
    film.wait(1);
    near(film.place(), [1, 2, 2]);
    film.wait(1.5);
    near(film.place(), [1, 2.5, 2]);
    film.wait(4);
    near(film.place(), [1, 2.5, 2]);
  });

  it('does a thing once and stays there', () => {
    const film = run(`object "Box" { geometry: "cube" animation "rise" {
      property: "position.y" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true easing: "ease-in-quad" } }`);
    film.wait(0.5);
    near(film.place(), [0, 0.5, 0], 1);
    film.wait(5);
    near(film.place(), [0, 2, 0]);
  });

  it('gives each thing its own time, and what it does once does not come back', () => {
    const film = run(`
      object "Box" { geometry: "cube"
        animation "a" { property: "position.y" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true }
        animation "b" { property: "scale" from: 1 to: 2 duration: 700 loop: infinite yoyo: false } }
      object "Other" { geometry: "cube"
        animation "c" { property: "position.x" from: 0 to: 1 duration: 1100 loop: infinite yoyo: false } }`);
    film.wait(7.35);
    near(film.place(), [0, 2, 0]);
    near(film.size(), [1.5, 1.5, 1.5], 1);
    near(film.place('Other'), [0.68, 0, 0], 1);
  });

  it('does what changes the same about a thing in one clip', () => {
    const film = run(`object "Box" { geometry: "cube"
      animation "a" { property: "position.x" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true }
      animation "b" { property: "position.y" from: 0 to: 1 duration: 1000 loop: infinite yoyo: false } }`);
    film.wait(0.5);
    near(film.place(), [1, 0.5, 0], 1);
  });

  it.each([
    ['spin', [0, 90, 0], (film: Seen) => turned(film.turn(), [0, 90, 0])],
    ['sway', 0, (film: Seen) => expect(Math.abs(film.turn()[2])).toBeGreaterThan(0.01)],
  ])('knows the one word %s', (word, __, check) => {
    const film = run(`object "Box" { geometry: "cube" animate: "${word}" }`);
    film.wait(word === 'spin' ? Math.PI / 4 : Math.PI / 8);
    check(film);
  });

  it('turns on from how the thing is turned, about z, then y, then x', () => {
    const film = run(`object "Box" { geometry: "cube" rotation: [30, 40, 50] animation "a" {
      property: "rotation.y" from: 40 to: 100 duration: 1000 loop: 1 autoplay: true } }`);
    turned(film.turn(), [30, 40, 50]);
    film.wait(2);
    turned(film.turn(), [30, 100, 50]);
  });

  it('goes the long way round when that is what it says', () => {
    const film = run(`object "Box" { geometry: "cube" animation "a" {
      property: "rotation.y" from: 0 to: 360 duration: 4000 loop: infinite } }`);
    for (const degrees of [90, 180, 270, 360, 450]) {
      film.wait(1);
      turned(film.turn(), [0, degrees, 0]);
    }
  });

  it('grows from the size it has', () => {
    const film = run(`object "Box" { geometry: "cube" scale: [2, 4, 6] animation "a" {
      property: "scale.x" from: 2 to: 3 duration: 1000 loop: 1 autoplay: true } }`);
    near(film.size(), [2, 4, 6]);
    film.wait(1);
    near(film.size(), [3, 4, 6]);
  });

  it('a capsule that grows has its size on it, and not in its shape too', () => {
    const film = run(`object "Box" { geometry: "capsule" scale: [2, 6, 2] animation "a" {
      property: "scale.y" from: 6 to: 8 duration: 1000 loop: 1 autoplay: true } }`);
    near(film.size(), [2, 6, 2]);
  });

  it('moves a group with what is in it', () => {
    const film = run(`spatial_group "Tray" { position: [0, 1, 0] scale: 2
      animation: { property: "position.x" from: 0 to: 4 duration: 1000 loop: 1 autoplay: true }
      object "Box" { geometry: "cube" position: [1, 0, 0] } }`);
    film.wait(2);
    near(film.place('Tray'), [4, 1, 0]);
    near(film.place('Box'), [1, 0, 0]);
  });

  it('moves a part, and what comes from a template', () => {
    const film = run(`template "Bob" { geometry: "cube" animation "a" {
        property: "position.y" from: 1 to: 2 duration: 1000 loop: 1 autoplay: true } }
      object "Table" { geometry: "cube" object "Cup" { geometry: "sphere" animation "b" {
        property: "position.y" from: 3 to: 4 duration: 1000 loop: 1 autoplay: true } } }
      object "Box" using "Bob" { position: [7, 0, 0] }`);
    film.wait(1);
    near(film.place('Cup'), [0, 4, 0]);
    near(film.place('Box'), [7, 2, 0]);
  });

  it('changes colours as a screen has them', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#ff0000" animation "a" {
      property: "color" from: "#ff0000" to: "#808080" duration: 1000 loop: 1 autoplay: true } }`);
    near(film.color(), [1, 0, 0, 1]);
    expect(film.seeThrough()).toBe(false);
    film.wait(2);
    near(film.color(), [0.502, 0.502, 0.502, 1]);
  });

  it('fades, with the colour the thing has', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#ff0000" animation "a" {
      property: "opacity" from: 1 to: 0.2 duration: 1000 loop: 1 autoplay: true } }`);
    expect(film.seeThrough()).toBe(true);
    film.wait(0.5);
    near(film.color(), [1, 0, 0, 0.6]);
  });

  it('fades and changes colour at once', () => {
    const film = run(`object "Box" { geometry: "cube"
      animation "a" { property: "opacity" from: 1 to: 0 duration: 1000 loop: 1 autoplay: true }
      animation "b" { property: "color" from: "#ffffff" to: "#000000" duration: 1000 loop: 1 autoplay: true } }`);
    film.wait(3);
    near(film.color(), [0, 0, 0, 0]);
    expect(film.seeThrough()).toBe(true);
  });

  it('glows more and less', () => {
    const film = run(`object "Box" { geometry: "cube" emissive: "#00ff00" emissiveIntensity: 0.5
      animation "a" { property: "emissiveIntensity" from: 0.5 to: 3 duration: 1000 autoplay: false } }`);
    near(film.glow(), [0, 0.5, 0]);
    film.start('Box.a');
    film.wait(1);
    near(film.glow(), [0, 3, 0]);
  });

  it('is as see-through as the scene says until it fades', () => {
    const film = run(`object "Box" { geometry: "cube" opacity: 0.4
      animation "a" { property: "opacity" from: 0.4 to: 0 duration: 1000 autoplay: false } }`);
    near([film.color()[3]], [0.4]);
  });

  it('waits until it is started', () => {
    const film = run(`object "Box" { geometry: "cube" position: [0, 1, 0]
      animation "open" { property: "position.y" from: 2 to: 3 duration: 1000 autoplay: false } }`);
    film.wait(3);
    near(film.place(), [0, 1, 0]);
  });

  it('leaves a thing alone when it is over', () => {
    const film = run(`object "Box" { geometry: "cube" animation "a" {
      property: "position.y" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true } }`);
    film.wait(2);
    film.put([5, 5, 5]);
    film.wait(1);
    near(film.place(), [5, 5, 5]);
  });

  it('goes on glowing when its colour is started', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#ff0000" emissive: "#ffffff"
      animation "glow" { property: "emissiveIntensity" from: 0 to: 2 duration: 1000 loop: infinite }
      animation "paint" { property: "color" from: "#ff0000" to: "#0000ff" duration: 1000 autoplay: false } }`);
    film.start('Box.paint');
    film.wait(0.5);
    near(film.glow(), [1, 1, 1]);
  });

  it('waits until it is started, and starts again', () => {
    const film = run(`object "Box" { geometry: "cube" position: [0, 1, 0]
      animation "open" { property: "position.y" from: 1 to: 3 duration: 1000 autoplay: false }
      animation "close" { property: "position.y" from: 3 to: 1 duration: 1000 autoplay: false } }`);
    film.wait(3);
    near(film.place(), [0, 1, 0]);
    for (let i = 0; i < 2; i++) {
      film.start('Box.open');
      near(film.place(), [0, 1, 0]);
      film.wait(4);
      near(film.place(), [0, 3, 0]);
      film.start('Box.close');
      film.wait(0.5);
      near(film.place(), [0, 2, 0]);
      film.wait(4);
      near(film.place(), [0, 1, 0]);
    }
    film.start('Nobody.open');
  });

  it('what is started takes over what it changes, and nothing else, and of no other thing', () => {
    const film = run(`object "Box" { geometry: "cube" animate: "spin"
        animation "bob" { property: "position.y" from: 0 to: 1 duration: 1000 loop: infinite }
        animation "open" { property: "position.x" from: 0 to: 3 duration: 1000 autoplay: false } }
      object "Other" { geometry: "cube"
        animation "bob" { property: "position.y" from: 0 to: 1 duration: 1000 loop: infinite } }`);
    film.start('Box.open');
    film.wait(1.5);
    near(film.place(), [3, 0, 0]);
    near(film.place('Other'), [0, 0.5, 0]);
    expect(film.turn()[1]).toBeGreaterThan(0.5);
  });

  it('what fades and what changes colour take over from each other', () => {
    const film = run(`object "Box" { geometry: "cube" color: "#ff0000"
      animation "blink" { property: "opacity" from: 1 to: 0.5 duration: 1000 loop: infinite }
      animation "paint" { property: "color" from: "#ff0000" to: "#0000ff" duration: 1000 autoplay: false } }`);
    film.start('Box.paint');
    film.wait(1.5);
    near(film.color(), [0, 0, 1, 1]);
  });

  it('runs with a name that begins with a digit, any text, and a place that is none', () => {
    const film = run(`object "3D Box" { geometry: "cube" animation "a" {
        property: "position.y" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true } }
      object "Sign" { mesh: "text" type: "text" text: 'Say "hi"' position: "top-left" }`);
    film.wait(1);
    near(film.place('3D Box'), [0, 2, 0]);
  });

  it('stays still for whoever asked for that', () => {
    const film = run(`object "Box" { geometry: "cube" @motion_reduced
      animation "a" { property: "position.y" from: 0 to: 1 duration: 1000 loop: infinite } }`);
    film.wait(0.5);
    near(film.place(), [0, 0, 0]);
  });

  it('a thing that is moved does not also fall', () => {
    const falls = (more: string) => write(`object "Box" { geometry: "cube" @physics ${more} }`);
    const held = /isKinematic = true|freeze = true/;
    expect(falls('animate: "spin"')).toMatch(held);
    expect(falls('')).not.toMatch(held);
    expect(
      falls('animation "a" { property: "opacity" from: 1 to: 0 duration: 1000 autoplay: true }')
    ).not.toMatch(held);
  });

  it('moves writing and a model too, and an empty thing', () => {
    const move =
      'animation "a" { property: "position.y" from: 0 to: 2 duration: 1000 loop: 1 autoplay: true }';
    const film = run(`object "Sign" { mesh: "text" type: "text" text: "Hi" color: "#ff0000" ${move}
        animation "b" { property: "opacity" from: 1 to: 0 duration: 1000 loop: 1 autoplay: true } }
      object "Tree" { model: "tree.glb" ${move}
        animation "b" { property: "opacity" from: 1 to: 0 duration: 1000 loop: 1 autoplay: true } }
      object "Holder" { type: "group" ${move}
        animation "b" { property: "color" from: "#ff0000" to: "#00ff00" duration: 1000 loop: 1 autoplay: true } }`);
    film.wait(1);
    for (const name of ['Sign', 'Tree', 'Holder']) near(film.place(name), [0, 2, 0]);
  });

  it('writing changes its own colour', () => {
    const code = write(`object "Sign" { mesh: "text" type: "text" text: "Hi" color: "#ff0000"
      animation "b" { property: "opacity" from: 1 to: 0 duration: 1000 loop: 1 autoplay: true } }`);
    expect(code).toMatch(/SignTM\.color = new Color\(SignTM\.color\.r.*v\[0\]\)|"\.:modulate:a"/);
  });
});

const godot = (body: string) => new GodotCompiler().compile(scene(body), 'test');

it('a Godot capsule that grows has its size on it, and not in its shape too', () => {
  const { thing } = playGodot(
    godot(`object "Box" { geometry: "capsule" scale: [2, 6, 2] animation "a" {
      property: "scale.y" from: 6 to: 8 duration: 1000 loop: 1 autoplay: true } }`)
  );
  expect(thing('Box').mesh).toMatchObject({ radius: 0.5, height: 1 });
});

it('a thing one can bump into is in the Godot scene, and its body goes with it', () => {
  const code = godot('object "Box" { geometry: "cube" @collidable animate: "spin" }');
  const { thing } = playGodot(code);
  expect(thing('Box').inside.map((one: { kind: string }) => one.kind)).toContain('StaticBody3D');
});

it('a Unity thing that falls and can be picked up has one body', () => {
  const code = new UnityCompiler().compile(
    scene('object "Box" { geometry: "cube" @physics @grabbable(mass: 3) }'),
    'test'
  );
  expect(code.match(/AddComponent<Rigidbody>/g)).toHaveLength(1);
  expect(code).toContain('BoxRB.mass = 3f;');
  playUnity(code);
});

it('a Unity thing that grows on one side keeps the rest of its `size`', () => {
  const film = engines.Unity.play(
    new UnityCompiler().compile(
      scene(`object "Box" { geometry: "cube" size: [2, 4, 6] animation "a" {
        property: "scale.x" from: 2 to: 3 duration: 1000 loop: 1 autoplay: true } }`),
      'test'
    )
  );
  film.wait(1);
  near(film.size(), [3, 4, 6]);
});
