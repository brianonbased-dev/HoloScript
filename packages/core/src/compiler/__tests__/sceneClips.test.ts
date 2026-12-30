/**
 * What moves in the files we export. The glTF file is opened and played with three.js, as a page
 * would, and the moments in the USD file are read from its text. Both have to say what
 * docs/guides/animations.md says.
 */
import { describe, expect, it } from 'vitest';
import { AnimationMixer, Quaternion, type AnimationClip, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { fillTemplates } from '../fillTemplates';
import { GLTFPipeline } from '../GLTFPipeline';
import { USDZExportCompiler } from '../USDZExportCompiler';

const scene = (body: string): HoloComposition => {
  const { ast, errors } = parseHolo(`composition "S" { ${body} }`);
  expect(errors).toEqual([]);
  return ast as HoloComposition;
};
const json = (body: string) =>
  new GLTFPipeline({ format: 'gltf' }).compile(scene(body), '').json as any;
const numbersOf = (body: string) => {
  const { json: file, buffer } = new GLTFPipeline({ format: 'gltf' }).compile(
    scene(body),
    ''
  ) as any;
  return (index: number): number[] => {
    const { bufferView, count, type } = file.accessors[index];
    const from = file.bufferViews[bufferView].byteOffset;
    const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type as 'SCALAR'];
    return [...new Float32Array(buffer.slice(from, from + count * size * 4).buffer)];
  };
};

interface Film {
  clips: AnimationClip[];
  /** The thing as it is `time` seconds into a clip that is played over and over. */
  at(time: number, clip?: string): Object3D;
}
async function play(body: string, name = 'Box'): Promise<Film> {
  const { binary } = new GLTFPipeline({ format: 'glb' }).compile(scene(body), '');
  const data = binary!.buffer.slice(binary!.byteOffset, binary!.byteOffset + binary!.byteLength);
  const { scene: all, animations } = await new GLTFLoader().parseAsync(data as ArrayBuffer, '');
  return {
    clips: animations,
    at(time, clip) {
      const mixer = new AnimationMixer(all);
      const found = clip ? animations.find((one) => one.name === clip) : animations[0];
      mixer.clipAction(found!).play();
      mixer.setTime(time);
      all.updateMatrixWorld(true);
      return all.getObjectByName(name)!;
    },
  };
}
const near = (found: number[], wanted: number[], by = 2) =>
  wanted.forEach((n, i) => expect(found[i]).toBeCloseTo(n, by));
const place = (thing: Object3D) => thing.position.toArray();
/** How far it is turned from `x, y, z, w`, in degrees. */
const apart = (thing: Object3D, turn: number[]) =>
  (thing.quaternion.angleTo(new Quaternion(...(turn as [number, number, number, number]))) * 180) /
  Math.PI;
const about = (axis: number, degrees: number): number[] => {
  const half = (degrees * Math.PI) / 360;
  const turn = [0, 0, 0, Math.cos(half)];
  turn[axis] = Math.sin(half);
  return turn;
};

/** The moments a USD file gives, by the name of what changes, and its last moment in seconds. */
function usd(body: string) {
  const zip = Buffer.from(new USDZExportCompiler().compile(scene(body)), 'base64').toString(
    'latin1'
  );
  const text = zip.slice(zip.indexOf('#usda'));
  const seconds = Number(/endTimeCode = ([\d.]+)/.exec(text)?.[1] ?? 0) / 24;
  const read = (what: string) => {
    const line = text.split('\n').find((one) => one.includes(`${what}.timeSamples = {`));
    if (!line) return null;
    const inner = line.slice(line.indexOf('{') + 1, line.lastIndexOf('}'));
    return [...inner.matchAll(/([\d.]+): (\([^)]*\)|[-\d.]+)/g)].map(([, code, value]) => ({
      time: Number(code) / 24,
      value: value.replace(/[()]/g, '').split(',').map(Number),
    }));
  };
  return {
    text,
    seconds,
    read,
    at(what: string, time: number): number[] {
      const all = read(what)!;
      const next = all.findIndex((one) => one.time >= time);
      if (next <= 0) return all[next === 0 ? 0 : all.length - 1].value;
      const [a, b] = [all[next - 1], all[next]];
      const t = (time - a.time) / (b.time - a.time);
      return a.value.map((n, i) => n + (b.value[i] - n) * t);
    },
  };
}

const box = (body: string, name = 'Box') =>
  `object "${name}" { geometry: "cube" position: [1, 2, 3] ${body} }`;
const LOOP = 'loop: infinite';
const UP = `animation "bob" { property: "position.y" from: 2 to: 4 duration: 2 ${LOOP} }`;
const ROUND = `animation "round" { property: "rotation.y" from: 0 to: 360 duration: 4 ${LOOP} }`;

describe('a glTF file moves things', () => {
  it('there and back, and only the way it says', async () => {
    const film = await play(box(UP));
    expect(film.clips.map(({ name }) => name)).toEqual(['S']);
    expect(film.clips[0].duration).toBeCloseTo(4, 5);
    near(place(film.at(0)), [1, 2, 3]);
    near(place(film.at(1)), [1, 3, 3]);
    near(place(film.at(2)), [1, 4, 3]);
    near(place(film.at(3)), [1, 3, 3]);
    near(place(film.at(5)), [1, 3, 3]);
  });

  it('jumps to the start when it does not come back', async () => {
    const film = await play(box(UP.replace(LOOP, `${LOOP} yoyo: false`) + ROUND));
    expect(film.clips[0].duration).toBeCloseTo(4, 5);
    near(place(film.at(1.9)), [1, 3.9, 3]);
    near(place(film.at(2.1)), [1, 2.1, 3]);
    near(place(film.at(3.9)), [1, 3.9, 3]);
  });

  it('jumps all at once, whatever part of a second that is at', async () => {
    const third = UP.replace('duration: 2', 'duration: 2 speed: 6').replace(
      LOOP,
      `${LOOP} yoyo: false`
    );
    const film = await play(box(third) + box(ROUND.replace('duration: 4', 'duration: 1'), 'Wheel'));
    expect(film.clips[0].duration).toBeCloseTo(1, 5);
    for (const time of [0.35, 0.4, 0.5, 0.68, 0.8])
      near(place(film.at(time)), [1, 2 + 2 * ((time * 3) % 1), 3]);
  });

  it('turns all the way round, in degrees, and not the short way', async () => {
    const film = await play(box(ROUND));
    for (const time of [0, 0.5, 1.7, 2, 3, 3.9])
      expect(apart(film.at(time), about(1, time * 90))).toBeLessThan(0.1);
  });

  it('turns about three axes as the scene says', async () => {
    const film = await play(
      box(
        `rotation: [30, 0, 60] animation "r" { property: "rotation.y" from: 0 to: 90 duration: 2 ${LOOP} }`
      )
    );
    const still = await play(box('rotation: [30, 45, 60]') + box(UP, 'Other'));
    expect(apart(film.at(1), still.at(0).quaternion.toArray())).toBeLessThan(0.2);
  });

  it('grows from its own size, with what is in it or not', async () => {
    const grow = `scale: [2, 1, 1] animation "g" { property: "scale" from: [2, 1, 1] to: [4, 3, 1] duration: 1 ${LOOP} }`;
    const film = await play(box(grow));
    near(film.at(0).scale.toArray(), [2, 1, 1]);
    near(film.at(1).scale.toArray(), [4, 3, 1]);
    const position = json(box(grow)).accessors[0];
    near(position.max, [0.5, 0.5, 0.5]);
  });

  it('eases', async () => {
    const film = await play(box(UP.replace(LOOP, `${LOOP} easing: "ease-in-quad"`)));
    near(place(film.at(1)), [1, 2.5, 3]);
    near(place(film.at(0.5)), [1, 2.125, 3]);
  });

  it('goes by its steps', async () => {
    const steps =
      'keyframes: { 0%: { position: [0,0,0] } 25%: { position: [4,0,0] } 100%: { position: [0,0,0] } }';
    const film = await play(box(`animation "s" { duration: 4 ${LOOP} ${steps} }`));
    near(place(film.at(1)), [4, 0, 0]);
    near(place(film.at(2.5)), [2, 0, 0]);
  });

  it('keeps those that began later behind the others', async () => {
    const film = await play(box(UP) + box(UP.replace(LOOP, `${LOOP} delay: 1`), 'Late'), 'Late');
    expect(film.clips[0].duration).toBeCloseTo(4, 5);
    // As it is when both have begun: at 0 the late one is on its way down.
    near(place(film.at(0)), [1, 3, 3]);
    near(place(film.at(1)), [1, 2, 3]);
    near(place(film.at(2)), [1, 3, 3]);
  });

  it('ends as it begins when things take different times', async () => {
    const film = await play(box(UP) + box(ROUND.replace('duration: 4', 'duration: 3'), 'Wheel'));
    expect(film.clips).toHaveLength(1);
    expect(film.clips[0].duration).toBeCloseTo(12, 5);
    near(place(film.at(11.999)), [1, 2, 3]);
  });

  it('goes a little faster or slower where nothing under a minute fits', async () => {
    const odd = (n: number, name: string) => box(UP.replace('duration: 2', `duration: ${n}`), name);
    const film = await play(odd(2.03, 'Box') + odd(3.17, 'B') + odd(4.71, 'C'));
    const { duration } = film.clips[0];
    expect(duration).toBeLessThanOrEqual(60);
    near(place(film.at(duration - 1e-4)), [1, 2, 3]);
    // Still about as fast: at the top after two seconds.
    expect(film.at(2.03).position.y).toBeGreaterThan(3.85);
  });

  it('plays what plays once, and stays there', async () => {
    const once =
      'animation "in" { property: "position.x" from: 0 to: 1 duration: 1 delay: 1 autoplay: true }';
    const film = await play(box(once) + box(ROUND, 'Wheel'));
    near(place(film.at(0.5)), [1, 2, 3]);
    near(place(film.at(1.5)), [0.5, 2, 3]);
    near(place(film.at(3.5)), [1, 2, 3]);
  });

  it('moves a group, a part, and what a template says', async () => {
    const group = `spatial_group "G" { position: [0, 1, 0] animation: { property: "position.y" from: 1 to: 3 duration: 1 ${LOOP} } ${box('')} }`;
    near(place((await play(group, 'G')).at(1)), [0, 3, 0]);
    const part = `object "Mill" { geometry: "cube" object "Sail" { geometry: "cube" ${ROUND} } }`;
    expect(apart((await play(part, 'Sail')).at(1), about(1, 90))).toBeLessThan(0.1);
    const made = `template "T" { geometry: "cube" ${UP} } object "Box" using "T" { position: [1, 2, 3] }`;
    near(place((await play(made)).at(2)), [1, 4, 3]);
  });

  it('has its own animation over that of its template', async () => {
    const own = UP.replace('to: 4', 'to: 8');
    const made = `template "T" { geometry: "cube" ${UP} ${ROUND} } object "Box" using "T" { position: [1, 2, 3] ${own} }`;
    const film = await play(made);
    near(place(film.at(2)), [1, 8, 3]);
    // Under another name it comes after those of the template, so it is the one that is followed.
    const named = await play(made.replace(own, own.replace('bob', 'hop')));
    near(place(named.at(2)), [1, 8, 3]);
    const filled = fillTemplates(scene(made)).objects[0].directives as { name: string }[];
    expect(filled.map(({ name }) => name)).toEqual(['round', 'bob']);
    expect(apart(film.at(1), about(1, 90))).toBeLessThan(0.1);
  });

  it('has no simpler shape for far away of a thing that moves: it would stay behind', () => {
    const ball = (words: string) => json(`object "Ball" { geometry: "sphere" ${words} }`).nodes;
    expect(ball('')[0].extensions.MSFT_lod.ids.length).toBeGreaterThan(0);
    expect(ball(UP)).toHaveLength(1);
    expect(ball(UP)[0].extensions).toBeUndefined();
  });

  it.each([
    ['spin', (t: number) => ({ turn: about(1, ((t * 2) / Math.PI) * 180) })],
    ['bounce', (t: number) => ({ at: [1, 2 + 4 * (t % 1) * (1 - (t % 1)), 3] })],
    ['float', (t: number) => ({ at: [1, 2 + Math.sin(t * 2) * 0.3, 3] })],
    ['oscillate', (t: number) => ({ at: [1 + Math.sin(t * 2), 2, 3] })],
    [
      'sway',
      (t: number) => ({
        at: [1 - Math.sin(t * 2) * 0.3, 2, 3],
        turn: about(2, (Math.sin(t * 2) * 0.3 * 180) / Math.PI),
      }),
    ],
    ['pulse', (t: number) => ({ size: 1 + Math.sin(t * 3) * 0.15 })],
    ['grow-shrink', (t: number) => ({ size: 1 + Math.sin(t) * 0.4 })],
  ])('by the word "%s"', async (word, says) => {
    const film = await play(box(`animate: "${word}"`));
    const { duration } = film.clips[0];
    for (const part of [0, 0.13, 0.4, 0.77, 0.99]) {
      const now = film.at(part * duration);
      const { at = [1, 2, 3], turn = [0, 0, 0, 1], size = 1 } = says(part * duration) as any;
      near(place(now), at, 1.7);
      expect(apart(now, turn)).toBeLessThan(0.6);
      near(now.scale.toArray(), [size, size, size], 1.7);
    }
  });

  it('by a word on the trait, twice as fast, the other way', async () => {
    const film = await play(box('@animated(animation: "spin", speed: -2)'));
    expect(film.clips[0].duration).toBeCloseTo(Math.PI / 2, 4);
    expect(apart(film.at(0.25), about(1, (-1 / Math.PI) * 180))).toBeLessThan(0.1);
  });

  it('by a word, from its own size', async () => {
    const film = await play(box('scale: [2, 1, 4] animate: "pulse"'));
    const { duration } = film.clips[0];
    near(film.at(duration / 4).scale.toArray(), [2.3, 1.15, 4.6]);
  });

  it('by the last animation of two that change the same', async () => {
    const late =
      'animation "in" { property: "position.y" from: 6 to: 8 duration: 1 delay: 1 autoplay: true }';
    const film = await play(box(UP + late) + box(ROUND, 'Wheel'));
    near(place(film.at(0.5)), [1, 2, 3]);
    near(place(film.at(1.5)), [1, 7, 3]);
  });

  it('in steps that are the short way from one to the next', () => {
    // It began late, so it is all the way round in the middle of the clip.
    const late = ROUND.replace(LOOP, `${LOOP} delay: 1`);
    const body = box(`rotation: [40, 0, 0] ${late}`);
    const { output } = json(body).animations[0].samplers[0];
    const turns = numbersOf(body)(output);
    for (let i = 4; i < turns.length; i += 4) {
      const along = [0, 1, 2, 3].reduce((sum, j) => sum + turns[i + j] * turns[i - 4 + j], 0);
      expect(along).toBeGreaterThan(0.99);
    }
  });

  it('by a word and an animation at once', async () => {
    const film = await play(
      box(
        `animate: "bounce" animation "x" { property: "position.x" from: 0 to: 1 duration: 1 ${LOOP} }`
      )
    );
    near(place(film.at(0.5)), [0.5, 3, 3]);
  });
});

describe('a glTF file changes looks', () => {
  const channel = (file: any, what: string) => {
    const { channels, samplers } = file.animations[0];
    const found = channels.find((one: any) =>
      one.target.extensions?.KHR_animation_pointer.pointer.endsWith(what)
    );
    return (
      found && { ...samplers[found.sampler], ...found.target.extensions.KHR_animation_pointer }
    );
  };

  it('its colour and how far it can be seen through', () => {
    const body =
      box(
        `color: "#ff0000" animation "c" { duration: 1 ${LOOP} keyframes: { 0%: { color: "#ff0000" opacity: 1 } 100%: { color: "#0000ff" opacity: 0.5 } } }`
      ) + box('color: "#ff0000"', 'Other');
    const file = json(body);
    const found = channel(file, 'baseColorFactor');
    expect(found.pointer).toBe('/materials/0/pbrMetallicRoughness/baseColorFactor');
    const values = numbersOf(body)(found.output);
    near(values.slice(0, 4), [1, 0, 0, 1]);
    near(values.slice(-4), [0, 0, 1, 0.5]);
    // Half way is half of the colour as a screen has it, which is about a fifth of the light.
    const times = numbersOf(body)(found.input);
    const half = times.findIndex((time) => Math.abs(time - 0.5) < 1e-6);
    near(values.slice(half * 4, half * 4 + 4), [0.216, 0, 0.216, 0.75]);
    expect(file.accessors[found.input]).toMatchObject({ min: [0], max: [1] });
    expect(file.extensionsUsed).toContain('KHR_animation_pointer');
    expect(file.extensionsRequired ?? []).not.toContain('KHR_animation_pointer');
    expect(file.materials[0].alphaMode).toBe('BLEND');
    // The other one looks the same, and stays as it is.
    expect(file.meshes[1].primitives[0].material).not.toBe(0);
  });

  it('its glow, and how strong that is', () => {
    const body = box(
      `emissive: "#ffffff" emissiveIntensity: 2 animation "g" { property: "emissiveIntensity" from: 0 to: 3 duration: 1 ${LOOP} }`
    );
    const file = json(body);
    const strength = 'KHR_materials_emissive_strength/emissiveStrength';
    near(numbersOf(body)(channel(file, strength).output), [0, 3]);
    // Said once: 2, and not 2 times 2.
    expect(file.materials[0].emissiveFactor).toEqual([1, 1, 1]);
    expect(file.materials[0].extensions.KHR_materials_emissive_strength.emissiveStrength).toBe(2);
    expect(
      channel(
        json(
          box(
            `animation "g" { property: "emissive" from: "#000000" to: "#ffffff" duration: 1 ${LOOP} }`
          )
        ),
        'emissiveFactor'
      )
    ).toBeTruthy();
  });

  it('flickers, from the opacity it has', () => {
    const body = box('opacity: 0.8 animate: "flicker"');
    const values = numbersOf(body)(channel(json(body), 'baseColorFactor').output);
    const seen = values.filter((_, i) => i % 4 === 3);
    expect(Math.max(...seen)).toBeCloseTo(0.8, 2);
    expect(Math.min(...seen)).toBeLessThan(0.4);
  });
});

describe('a glTF file and clicks', () => {
  const OPEN = 'animation "open" { property: "position.y" from: 2 to: 5 duration: 1 }';

  it('keeps what waits as a clip of its own', async () => {
    const film = await play(box(OPEN) + box(UP, 'Lift'));
    expect(film.clips.map(({ name }) => name)).toEqual(['S', 'Box.open']);
    near(place(film.at(1.5)), [1, 2, 3]);
    near(place(film.at(0.5, 'Box.open')), [1, 3.5, 3]);
  });

  it('holds a thing still that asks for it, and puts it at the end after a click', async () => {
    const still = `@motion_reduced ${OPEN} animate: "spin" ${UP}`;
    const film = await play(box(still));
    expect(film.clips.map(({ name }) => name)).toEqual(['Box.open']);
    near(place(film.at(0, 'Box.open')), [1, 5, 3]);
  });

  it('says nothing of movement in a scene where nothing moves', () => {
    expect(json(box('')).animations).toBeUndefined();
    expect(usd(box('')).text).not.toMatch(/timeSamples|TimeCode/);
  });
});

describe('a USD file moves things', () => {
  it('there and back, round, and larger', () => {
    const file = usd(
      box(`${UP} ${ROUND} animation "g" { property: "scale" from: 1 to: 3 duration: 1 ${LOOP} }`)
    );
    expect(file.seconds).toBeCloseTo(4, 5);
    near(file.at('xformOp:translate', 1), [1, 3, 3]);
    near(file.at('xformOp:translate', 3), [1, 3, 3]);
    near(file.at('xformOp:rotateZYX', 3), [0, 270, 0]);
    near(file.at('xformOp:scale', 1), [3, 3, 3]);
    expect(file.text).toContain('"xformOp:translate", "xformOp:rotateZYX", "xformOp:scale"]');
  });

  it('by a word, on top of its own turn', () => {
    const file = usd(box('rotation: [90, 0, 0] animate: "spin"'));
    expect(file.text).toContain(
      '["xformOp:translate", "xformOp:rotateY:turn", "xformOp:rotateXYZ"]'
    );
    near(file.at('xformOp:rotateY:turn', file.seconds / 2), [180]);
    const sway = usd(box('animate: "sway"'));
    near(sway.at('xformOp:rotateZ:lean', sway.seconds / 4), [(0.3 * 180) / Math.PI], 1);
  });

  it('turns once, when it has a turn of its own that changes', () => {
    const { text } = usd(box(`rotation: [30, 0, 0] ${ROUND}`));
    expect(text).toContain('xformOpOrder = ["xformOp:translate", "xformOp:rotateZYX"]');
  });

  it('a group, and what a template says', () => {
    const group = `spatial_group "G" { position: [0, 1, 0] animation: { property: "position.y" from: 1 to: 3 duration: 1 ${LOOP} } ${box('')} }`;
    near(usd(group).at('xformOp:translate', 1), [0, 3, 0]);
    const made = `template "T" { geometry: "cube" ${UP} } object "Box" using "T" { position: [1, 2, 3] }`;
    near(usd(made).at('xformOp:translate', 2), [1, 4, 3]);
  });

  it('changes looks', () => {
    const file = usd(
      box(
        `emissive: "#ffffff" animation "c" { duration: 1 ${LOOP} keyframes: { 0%: { color: "#ff0000" opacity: 1 emissiveIntensity: 0 } 100%: { color: "#0000ff" opacity: 0.5 emissiveIntensity: 1 } } }`
      )
    );
    near(file.at('inputs:diffuseColor', 0), [1, 0, 0]);
    near(file.at('inputs:diffuseColor', 1), [0, 0, 1]);
    near(file.at('inputs:opacity', 1), [0.5]);
    near(file.at('inputs:emissiveColor', 0), [0, 0, 0]);
    near(file.at('inputs:emissiveColor', 1), [1, 1, 1]);
  });

  it('has the looks the thing says of itself', () => {
    const { text } = usd(box('emissive: "#ff0000" opacity: 0.5 roughness: 0.1 metalness: 0.9'));
    expect(text).toContain('inputs:emissiveColor = (1, 0, 0)');
    expect(text).toContain('inputs:opacity = 0.5');
    expect(text).toContain('inputs:roughness = 0.1');
    expect(text).toContain('inputs:metallic = 0.9');
  });

  it('leaves out what waits for a click', () => {
    const file = usd(box('animation "open" { property: "position.y" from: 2 to: 5 duration: 1 }'));
    expect(file.text).not.toMatch(/timeSamples|TimeCode/);
  });
});
