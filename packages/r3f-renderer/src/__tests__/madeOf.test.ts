/**
 * What a thing is made of decides how it falls. Real shapes and the real house physics; what is
 * expected comes from the numbers of the stuff, not from what the code happens to do.
 */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferGeometry, CylinderGeometry, Group, Mesh, PlaneGeometry, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Falling } from '../utils/falling';
import { HoloHollowBoxGeometry } from '../utils/hollowBox';

type Three = [number, number, number];
type Said = Record<string, unknown>;
const FALLS = { rigidBody: { type: 'dynamic' } };
const of = (madeOf: string, more: Said = {}) => ({ ...FALLS, madeOf, ...more });
/** As the compiler writes it: the numbers, and not only the word. */
/** The numbers of a stuff, as a scene that names it gets them. */
const stuffOf = (name: string) => {
  const read = parseHolo(`composition "S" { object "It" { geometry: "sphere" material: "${name}" } }`);
  const scene = new SceneIRCompiler().compileComposition(read.ast!) as unknown as { children: { id: string; props: Said }[] };
  return scene.children.find(({ id }) => id === 'It')!.props.madeOf;
};
const body = (props: Said) => bodyOf(props.madeOf ? { ...props, madeOf: stuffOf(props.madeOf as string) } : props);
const ball = () => new SphereGeometry(0.5, 48, 32);
const box = () => new BoxGeometry(1, 1, 1);

function thing(shape: BufferGeometry, position: Three, scale: Three, props: Said = {}) {
  const holder = new Group();
  const mesh = new Mesh(shape);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.userData = { body: body(props) };
  return holder.add(mesh);
}
const floor = (props: Said = {}) => thing(box(), [0, -0.5, 0], [40, 1, 40], props);
const place = (holder: Group) => holder.children[0].getWorldPosition(new Vector3());
function run(root: Scene, seconds: number, each: () => void = () => {}, falling = new Falling()) {
  for (let i = 0; i < seconds * 60; i++) {
    falling.update(root, 1 / 60);
    each();
  }
  return falling;
}
/** How far up it comes again, as a part of how far it fell: 2 metres, a ball 0.4 wide. */
function comesBack(props: Said, ground: Said = {}): number {
  const one = thing(ball(), [0, 2.2, 0], [0.4, 0.4, 0.4], props);
  let [last, turned, top] = [Infinity, false, 0];
  run(new Scene().add(floor(ground), one), 1.6, () => {
    const { y } = place(one);
    if (y > last + 1e-4) turned = true;
    if (turned) top = Math.max(top, y - 0.2);
    last = y;
  });
  return top / 2;
}
const weight = (shape: BufferGeometry, scale: Three, props: Said) => {
  const falling = run(new Scene().add(floor(), thing(shape, [0, 3, 0], scale, props)), 0.05);
  return falling.falling[0].body.mass;
};

describe('how it bounces', () => {
  it.each([['rubber', 0.85], ['steel', 0.6], ['wood', 0.5], ['ice', 0.12], ['clay', 0.08]])('%s keeps %d of its speed', (stuff, keeps) => {
    expect(comesBack(of(stuff))).toBeGreaterThan(keeps ** 2 * 0.88 - 0.01);
    expect(comesBack(of(stuff))).toBeLessThan(keeps ** 2 * 1.08 + 0.01);
  });

  it('the softer of two decides: rubber bounces off stone, and steel does not bounce off clay', () => {
    expect(comesBack(of('rubber'), { madeOf: 'stone' })).toBeGreaterThan(0.6);
    expect(comesBack(of('steel'), { madeOf: 'clay' })).toBeLessThan(0.02);
    expect(comesBack(of('steel'), { madeOf: 'rubber' })).toBeGreaterThan(0.6);
  });

  // A sky such as "studio" brings a plain ground at 0, just level with a floor that is made of something.
  it.each([['before', 0], ['after', 1]])('a plain ground level with the floor does not answer for it, %s it', (_name, first) => {
    const back = (stuff: string, under: string) => {
      const one = thing(ball(), [0, 2.2, 0], [0.4, 0.4, 0.4], of(stuff));
      const plain = thing(new PlaneGeometry(1, 1), [0, 0, 0], [100, 100, 1]);
      plain.children[0].rotation.x = -Math.PI / 2;
      const grounds = [plain, floor({ madeOf: under })];
      const root = new Scene().add(...(first ? grounds.reverse() : grounds), one);
      let [last, turned, top] = [Infinity, false, 0];
      run(root, 1.6, () => {
        const { y } = place(one);
        if (y > last + 1e-4) turned = true;
        if (turned) top = Math.max(top, y - 0.2);
        last = y;
      });
      return top / 2;
    };
    expect(back('steel', 'clay')).toBeLessThan(0.02);
    expect(back('ice', 'rubber')).toBeGreaterThan(0.6);
  });

  // Harbor's fault of 2026-12-28: a floor that is changed was made anew, behind the plain ground.
  describe('and still does not once the scene is changed', () => {
    const start = () => {
      const plain = thing(new PlaneGeometry(1, 1), [0, 0, 0], [100, 100, 1]);
      plain.children[0].rotation.x = -Math.PI / 2;
      const [clay, one] = [floor({ madeOf: 'clay' }), thing(ball(), [0, 2.2, 0], [0.4, 0.4, 0.4], of('steel'))];
      const [root, falling] = [new Scene().add(plain, clay, one), new Falling()];
      let from = 2.2;
      /** Drops it anew, from a hair higher each time, and says how much of the way it comes back. */
      const drop = () => {
        one.children[0].position.y = from += 0.01;
        let [last, turned, top] = [Infinity, false, 0];
        for (let i = 0; i < 96; i++) {
          falling.update(root, 1 / 60);
          const { y } = place(one);
          if (y > last + 1e-4) turned = true;
          if (turned) top = Math.max(top, y - 0.2);
          last = y;
        }
        return top / 2;
      };
      return { root, plain, clay, drop };
    };
    it.each([['its grip', { madeOf: 'clay', physics: { type: 'static', friction: 0.501 } }], ['its stuff', { madeOf: 'foam', physics: { type: 'static', restitution: 0 } }]])('%s', (_what, said) => {
      const { clay, drop } = start();
      expect(drop()).toBeLessThan(0.02);
      clay.children[0].userData = { body: body(said) };
      expect(drop()).toBeLessThan(0.02);
    });
    it('its size', () => {
      const { clay, drop } = start();
      drop();
      clay.children[0].scale.x += 1;
      expect(drop()).toBeLessThan(0.02);
    });
    it('or when it is only put there later', () => {
      const { root, clay, drop } = start();
      root.remove(clay);
      expect(drop()).toBeGreaterThan(0.2);
      root.add(clay);
      expect(drop()).toBeLessThan(0.02);
    });
  });
  it('what the scene says itself comes first', () => {
    const said = (restitution: number) => ({ rigidBody: { type: 'dynamic', restitution } });
    expect(comesBack({ ...said(0), madeOf: 'rubber' })).toBeLessThan(0.01);
    expect(comesBack({ ...said(0.9), madeOf: 'clay' })).toBeGreaterThan(0.7);
    // A floor of something does not take away the bounce a ball was given.
    expect(comesBack(said(0.8), { madeOf: 'stone' })).toBeGreaterThan(0.55);
  });

  it('and a thing of nothing said is as it was', () => {
    for (const ground of [{}, { madeOf: 'stone' }, { madeOf: 'rubber' }]) expect(comesBack(FALLS, ground)).toBeLessThan(0.02);
    expect(weight(ball(), [1, 1, 1], FALLS)).toBe(1);
  });
});

describe('what it weighs', () => {
  it.each<[string, () => BufferGeometry, Three, string, number]>([
    ['a steel ball 20 cm wide', ball, [0.2, 0.2, 0.2], 'steel', 7850 * (4 / 3) * Math.PI * 0.1 ** 3],
    ['a wooden one', ball, [0.2, 0.2, 0.2], 'wood', 750 * (4 / 3) * Math.PI * 0.1 ** 3],
    ['a stone block', box, [1, 0.5, 2], 'stone', 2600],
    ['a gold bar', box, [0.25, 0.04, 0.07], 'gold', 19300 * 0.25 * 0.04 * 0.07],
    ['a log', () => new CylinderGeometry(0.5, 0.5, 1, 64), [0.3, 2, 0.3], 'wood', 750 * Math.PI * 0.15 ** 2 * 2],
    // Walls a tenth thick and no lid: what is not there weighs nothing.
    ['a hollow box', () => new HoloHollowBoxGeometry(1, [0.1, 0.1, 0.1], 'top') as BufferGeometry, [1, 1, 1], 'wood', 750 * (1 - 0.8 * 0.8 * 0.9)],
  ])('%s', (_name, shape, scale, stuff, kilos) => {
    expect(weight(shape(), scale, of(stuff)) / kilos).toBeGreaterThan(0.97);
    expect(weight(shape(), scale, of(stuff)) / kilos).toBeLessThan(1.03);
  });

  it('a weight that is said is that weight, and a flat thing still has one', () => {
    expect(weight(ball(), [1, 1, 1], { rigidBody: { type: 'dynamic', mass: 3 }, madeOf: 'steel' })).toBe(3);
    expect(weight(new PlaneGeometry(1, 1), [1, 1, 1], of('steel'))).toBeGreaterThan(0);
  });

  it('what is made of parts weighs all of them, each of its own stuff', () => {
    const hammer = new Group();
    hammer.userData = { holds: bodyOf(FALLS) };
    hammer.add(thing(box(), [0, 1, 0], [0.1, 0.1, 0.2], { madeOf: 'steel' }), thing(box(), [0, 0.8, 0], [0.04, 0.3, 0.04], { madeOf: 'wood' }));
    const falling = run(new Scene().add(floor(), hammer), 0.05);
    expect(falling.falling[0].body.mass).toBeCloseTo(7850 * 0.002 + 750 * 0.00048, 1);
  });

  it('what is made of parts weighs what the scene says, when it says so', () => {
    const hammer = new Group();
    hammer.userData = { holds: bodyOf({ rigidBody: { type: 'dynamic', mass: 3 } }) };
    hammer.add(thing(box(), [0, 1, 0], [0.1, 0.1, 0.2], { madeOf: 'steel' }));
    expect(run(new Scene().add(floor(), hammer), 0.05).falling[0].body.mass).toBe(3);
  });

  /** A ball of this rolls into a wooden one that lies still. How fast each goes just after. */
  function hit(stuff: string) {
    const rolling = thing(ball(), [-1, 0.1, 0], [0.2, 0.2, 0.2], of(stuff));
    const still = thing(ball(), [0, 0.1, 0], [0.2, 0.2, 0.2], of('wood'));
    const root = new Scene().add(floor(), rolling, still);
    const falling = run(root, 0.2);
    falling.push([-1.35, 0, 0], 1.8, 0.28, [3, 0]);
    run(root, 0.8, () => {}, falling);
    return place(still).x;
  }
  it('a steel ball sends a wooden one further than a foam one does', () => {
    expect(hit('steel')).toBeGreaterThan(hit('foam') + 0.3);
  });

  it('somebody who walks into a steel ball hardly moves it, and a foam one flies', () => {
    const after = (stuff: string) => {
      const one = thing(ball(), [0, 0.3, 0], [0.6, 0.6, 0.6], of(stuff));
      const root = new Scene().add(floor(), one);
      const falling = run(root, 0.2);
      falling.push([-0.5, 0, 0], 1.8, 0.28, [1.5, 0]);
      run(root, 1, () => {}, falling);
      return place(one).x;
    };
    expect(after('steel')).toBeLessThan(0.1);
    expect(after('foam')).toBeGreaterThan(0.8);
  });
});

describe('how it slides', () => {
  const slides = (stuff: string, ground: Said = {}) => {
    const block = thing(box(), [0, 0.25, 0], [0.5, 0.5, 0.5], { rigidBody: { type: 'dynamic', mass: 5 }, madeOf: stuff });
    const root = new Scene().add(floor(ground), block);
    const falling = run(root, 0.2);
    falling.push([-0.5, 0, 0], 1.8, 0.28, [2, 0]);
    run(root, 3, () => {}, falling);
    return place(block).x;
  };
  it('ice slides far, and rubber stops', () => {
    expect(slides('ice')).toBeGreaterThan(5 * slides('rubber'));
    expect(slides('wood', { madeOf: 'ice' })).toBeGreaterThan(5 * slides('wood'));
  });
});

describe('from the words of a scene', () => {
  const made = (object: string, before = '') => {
    const read = parseHolo(`composition "S" { ${before} object "It" { geometry: "sphere" ${object} } }`);
    const scene = new SceneIRCompiler().compileComposition(read.ast!) as unknown as { children: { id: string; props: Said }[] };
    return scene.children.find(({ id }) => id === 'It')!.props;
  };
  it.each([
    ['material: "rubber" @physics', 'rubber'],
    ['material: "Oak" @physics', 'wood'],
    ['material: "metal" @physics', 'steel'],
    ['material: "chrome"', 'steel'],
    ['material: { preset: "glass", color: "#aaddff" }', 'glass'],
    ['material: "fabric"', 'cloth'],
    ['material: "nebula"', undefined],
    ['material: "toString"', undefined],
    ['color: "#ff0000"', undefined],
  ])('%s', (words, stuff) => {
    expect((made(words).madeOf as Said | undefined)?.name).toBe(stuff);
  });

  it('a look the scene names itself does not say what it is made of, unless its name does', () => {
    expect(made('material: "Shiny red"', 'material "Shiny red" { color: "#ff0000" }').madeOf).toBeUndefined();
    expect(made('material: "Steel"', 'material "Steel" { color: "#889999" }')).toMatchObject({ madeOf: { name: 'steel' }, materialProps: { color: '#889999' } });
  });

  it('a ball falls as its word says, from the words to the bounce', () => {
    const read = (stuff: string) => bodyOf(made(`material: "${stuff}" @physics`));
    expect(read('rubber')).toMatchObject({ falls: true, density: 1100, bounce: 0.85, friction: 0.9 });
    expect(read('ice')).toMatchObject({ density: 917, bounce: 0.12, friction: 0.05 });
    expect(bodyOf(made('material: "steel" @physics(mass: 2, restitution: 0.3)'))).toMatchObject({ mass: 2, density: null, bounce: 0.3, friction: 0.6 });
  });

  it('nonsense numbers are not taken', () => {
    expect(bodyOf({ ...FALLS, madeOf: { density: 'heavy', restitution: NaN, friction: -4, youngsModulus: null } })).toMatchObject({ mass: 1, density: null, bounce: null, friction: 0, stiffness: 0 });
    expect(bodyOf({ ...FALLS, madeOf: { density: 1e30, restitution: 9 } })).toMatchObject({ density: 30_000, bounce: 0.95 });
  });
});
