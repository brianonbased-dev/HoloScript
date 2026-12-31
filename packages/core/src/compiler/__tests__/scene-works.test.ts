import { describe, expect, it } from 'vitest';
import { settleWorks, type SceneWork } from '../SceneWorks';
import type { SceneIRNode } from '../scene-ir-types';

const thing = (id: string, props: Record<string, unknown>, children: SceneIRNode[] = []): SceneIRNode => ({ type: 'mesh', id, props, children });
const gear = (id: string, teeth: number | number[], drives?: string, children?: SceneIRNode[]) => thing(id, { hsType: 'gear', teeth, size: 0.05, drives }, children);
/** `more` is what else is written on it. */
const pendulum = (more: Record<string, unknown> = {}, catches = '') => ({ ...thing('Pendulum', { hsType: 'cylinder', size: 0.01, pendulum: { length: 1 }, beats_remaining: 100, catches, ...more }), bound: { oscillating: 'going', beats_done: 'beats', beats_remaining: 'left' } });
/** The wheel that drives the pendulum is the one it catches, unless a test says another. */
const caught = (node: SceneIRNode): string | undefined => (node.props.drives === 'Pendulum' ? node.id : (node.children ?? []).map(caught).find(Boolean));
const scene = (...children: SceneIRNode[]): SceneIRNode => ({ type: 'group', id: '', props: {}, children });
const settled = (...children: SceneIRNode[]) => {
  const root = scene(...children);
  for (const { id, props } of children) if (id === 'Pendulum') props.catches ||= caught(root);
  settleWorks(root);
  return root.children!.map(({ props }) => props.works?.turn);
};

describe('one part drives another', () => {
  it('works the turns out from the teeth, and turns the next wheel the other way', () => {
    expect(settled(gear('Slow', 60, 'Small'), gear('Fast', 30, 'Pendulum', [gear('Small', 6)]), pendulum())).toEqual([[-1, 600], [1, 60], undefined]);
  });
  it('comes down as the drum lets out its line, and a line on the left turns the drum to the left', () => {
    const drum = thing('Drum', { hsType: 'cylinder', size: 0.02 });
    const line = (x: number) => thing('Weight', { hsType: 'cylinder', size: 0.1, height: 0.2, position: [x, 0, 0], drives: 'Drum', rigidBody: { mass: 5 } });
    expect(settled(gear('Wheel', 30, 'Pendulum', [drum]), line(-0.01), pendulum())[0]).toEqual([1, 60]);
    expect(settled(gear('Wheel', 30, 'Pendulum', [drum]), line(0.01), pendulum())[0]).toEqual([-1, 60]);
  });
  it.each([
    ['a name that is not there', [gear('A', 30, 'Pendulum'), gear('B', 30, 'C'), pendulum()], /no "C"/],
    ['two things with one name', [gear('A', 30, 'B'), gear('B', 30, 'Pendulum'), gear('B', 9), pendulum()], /two things called "B"/],
    ['a ring of wheels', [gear('A', 30, 'B'), gear('B', 30, 'A'), pendulum(), gear('C', 30, 'Pendulum', [gear('D', 8)]), gear('E', 9, 'A'), gear('F', 9, 'D')], /no pendulum|twice/],
    ['nothing to let it go', [gear('A', 30, 'B'), gear('B', 30)], /no pendulum/],
  ])('refuses %s', (_what, parts, why) => {
    expect(() => settled(...(parts as SceneIRNode[]))).toThrow(why);
  });
  const bound = (id: string, props: Record<string, unknown>, words: Record<string, string>): SceneIRNode => ({ ...thing(id, props), bound: words });
  const hammer = () => bound('Hammer', { hsType: 'cylinder', size: 0.01, height: 0.1, beats_remaining: 1248, strikes: 'Bell' }, { locked: 'held', beats_done: 'blows', beats_remaining: 'pull' });
  const bell = () => bound('Bell', { hsType: 'cylinder', radius: 0.03 }, { muted: 'muted' });
  const lever = (catches: string | undefined = 'Count') => bound('Lever', { hsType: 'cube', size: 0.01, position: [1, 0, 0], latch: {}, catches }, { engaged: 'caught' });
  const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const strike = (great: number, teeth = HOURS) => [
    bell(),
    gear('Great', great, 'Small', [gear('Count', teeth)]),
    gear('Pin wheel', 48, undefined, [gear('Small', 8), gear('Pins', 8, 'Hammer')]),
  ];
  const minutes = (x: number, y: number) => gear('Escape', 30, 'Pendulum', [thing('Pin', { hsType: 'cylinder', size: 0.01, position: [x, y, 0], drives: 'Lever' })]);
  const worksOf = (parts: SceneIRNode[], id: string): SceneWork => {
    settled(...parts);
    return parts.find((one) => one.id === id)!.props.works;
  };
  /** After how many blows the latch is over a gap. */
  const stops = ({ turn: [over, under], teeth: { arcs } }: NonNullable<SceneWork['counts']>) =>
    Array.from({ length: under }, (_, blows) => blows).filter((blows) => !arcs.some(([from, to]) => (Math.abs(blows * over) % under) / under > from && (Math.abs(blows * over) % under) / under < to));
  it('lets a hammer fall once for each pin, and stops it where the gaps of the count wheel are', () => {
    const { counts, lifts } = worksOf([...strike(78), hammer(), lever(), minutes(1, 0), pendulum()], 'Hammer');
    expect(counts).toMatchObject({ turn: [-1, 78], teeth: { way: -1 } });
    expect(stops(counts!)).toEqual([0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66]);
    expect(lifts).toEqual([{ train: 1, turn: [1, 60], past: 0 }]);
  });
  it('one tooth fewer and the gaps no longer come round in time', () => {
    const { counts } = worksOf([...strike(77), hammer(), lever(), minutes(1, 0), pendulum()], 'Hammer');
    expect(stops(counts!)).not.toEqual([0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66]);
  });
  it('goes by the lengths the scene lists, and only by how they compare', () => {
    const of = (teeth: number[]) => worksOf([...strike(10, teeth), hammer(), lever(), minutes(1, 0), pendulum()], 'Hammer').counts!;
    expect(stops(of([1, 2, 3, 4]))).toEqual([0, 1, 3, 6]);
    expect(of([10, 20, 30, 40])).toEqual(of([1, 2, 3, 4]));
    expect(() => of([1, 0, 3, 4])).toThrow(/"Count" needs from 5/);
  });
  it('knows how far a pin is past its lever', () => {
    expect(worksOf([...strike(78), hammer(), lever(), minutes(0, 1), pendulum()], 'Hammer').lifts![0].past).toBeCloseTo(0.25);
  });
  it('refuses a hammer that nothing would stop, and a latch that catches nothing', () => {
    expect(() => settled(...strike(78), hammer(), minutes(1, 0), lever('Escape'), pendulum())).toThrow(/one latch that catches a wheel of its own/);
    expect(() => settled(...strike(78), hammer(), minutes(1, 0), lever('Bell'), pendulum())).toThrow(/"Lever" needs a wheel to catch/);
  });
  it('refuses a pendulum that catches another wheel, or is drawn another length than it is', () => {
    const wheels = () => [gear('Slow', 60, 'Small'), gear('Fast', 30, 'Pendulum', [gear('Small', 6)])];
    expect(() => settled(...wheels(), pendulum({ catches: 'Slow' }))).toThrow(/has to catch "Fast"/);
    expect(() => settled(...wheels(), pendulum({ height: 1.2 }))).toThrow(/1 long and drawn 1.2 high/);
    const drawn = pendulum();
    settled(...wheels(), drawn);
    expect(drawn.props.height).toBe(1);
  });
  it('refuses a part that drives what it is fixed to: they are one piece', () => {
    expect(() => settled(gear('Wheel', 30, 'Pendulum', [gear('Small', 8, 'Wheel')]), pendulum())).toThrow(/they move as one piece/);
  });
  it('says which parts are one piece: not one that a click changes, or that the state moves', () => {
    const parts = [thing('Hand', { hsType: 'cube' }), { ...thing('Red', { hsType: 'cube' }), whenThen: [{ on: 'click', then: [{ of: 'this', look: 'color', to: { is: 'red' } }] }] } as SceneIRNode, bound('Tall', { hsType: 'cube' }, { height: 'tall' })];
    settled(gear('Wheel', 30, 'Pendulum', parts), thing('Box', { hsType: 'cube' }), pendulum());
    expect(parts.map(({ props }) => props.onePiece)).toEqual([true, undefined, undefined]);
  });
  const NEEDS = /needs from 5 to 1,000 teeth/;
  it.each([[3], [2000], [[1]], [[1, 0]], [5.5]])('teeth: %j on a wheel that is only looked at stops nothing, with or without a clock beside it', (teeth) => {
    const deco = gear('Deco', teeth as number);
    expect(settled(deco)).toEqual([undefined]);
    expect(deco.props.toothList).toBeUndefined();
    expect(settled(deco, gear('Wheel', 30, 'Pendulum'), pendulum())).toEqual([undefined, [1, 60], undefined]);
  });
  it('but a wheel that drives, is driven or is caught still has to be able to work', () => {
    expect(() => settled(gear('Few', 3, 'Pendulum'), pendulum())).toThrow(NEEDS);
    expect(() => settled(gear('Wheel', 30, 'Pendulum'), gear('B', 30, 'Few'), gear('Few', 3), pendulum())).toThrow(NEEDS);
    expect(() => settled(...strike(78, [1]), hammer(), lever(), minutes(1, 0), pendulum())).toThrow(NEEDS);
  });
  it('is not one piece with a part that an animation or a click deep inside an if moves', () => {
    const moved = { ...thing('Moved', { hsType: 'cube' }), animations: [{}] } as unknown as SceneIRNode;
    const asked = { ask: { of: 'this', look: 'visible', is: true }, yes: [{ of: 'Red', look: 'color', to: { is: 'red' } }], no: [{ of: 'Swung', play: 'open' }] };
    const parts = [moved, thing('Red', { hsType: 'cube' }), thing('Swung', { hsType: 'cube' }), thing('Hand', { hsType: 'cube' })];
    settled(gear('Wheel', 30, 'Pendulum', parts), { ...thing('Box', { hsType: 'cube' }), whenThen: [{ on: 'click', then: [asked] }] } as SceneIRNode, pendulum());
    expect(parts.map(({ props }) => props.onePiece)).toEqual([undefined, undefined, undefined, true]);
  });
  it('leaves a scene without it alone', () => {
    const root = scene(thing('Box', { hsType: 'cube' }), thing('Gear', { hsType: 'gear' }));
    const before = JSON.stringify(root);
    settleWorks(root);
    expect(JSON.stringify(root)).toBe(before);
  });
});
