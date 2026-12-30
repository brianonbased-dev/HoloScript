/** What an `animation` on an object means: every spelling our scenes and lessons use. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import {
  animatedWord,
  easeAnimation,
  readSceneAnimation,
  readSceneAnimations,
  sceneAnimationValues,
} from '../SceneAnimation';

const read = (body: string, top = '') => {
  const { ast, errors } = parseHolo(`composition "T" {\n${top}\n${body}\n}`);
  expect(errors).toEqual([]);
  return ast!;
};
/** The animations of the first object in `body`. */
const of = (body: string, top = '') => {
  const ast = read(body, top);
  const object = ast.objects![0];
  return readSceneAnimations(
    object,
    (ast.templates ?? []).find(({ name }) => name === (object as { template?: string }).template)
  );
};
const at = (animation: ReturnType<typeof of>[number], ...times: number[]) =>
  times.map((time) => sceneAnimationValues(animation, time)?.values[0][1]);
const only = (written: Record<string, unknown>) => readSceneAnimation(written)!;

describe('the spellings', () => {
  const says = 'property: "position.y"\nfrom: 1\nto: 2\nduration: 2000';
  it.each([
    ['a name in quotes', `animation "rise" { ${says} }`, 'rise'],
    ['a bare name', `animation rise { ${says} }`, 'rise'],
    ['a value', `animation: { ${says} }`, ''],
    ['the trait', '@animated(property: "position.y", from: 1, to: 2, duration: 2000)', '@animated'],
  ])('%s', (_, written, name) => {
    const [animation, ...more] = of(`object "A" { geometry: "box"\n${written}\ncolor: "red" }`);
    expect(more).toEqual([]);
    expect(animation).toMatchObject({ name, seconds: 2, runs: 1, backAndForth: false });
    expect(at(animation, 0, 1, 2, 9)).toEqual([1, 1.5, 2, 2]);
  });

  it('a bare name leaves nothing else on the object', () => {
    const [object] = read(`object "A" { animation rise { ${says} }\ncolor: "red" }`).objects!;
    expect(object.properties.map(({ key }) => key)).toEqual(['color']);
  });

  it.each(['keyframes: {', 'keyframes {'])('steps in percent, after `%s`', (opens) => {
    const [spin] = of(`object "A" { animation "spin" {
      loop: true
      duration: 3.0
      ${opens}
        0%: { rotation: [0, 0, 0] }
        50%: { rotation: [0, 90, 0] }
        100%: { rotation: [0, 360, 0] }
      }
    } }`);
    expect(spin).toMatchObject({ seconds: 3, runs: Infinity, backAndForth: false });
    expect(at(spin, 0, 0.75, 1.5, 2.25, 3)).toEqual([
      [0, 0, 0],
      [0, 45, 0],
      [0, 90, 0],
      [0, 225, 0],
      [0, 0, 0],
    ]);
  });

  it.each([
    [
      [
        { time: 0, value: 1 },
        { time: 500, value: 2 },
        { time: 2000, value: 0 },
      ],
      undefined,
      2,
    ],
    [
      [
        { time: 0, value: 1 },
        { time: 1, value: 2 },
        { time: 4, value: 0 },
      ],
      undefined,
      4,
    ],
    [
      [
        { t: 0, value: 1 },
        { t: 0.25, value: 2 },
        { t: 1, value: 0 },
      ],
      4000,
      4,
    ],
    [
      [
        [0, 1],
        [0.25, 2],
        [1, 0],
      ],
      4,
      4,
    ],
  ])('a list of steps %j', (keyframes, duration, seconds) => {
    const steps = only({ property: 'position.y', keyframes, duration });
    expect(steps.seconds).toBe(seconds);
    expect(at(steps, 0, seconds / 4, seconds)).toEqual([1, 2, 0]);
  });

  it('a template gives its animations, and the object may have its own of that name', () => {
    const template = `template "S" { animation "rise" { ${says} }\nanimation fade { property: "opacity" from: 0 to: 1 } }`;
    const own = of(
      'object "A" using "S" { animation "rise" { property: "position.y" from: 5 to: 9 } }',
      template
    );
    expect(own.map(({ name, tracks }) => [name, tracks[0].keys[0].value])).toEqual([
      ['rise', 5],
      ['fade', 0],
    ]);
  });
});

describe('what the words mean', () => {
  it.each([
    [2000, 2],
    [600, 0.6],
    [50, 0.05],
    [49, 49],
    [3, 3],
    [0.6, 0.6],
    ['2s', 2],
    ['500ms', 0.5],
    [undefined, 1],
  ])('a duration of %j is %s seconds', (duration, seconds) =>
    expect(only({ property: 'position.x', to: 1, duration }).seconds).toBe(seconds)
  );

  it.each([
    [{ loop: 'infinite' }, [0, 5, 10, 5, 0]],
    [{ loop: true }, [0, 5, 10, 5, 0]],
    [{ loop: true, yoyo: false }, [0, 5, 0, 5, 0]],
    [{ loop: true, direction: 'normal' }, [0, 5, 0, 5, 0]],
    [{ loop: 2 }, [0, 5, 10, 5, 0]],
    [{ loop: 3 }, [0, 5, 10, 5, 0]],
    [{}, [0, 5, 10, 10, 10]],
    [{ loop: false }, [0, 5, 10, 10, 10]],
    [{ delay: 1 }, [undefined, 0, 5, 10, 10]],
  ])('%j', (words, values) =>
    expect(
      at(only({ property: 'position.x', from: 0, to: 10, duration: 2, ...words }), 0, 1, 2, 3, 4)
    ).toEqual(values)
  );

  it('three runs end where the third one ends', () => {
    const three = only({ property: 'position.x', from: 0, to: 10, duration: 1, loop: 3 });
    expect(sceneAnimationValues(three, 2.5)).toEqual({ over: false, values: [['position.x', 5]] });
    expect(sceneAnimationValues(three, 7)).toEqual({ over: true, values: [['position.x', 10]] });
  });

  it('a whole turn goes round and round, and part of one comes back', () => {
    const turn = (to: number) => only({ property: 'rotation.y', to, loop: true, duration: 2 });
    expect(at(turn(360), 1, 2, 3)).toEqual([180, 0, 180]);
    expect(at(turn(-720), 1, 2, 3)).toEqual([-360, 0, -360]);
    expect(at(turn(90), 1, 2, 3)).toEqual([45, 90, 45]);
  });

  it.each([
    ['rotation_y', 'rotation.y'],
    ['material.emissive_intensity', 'emissiveIntensity'],
    ['material.emissiveIntensity', 'emissiveIntensity'],
  ])('%s is %s', (written, name) =>
    expect(only({ property: written, from: 0, to: 1 }).tracks[0].property).toBe(name)
  );

  it('starts from where the object is when it does not say', () => {
    const [move] = of(
      'object "A" { position: [1, 2, 3]\nanimation "a" { property: "position" to: [1, 4, 3] duration: 2 } }'
    );
    expect(at(move, 0, 1)).toEqual([
      [1, 2, 3],
      [1, 3, 3],
    ]);
    const [bob] = of(
      'object "A" { position: [1, 2, 3]\nanimation "a" { property: "position.y" from: "${this.position[1]}" to: "${this.position[1] + 0.5}" } }'
    );
    expect(at(bob, 0, 1)).toEqual([2, 2.5]);
    expect(at(only({ property: 'scale', to: 2 }), 0.5)).toEqual([[1.5, 1.5, 1.5]]);
    expect(at(only({ property: 'opacity', to: 0 }), 0, 1)).toEqual([1, 0]);
  });

  it('colours mix, and a colour by its name changes at the end', () => {
    expect(at(only({ property: 'color', from: '#000', to: '#ff8000' }), 0.5, 1)).toEqual([
      '#804000',
      '#ff8000',
    ]);
    expect(at(only({ property: 'color', from: 'red', to: 'blue' }), 0.5, 1)).toEqual([
      'red',
      'blue',
    ]);
  });

  it('flashes three times a second at most', () => {
    const quick = (words: object) =>
      only({ property: 'opacity', from: 0, to: 1, duration: 0.05, ...words }).seconds;
    expect(quick({ loop: true })).toBeCloseTo(1 / 6);
    expect(quick({ loop: true, yoyo: false })).toBeCloseTo(1 / 3);
    expect(quick({})).toBe(0.05);
    const strobe = [0, 1, 0, 1, 0, 1, 0].map((value, i) => [i / 6, value]);
    expect(only({ property: 'opacity', duration: 0.1, keyframes: strobe }).seconds).toBeCloseTo(1);
    const colours = ['#f00', '#00f', '#f00'].map((value, i) => [i / 2, value]);
    expect(
      only({ property: 'color', duration: 0.1, loop: true, keyframes: colours }).seconds
    ).toBeCloseTo(1 / 3);
    const [all] = of(
      'object "A" { @animated(speed: 50)\nanimation "a" { property: "opacity" from: 0 to: 1 loop: true } }'
    );
    expect(all.seconds).toBeCloseTo(1 / 6);
    expect(
      only({ property: 'position.y', from: 0, to: 1, duration: 0.05, loop: true }).seconds
    ).toBe(0.05);
  });
});

describe('what plays by itself', () => {
  const words = { property: 'position.y', from: 0, to: 1 };
  it.each([
    { autoplay: false },
    { auto_play: false },
    { trigger: 'click' },
    { triggered_by: 'x' },
    { driver: 'x' },
    { enabled_when: 'x' },
    { play_on_click: true },
  ])('one with %j waits', (more) =>
    expect(only({ ...words, loop: true, ...more }).starts).toBe(false)
  );

  it.each([
    { property: 'bone.head' },
    { property: 'position.w' },
    { to: 'far' },
    { to: undefined },
  ])('one with %j is none', (more) => expect(readSceneAnimation({ ...words, ...more })).toBeNull());

  const starting = (body: string) =>
    of(`object "A" { ${body} }`)
      .filter(({ starts }) => starts)
      .map(({ name }) => name);
  const says = 'property: "position.y" to: 1';
  it('one that loops, has no name or says so. One with a name that plays once waits', () => {
    expect(
      starting(`animation "idle" { ${says} loop: true }\nanimation "open" { ${says} }`)
    ).toEqual(['idle']);
    expect(starting(`animation "open" { ${says} autoplay: true }`)).toEqual(['open']);
    expect(starting(`animation: { ${says} }`)).toEqual(['']);
    expect(starting('@animated(property: "position.y", to: 1)')).toEqual(['@animated']);
  });

  it('only the one `auto_play` names', () => {
    const two = `animation "idle" { ${says} loop: true }\nanimation "jump" { ${says} }`;
    expect(starting(`auto_play: "idle"\n${two}`)).toEqual(['idle']);
    expect(starting(`@animated(auto_play: "jump")\n${two}`)).toEqual(['jump']);
    expect(starting(`auto_play: "jump"\nanimation "jump" { ${says} autoplay: false }`)).toEqual([]);
  });

  it('says which it could not read, and not those that name a clip', () => {
    const ast = read(
      'object "A" { animation "odd" { property: "health" to: 1 }\nanimation "walk" { clip: "Walk" }\nanimation "far" { property: "layers" driver: "printer" } }'
    );
    const skipped: string[] = [];
    expect(readSceneAnimations(ast.objects![0], null, (name) => skipped.push(name))).toEqual([]);
    expect(skipped).toEqual(['odd']);
  });

  it('nothing with @motion_reduced', () => {
    expect(starting(`@motion_reduced\nanimation "a" { ${says} loop: true }`)).toEqual([]);
    expect(of(`object "A" { @motion_reduced\nanimation "open" { ${says} } }`)).toHaveLength(1);
  });
});

it('@animated with one of the words of `animate`', () => {
  expect(animatedWord({ animation: 'pulse', speed: 2 })).toEqual({
    animate: 'pulse',
    animSpeed: 2,
    animAmplitude: undefined,
  });
  expect(animatedWord({ type: 'float', amplitude: 0.1 })).toMatchObject({
    animate: 'float',
    animAmplitude: 0.1,
  });
  expect(animatedWord({ animation: 'walk' })).toBeNull();
  expect(animatedWord({ animation: 'pulse', trigger: 'click' })).toBeNull();
});

describe('easing', () => {
  const names = [
    'linear',
    'ease',
    'sine',
    ...['quad', 'cubic', 'sine', 'back', 'bounce', 'elastic', ''].flatMap((c) =>
      ['easeIn', 'easeOut', 'easeInOut'].map((w) => w + c)
    ),
  ];
  it.each(names)('%s begins at 0 and ends at 1', (name) => {
    expect(easeAnimation(0, name)).toBeCloseTo(0);
    expect(easeAnimation(1, name)).toBeCloseTo(1);
  });
  it('one curve for every way to write it', () => {
    for (const name of [
      'easeInOutSine',
      'ease-in-out-sine',
      'ease_in_out_sine',
      'sine_in_out',
      'sine',
    ])
      expect(easeAnimation(0.25, name)).toBeCloseTo((1 - Math.cos(Math.PI / 4)) / 2);
    expect(easeAnimation(0.5, 'easeIn')).toBe(0.25);
    expect(easeAnimation(0.5, 'ease-out')).toBe(0.75);
    expect(easeAnimation(0.25, 'cubic')).toBe(0.0625);
    expect(easeAnimation(0.3, 'nonsense')).toBe(0.3);
  });
});
