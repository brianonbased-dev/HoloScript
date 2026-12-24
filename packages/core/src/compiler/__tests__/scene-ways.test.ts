/** The Ways of a world, as the scene data has them for whoever draws it. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';
import { WALK_AROUND, beyond, startWayOf } from '../SceneWays';

function scene(inside: string): R3FNode {
  const parsed = parseHolo(`composition "S" {\n object "Ball" { geometry: "sphere" @viewable { inside: [0, 0, 0] } }\n ${inside}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as R3FNode;
}
const WALK = 'way "Walk" { icon: "beach" @body {} @moves { walk, crouch: { label: "Duck" }, knead: { label: "Knead", icon: "hands", key: "k" } } }';
const TOUR = 'way "Tour" { @view { kind: "overview", also: "free" } }';

describe('ways in the scene data', () => {
  it('a world without any says nothing about them', () => {
    for (const key of ['ways', 'startWay', 'waysLeftOut']) expect(scene('')).not.toHaveProperty(key);
    expect(startWayOf(scene(''))).toBeNull();
  });
  it('have every move with the label and icon it is shown with', () => {
    const { ways } = scene(WALK);
    expect(ways).toEqual([
      {
        name: 'Walk', icon: 'beach', body: { control: 'drive' }, view: { kind: 'first_person', also: [] },
        moves: [{ name: 'walk', label: 'Walk', icon: 'walk' }, { name: 'crouch', label: 'Duck', icon: 'crouch' }, { name: 'knead', label: 'Knead', icon: 'hands', key: 'k' }],
      },
    ]);
  });
  it('people arrive in the one it says, or the first', () => {
    expect(startWayOf(scene(`${WALK} ${TOUR}`))!.name).toBe('Walk');
    expect(startWayOf(scene(`${WALK} ${TOUR} start_way: "tour"`))!.name).toBe('Tour');
  });
  it('a broken one is left out and said, and the others stay', () => {
    const read = scene(`${WALK} way "Bad" { @view { kind: "first_person" } } start_way: "Bad"`);
    expect(read.ways!.map(({ name }) => name)).toEqual(['Walk']);
    expect(read.startWay).toBe('Walk');
    expect(read.waysLeftOut).toEqual([expect.stringMatching(/^Way "Bad" has a first person view but no body/)]);
  });
  it('what a window cannot do of one is found', () => {
    const can = { views: ['first_person'], moves: ['walk'] };
    expect(beyond(WALK_AROUND, { ...can, moves: ['walk', 'run', 'jump'] })).toEqual({ moves: [] });
    expect(beyond(scene(WALK).ways![0], can)).toEqual({ moves: ['crouch'] });
    expect(beyond(scene(TOUR).ways![0], can)).toEqual({ view: 'overview', moves: [] });
    expect(beyond(scene('way "In" { @body { of: "Ball", control: "ride" } @view { kind: "inside" } }').ways![0], can)).toEqual({ view: 'inside', moves: [] });
    expect(beyond(scene('way "As" { @body { of: "Ball" } }').ways![0], can)).toEqual({ moves: [] });
  });
  it('a locked one says what opens it', () => {
    const [open, locked] = scene(`${WALK} way "Later" { locked_until: "reach: Ball" }`).ways!;
    expect(open).not.toHaveProperty('lockedUntil');
    expect(locked.lockedUntil).toEqual({ how: 'reach', what: 'Ball' });
  });
});
