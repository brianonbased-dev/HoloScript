/** How things dry and get dew. Each thing that it goes by is changed alone here, and what is expected is counted by hand. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, CylinderGeometry, LatheGeometry, Mesh, MeshPhysicalMaterial, Scene, Vector2, type BufferGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { dampOn, fullAt } from '../utils/damp';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { lidOver } from '../utils/lid';
import { windOf } from '../utils/wind';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function thing(words: string, at: Three, shape: BufferGeometry): Mesh {
  const read = parseHolo(`composition "S" { object "It" { geometry: "box" ${words} } }`);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { props } = all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(shape, new MeshPhysicalMaterial({ color: '#888888' }));
  mesh.userData = { body: bodyOf(props), warmth: warmthOf(props), wind: windOf(props) };
  mesh.position.set(...at);
  return mesh;
}
const box = (words: string, size: Three, at: Three = [0, 0, 0]) => thing(words, at, new BoxGeometry(...size));
/** Deep and wide, so that it stays as warm as it is while it is looked at. */
const WATER = (at = 20, size: Three = [1, 1, 1]) => box(`material: "water" temperature: ${at}`, size);
const AIR: Air = { temperature: 20, clock: 1, humidity: 50 };
function run(root: Scene, seconds: number, air: Partial<Air> = {}, heat = new Heat()): Heat {
  const now = { ...AIR, ...air };
  const each = 0.1 * now.clock;
  for (let done = 0; done < seconds - each / 1e6; done += each) heat.update(root, 0.1, now);
  return heat;
}
/** The kilos that dry off a cubic metre of water in ten minutes. */
const dried = (water: Mesh, air: Partial<Air> = {}, ...more: Mesh[]) => (1 - run(new Scene().add(water, ...more), 600, air).left(water)!) * 1000;
/** The watts that dry a square metre, by hand: 5 a degree in still air, 66 pascals to a degree. */
const watts = (water: number, humidity: number, air = 20) => (5 / 66) * (fullAt(water) - (humidity / 100) * fullAt(air));

describe('how much air can hold', () => {
  it.each([[0, 611], [20, 2339], [60, 19_946], [100, 101_325]])('at %i °C is %i pascals, as tables have it', (at, pascals) => {
    expect(fullAt(at) / pascals).toBeGreaterThan(0.97);
    expect(fullAt(at) / pascals).toBeLessThan(1.03);
  });
});

describe('water dries', () => {
  it('as much as goes by hand, and not more or less', () => {
    expect(dried(WATER()) / ((watts(20, 50) * 600) / 2_453_780)).toBeCloseTo(1, 1);
  });
  it('about as fast as a still pool does: 0.066 to 0.089 watts for each pascal', () => {
    const each = (dried(WATER(), { humidity: 0 }) * 2_453_780) / 600 / fullAt(20);
    expect(each).toBeGreaterThan(0.066);
    expect(each).toBeLessThan(0.089);
  });
  it('faster when it is warmer, and nothing else is changed', () => {
    const [cool, warm] = [dried(WATER(20)), dried(WATER(40))];
    expect(warm / cool).toBeCloseTo(((watts(40, 50) / watts(20, 50)) * 2_453_780) / 2_406_560, 0);
  });
  it('slower when the air is damper, and not at all in air that is full', () => {
    const [dry, half, damp, full] = [0, 50, 80, 100].map((humidity) => dried(WATER(), { humidity }));
    expect(half / dry).toBeCloseTo(0.5, 1);
    expect(damp / dry).toBeCloseTo(0.2, 1);
    expect(full).toBeLessThan(1e-6);
  });
  it('faster in wind, by as much as wind carries more heat off, and in full air not even then', () => {
    const fan = () => box('@wind(direction: [1, 0, 0], strength: 5, radius: 4)', [0.2, 2, 2], [-2, 0, 0]);
    const more = 1 + (3.4 * Math.sqrt(5)) / 5;
    expect(dried(WATER(), {}, fan()) / dried(WATER()) / more).toBeCloseTo(1, 1);
    expect(dried(WATER(), { humidity: 100 }, fan())).toBeLessThan(1e-6);
  });
  it('twice as much from twice the surface, however deep it is', () => {
    const one = dried(WATER());
    expect((dried(WATER(20, [2, 1, 1])) * 2) / one).toBeCloseTo(2, 1);
    expect((dried(WATER(20, [1, 0.5, 1])) * 0.5) / one).toBeCloseTo(1, 1);
  });
  it('not by time alone, nor when it is said to last', () => {
    expect(dried(WATER(), { humidity: undefined })).toBe(0);
    expect(dried(box('material: "water" temperature: 60 stays_at: true', [1, 1, 1]))).toBe(0);
  });
  it('and loses the heat that dried it', () => {
    const [dry, full] = [0, 100].map((humidity) => {
      const water = WATER();
      const heat = run(new Scene().add(water), 600, { humidity });
      return [heat.of(water)!, 1 - heat.left(water)!];
    });
    const gone = (full[0] - dry[0]) * 1000 * 4186;
    expect(gone / (dry[1] * 1000 * 2_453_780)).toBeCloseTo(1, 1);
  });
  it('and so gets as cool as a wet thermometer, no cooler', () => {
    const film = WATER(20, [1, 0.003, 1]);
    const at = run(new Scene().add(film), 3600).of(film)!;
    expect(at).toBeLessThan(18);
    // 9.3 °C is where the air holds what it has: nothing dries cooler than that.
    expect(at).toBeGreaterThan(9.3);
  });
  it('a puddle away, sooner on a dry day than on a damp one', () => {
    const [dry, damp] = [30, 80].map((humidity) => {
      const puddle = WATER(20, [0.4, 0.003, 0.4]);
      const root = new Scene().add(box('material: "stone"', [3, 0.1, 3], [0, -0.0515, 0]), puddle);
      const heat = new Heat();
      let hours = 0;
      while (heat.left(puddle) !== 0 && hours < 400) (run(root, 3600, { humidity, clock: 600 }, heat), hours++);
      return [hours, puddle.visible];
    });
    expect(dry[0]).toBeGreaterThan(10);
    expect(damp[0]).toBeGreaterThan((dry[0] as number) * 2);
    expect(damp[0]).toBeLessThan(400);
    expect([dry[1], damp[1]]).toEqual([false, false]);
  });
  it('and is seen less and less as the last of it goes, and as before when the scene has it anew', () => {
    const [puddle, deep] = [WATER(20, [0.4, 0.004, 0.4]), WATER(20, [0.4, 0.1, 0.4])];
    deep.position.x = 2;
    const root = new Scene().add(puddle, deep);
    const seen = (one: Mesh) => (one.material as MeshPhysicalMaterial).opacity;
    const heat = new Heat();
    const all: [number, number][] = [];
    while (heat.left(puddle) !== 0 && all.length < 1000) {
      run(root, 3600, { clock: 600 }, heat);
      if (heat.left(puddle)) all.push([heat.left(puddle)!, seen(puddle)]);
    }
    for (const [left, clear] of all) expect(clear).toBeCloseTo(Math.min(1, (left * 0.004) / 0.003), 1);
    expect(all.at(-1)![1]).toBeLessThan(0.2);
    expect(seen(deep)).toBe(1);
    heat.stop();
    expect([seen(puddle), (puddle.material as MeshPhysicalMaterial).transparent, puddle.visible]).toEqual([1, false, true]);
  });
  it.each([20, 60])('at %i °C as much, however fast heat goes', (at) => {
    const [slow, fast] = [10, 3000].map((clock) => {
      const film = WATER(at, [1, 0.003, 1]);
      const plate = box(`material: "steel" temperature: ${at} stays_at: true`, [1, 0.1, 1], [0, -0.0515, 0]);
      return 1 - run(new Scene().add(film, plate), 1200, { clock }).left(film)!;
    });
    expect(slow).toBeGreaterThan(0.01);
    expect(fast / slow).toBeCloseTo(1, 1);
  });
});

describe('a thin film', () => {
  it('that cools while it dries dries as much, in short steps and in long ones', () => {
    const [short, long] = [1, 100].map((clock) => {
      const film = WATER(60, [1, 0.0005, 1]);
      return 1 - run(new Scene().add(film), 60, { clock }).left(film)!;
    });
    expect(short).toBeGreaterThan(0.02);
    expect(long / short).toBeCloseTo(1, 1);
  });
});

describe('the pool that ice leaves', () => {
  it('dries too, and is gone', () => {
    const ice = box('material: "ice" temperature: 0', [0.04, 0.04, 0.04], [0, 0.02, 0]);
    const floor = box('material: "stone"', [2, 0.1, 2], [0, -0.05, 0]);
    const root = new Scene().add(floor, ice);
    const heat = run(root, 40_000, { clock: 600 });
    expect(heat.left(ice)).toBe(0);
    expect(heat.group.children).toHaveLength(1);
    run(root, 600_000, { clock: 6000 }, heat);
    expect(heat.group.children).toHaveLength(0);
  });
  it('loses as much, however fast heat goes', () => {
    const wide = (clock: number) => {
      const ice = box('material: "ice" temperature: 0', [0.04, 0.04, 0.04], [0, 0.02, 0]);
      const root = new Scene().add(box('material: "steel" temperature: 60 stays_at: true', [2, 0.1, 2], [0, -0.05, 0]), ice);
      const heat = run(root, 3000, { clock: 10 });
      expect(heat.left(ice)).toBe(0);
      run(root, 3000, { clock }, heat);
      return (heat.group.children[0] as Mesh).scale.x;
    };
    expect(Math.abs(wide(3000) / wide(10) - 1)).toBeLessThan(0.01);
  });
});

describe('dew', () => {
  const melts = (humidity?: number) => {
    const ice = box('material: "ice" temperature: 0', [0.1, 0.1, 0.1]);
    return 1 - run(new Scene().add(ice), 1200, { humidity }).left(ice)!;
  };
  it('melts ice sooner in damp air, and dry air keeps it a little longer', () => {
    const [none, dry, half, damp] = [undefined, 10, 50, 80].map(melts);
    expect(dry).toBeLessThan(none);
    // Ice in a room of 20 °C gets 5 watts a degree by air and about 4.6 by light.
    const by = (humidity: number) => 1 - watts(0, humidity) / (9.6 * 20);
    expect(half / none / by(50)).toBeCloseTo(1, 1);
    expect(damp / none / by(80)).toBeCloseTo(1, 1);
  });
  it('warms what is colder than it falls at, and nothing that is warmer', () => {
    const steel = (at: number, humidity: number) => {
      const cube = box(`material: "steel" temperature: ${at}`, [0.05, 0.05, 0.05]);
      return run(new Scene().add(cube), 300, { humidity }).of(cube)!;
    };
    // The air of 20 °C and 50 % leaves dew below 9.3 °C.
    expect(steel(2, 50)).toBeGreaterThan(steel(2, 0) + 0.1);
    expect(steel(12, 50)).toBe(steel(12, 0));
    expect(steel(90, 100)).toBe(steel(90, 0));
  });
  it('is nothing for a dry thing, whatever else there is', () => {
    expect(dampOn(30, false, 5, AIR)).toBeUndefined();
    expect(dampOn(30, true, 5, AIR)).toBeDefined();
    expect(dampOn(5, false, 5, AIR)!.now).toBeGreaterThan(5);
  });
});

describe('when it is worked out', () => {
  const cold = () => box('material: "ice"', [0.1, 0.1, 0.1]);
  it('ice in a scene that says nothing of warmth or damp stays as it is', () => {
    const ice = cold();
    expect(run(new Scene().add(ice), 100, { clock: 1000 }).left(ice)).toBeUndefined();
  });
  it('and goes when the scene says how damp it is', () => {
    const ice = cold();
    expect(run(new Scene().add(ice), 1000, { clock: 100, asked: true }).left(ice)).toBeLessThan(1);
  });
});

describe('a pot', () => {
  it('that a lid covers in part dries only as far as it is open', () => {
    const line = [[0, 0], [0.08, 0], [0.08, 0.12], [0.075, 0.12], [0.075, 0.01], [0, 0.01]].map(([x, y]) => new Vector2(x, y));
    const lost = (aside?: number) => {
      const water = thing('material: "water" temperature: 60', [0, 0.0535, 0], new CylinderGeometry(0.0745, 0.0745, 0.085, 48));
      const root = new Scene().add(thing('material: "steel" temperature: 60', [0, 0, 0], new LatheGeometry(line, 48)), water);
      const lid = thing('material: "copper" temperature: 5 stays_at: true', [aside ?? 0, 0.1225, 0], new CylinderGeometry(0.085, 0.085, 0.005, 48));
      if (aside !== undefined) root.add(lid);
      root.updateWorldMatrix(true, true);
      const heat = run(root, 100);
      return [1 - heat.left(water)!, lidOver(water, root.children as Mesh[])?.closed ?? 0];
    };
    const [[open], [part, closed], [shut]] = [lost(), lost(0.04), lost(0)];
    expect(closed).toBeGreaterThan(0.3);
    expect(closed).toBeLessThan(0.8);
    expect(part / open / (1 - closed)).toBeCloseTo(1, 1);
    expect(shut).toBe(0);
  });

  /** 3.8 litres in a pot 24 cm wide, and the seconds they take to boil on a stove that a lid lets do it in about 12 minutes. */
  const boils = (lid: boolean, humidity: number | undefined) => {
    const line = [[0, 0], [0.122, 0], [0.122, 0.12], [0.12, 0.12], [0.12, 0.01], [0, 0.01]].map(([x, y]) => new Vector2(x, y));
    const pot = thing('material: "steel" temperature: 20', [0, 0, 0], new LatheGeometry(line, 48));
    const water = thing('material: "water" temperature: 20', [0, 0.0535, 0], new CylinderGeometry(0.1195, 0.1195, 0.085, 48));
    const stove = box('material: "steel" temperature: 500 stays_at: true', [0.1005, 0.1, 0.1005], [0, -0.05, 0]);
    const root = new Scene().add(stove, pot, water);
    if (lid) root.add(thing('material: "steel" temperature: 20', [0, 0.1225, 0], new CylinderGeometry(0.125, 0.125, 0.004, 48)));
    const heat = new Heat();
    let seconds = 0;
    while ((heat.of(water) ?? 0) < 99.9 && seconds < 6000) (heat.update(root, 0.1, { temperature: 20, clock: 20, humidity }), (seconds += 2));
    return seconds;
  };
  it('gives its steam back where it meets a lid, by how wide the water is and how thick the lid', () => {
    const lost = (lid: boolean) => {
      const water = thing('material: "water" temperature: 100', [0, 0.05, 0], new CylinderGeometry(0.1, 0.1, 0.1, 48));
      const line = [[0.1, 0], [0.102, 0], [0.102, 0.12], [0.1, 0.12], [0.1, 0]].map(([x, y]) => new Vector2(x, y));
      const root = new Scene().add(box('material: "steel" temperature: 300 stays_at: true', [0.3, 0.1, 0.3], [0, -0.05, 0]), thing('material: "steel" temperature: 100', [0, 0, 0], new LatheGeometry(line, 48)), water);
      if (lid) root.add(thing('material: "steel" temperature: 99 stays_at: true', [0, 0.1225, 0], new CylinderGeometry(0.105, 0.105, 0.004, 48)));
      const heat = new Heat();
      for (let i = 0; i < 20; i++) heat.update(root, 0.1, { temperature: 100, clock: 10 });
      return (1 - heat.left(water)!) * Math.PI * 0.1 ** 2 * 0.1 * 1000;
    };
    // As wide as the square round it. 10,000 watts a square metre and degree for the film, and half the lid, one degree colder.
    const watts = 0.2 ** 2 / (1 / 10_000 + 0.002 / 50);
    expect(((lost(false) - lost(true)) * 2_256_000) / 20 / watts).toBeCloseTo(1, 1);
  });
  it('boils sooner with a lid', () => {
    const [shut, open] = [boils(true, 50), boils(false, 50)];
    expect(shut / 60).toBeCloseTo(12, 0);
    // A real one took 12 minutes with a lid and about 13¼ without.
    expect(open / 60).toBeGreaterThan(12.4);
    expect(open / 60).toBeLessThan(13.5);
  });
});
