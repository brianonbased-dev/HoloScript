/** A lid keeps the water in. What is expected is counted by hand: what the stove gives, the water, the lid and the air have. */
import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, CylinderGeometry, LatheGeometry, Mesh, MeshPhysicalMaterial, Scene, Sprite, Vector2, type BufferGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { lidOver } from '../utils/lid';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function thing(words: string, at: Three, shape: BufferGeometry): Mesh {
  const read = parseHolo(`composition "S" { object "It" { geometry: "box" ${words} } }`);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { props } = all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(shape, new MeshPhysicalMaterial({ color: '#888888' }));
  mesh.userData = { body: bodyOf(props), warmth: warmthOf(props) };
  mesh.position.set(...at);
  return mesh;
}
/** Open above, 12 cm high and 16 wide, its walls and its floor 5 mm. */
const POT = (at = 100) => {
  const line = [[0, 0], [0.08, 0], [0.08, 0.12], [0.075, 0.12], [0.075, 0.005], [0, 0.005]].map(([x, y]) => new Vector2(x, y));
  return thing(`material: "steel" temperature: ${at}`, [0, 0, 0], new LatheGeometry(line, 48));
};
const WATER = () => thing('material: "water" temperature: 100', [0, 0.045, 0], new CylinderGeometry(0.074, 0.074, 0.08, 32));
const STOVE = (at = 160) => thing(`material: "steel" temperature: ${at} stays_at: true`, [0, -0.05, 0], new BoxGeometry(0.4, 0.1, 0.4));
const LID = (at: Three = [0, 0.1225, 0], wide = 0.085, words = 'material: "steel" temperature: 20') => thing(words, at, new CylinderGeometry(wide, wide, 0.005, 48));
const AIR: Air = { temperature: 20, clock: 10 };
function run(root: Scene, seconds: number, heat = new Heat(), each: () => void = () => {}, air = AIR): Heat {
  for (let done = 0; done < seconds - 1e-6; done += 0.1 * air.clock) (heat.update(root, 0.1, air), each());
  return heat;
}
const steamOf = (heat: Heat) => heat.group.children.filter((one) => (one as Sprite).isSprite) as Sprite[];
const closed = (lid: Mesh) => {
  const [pot, water] = [POT(), WATER()];
  new Scene().add(pot, water, lid).updateWorldMatrix(true, true);
  return lidOver(water, [pot, water, lid])?.closed ?? 0;
};

describe('what closes a pot', () => {
  it('lies on the rim all round', () => {
    expect(closed(LID())).toBe(1);
  });
  it.each<[string, Three, number]>([
    ['held 3 cm above it', [0, 0.1525, 0], 0.085],
    ['too small for it', [0, 0.1225, 0], 0.06],
    ['beside it', [0.3, 0.1225, 0], 0.085],
  ])('is not one %s', (_what, at, wide) => {
    expect(closed(LID(at, wide))).toBe(0);
  });
  it('touches the pot with its rim, and not with all of its width', () => {
    const [pot, water, lid] = [POT(), WATER(), LID()];
    new Scene().add(pot, water, lid).updateWorldMatrix(true, true);
    expect(lidOver(water, [pot, water, lid])).toMatchObject({ mesh: lid, on: pot, rim: expect.closeTo(Math.PI * (0.08 ** 2 - 0.075 ** 2), 4) });
  });
  it('closes a part when it is pushed aside', () => {
    const part = closed(LID([0.04, 0.1225, 0]));
    expect(part).toBeGreaterThan(0.3);
    expect(part).toBeLessThan(0.8);
  });
  it('leaves a gap when it slants', () => {
    const lid = LID([0, 0.135, 0], 0.09);
    lid.rotation.z = 0.15;
    expect(closed(lid)).toBeLessThan(0.5);
  });
  it.each([['a last thin film', 0.0004, 0.005], ['up to the rim', 0.115, 0.005]])('is found over water that is %s', (_what, high, floor) => {
    const [pot, water, lid] = [POT(), WATER(), LID()];
    water.scale.y = high / 0.08;
    water.position.y = floor + high / 2;
    new Scene().add(pot, water, lid).updateWorldMatrix(true, true);
    expect(lidOver(water, [pot, water, lid])?.closed).toBe(1);
  });
  it('is nothing when the water stands in nothing', () => {
    const [water, lid] = [WATER(), LID([0, 0.0875, 0])];
    new Scene().add(water, lid).updateWorldMatrix(true, true);
    expect(lidOver(water, [water, lid])).toBeUndefined();
  });
});

describe('a lid on boiling water', () => {
  const pot = (lid?: Mesh, stove = 160, warm = 100) => {
    const water = WATER();
    const root = new Scene().add(STOVE(stove), POT(warm), water);
    return { water, root: lid ? root.add(lid) : root };
  };
  const lost = (at: number) => [pot(undefined, at), pot(LID(), at)].map(({ water, root }) => 1 - run(root, 6000).left(water)!);
  it('keeps most of the water in while it simmers', () => {
    const [open, shut] = lost(121);
    expect(open).toBeGreaterThan(0.05);
    expect(shut).toBeGreaterThan(0);
    expect(shut).toBeLessThan(open / 2);
  });
  it('and little of it when it boils hard: a hot lid lets it by', () => {
    const [open, shut] = lost(160);
    expect(shut).toBeLessThan(open);
    expect(shut).toBeGreaterThan(open * 0.8);
  });
  it('gets the heat of what turned back to water on it, and as hot as the steam', () => {
    // One step, in which all pots are as warm. One is open, one has a lid, and the water in the third makes no steam: its lid is only warmed by the rim.
    const [lid, other] = [LID(), LID()];
    const [open, shut, still] = [pot(undefined, 160, 130), pot(lid, 160, 130), pot(other, 160, 130)];
    still.water.userData.warmth.stays = true;
    const [a, b, c] = [open, shut, still].map(({ root }) => run(root, 1));
    const boiling = (Math.PI * 0.074 ** 2 * 0.08 * 1000 * 2_256_000) * 0.9936; // 32 sides are a little less than round
    const saved = (b.left(shut.water)! - a.left(open.water)!) * boiling;
    const got = (b.of(lid)! - c.of(other)!) * 7850 * 490 * Math.PI * 0.085 ** 2 * 0.005;
    expect(got).toBeGreaterThan(100);
    expect(saved / got).toBeCloseTo(1, 1);
    run(shut.root, 2000, b);
    // The rim of the pot is hotter than steam, and heats it a little more.
    expect(b.of(lid)!).toBeGreaterThan(95);
    expect(b.of(lid)!).toBeLessThan(b.of(shut.root.children[1])!);
  });
  it('that is cold for good lets nothing out', () => {
    const { water, root } = pot(LID(undefined, undefined, 'material: "copper" temperature: 5 stays_at: true'));
    const heat = run(root, 900);
    expect(heat.left(water)).toBeGreaterThan(0.999);
    expect(steamOf(heat)).toHaveLength(0);
  });
  it('lets no steam out while it is cold, and then at its rim', () => {
    const lid = LID();
    const { water, root } = pot(lid);
    const heat = run(root, 5);
    expect(heat.left(water)).toBeGreaterThan(0.999);
    expect(steamOf(heat)).toHaveLength(0);
    run(root, 1500, heat);
    const puffs = steamOf(heat);
    expect(puffs.length).toBeGreaterThan(0);
    const edge = new Box3().setFromObject(lid);
    for (const { position } of puffs) {
      expect(Math.hypot(position.x, position.z)).toBeGreaterThan(edge.max.x - 0.001);
      expect(position.y).toBeGreaterThanOrEqual(edge.min.y);
    }
  });
  it('pushed aside keeps in only what goes under it', () => {
    const cold = (x: number) => LID([x, 0.1225, 0], undefined, 'material: "copper" temperature: 5 stays_at: true');
    const [open, aside] = [pot(undefined, 160, 130), pot(cold(0.04), 160, 130)];
    const [all, some] = [open, aside].map(({ water, root }) => 1 - run(root, 1).left(water)!);
    expect(some / all).toBeCloseTo(1 - closed(cold(0.04)), 2);
  });
  it.each([['open', false, 160], ['with a lid', true, 160], ['open, on a low fire', false, 121], ['with a lid, on a low fire', true, 121]])('%s, it loses the same however fast heat goes', (_what, lid, at) => {
    const [slow, fast] = [10, 3000].map((clock) => {
      const { water, root } = pot(lid ? LID() : undefined, at);
      return 1 - run(root, 6000, new Heat(), undefined, { ...AIR, clock }).left(water)!;
    });
    expect(Math.abs(fast - slow)).toBeLessThan(0.02);
  });
  it('taken off, the steam rises from the water at once', () => {
    const lid = LID();
    const { water, root } = pot(lid);
    const heat = run(root, 5);
    lid.position.x = 1;
    run(root, 1, heat);
    expect(steamOf(heat).length).toBeGreaterThan(0);
    expect(Math.max(...steamOf(heat).map(({ position }) => Math.hypot(position.x, position.z)))).toBeLessThan(0.08);
    expect(heat.left(water)).toBeLessThan(1);
  });
  it('makes water of no more than there was steam', () => {
    const { water, root } = pot(LID(undefined, undefined, 'material: "copper" temperature: 5 stays_at: true'));
    let last = 1;
    const heat = new Heat();
    run(root, 600, heat, () => {
      expect(heat.left(water)!).toBeLessThanOrEqual(last + 1e-12);
      last = heat.left(water)!;
    });
  });
});
