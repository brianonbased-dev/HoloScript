/** A shut valve lets nothing through, and what it cuts off is named instead of given a pressure. */
import { describe, expect, it } from 'vitest';
import { HydraulicSolver, type HydraulicNode, type HydraulicValve } from '../HydraulicSolver';

type Way = [string, string, string];
const junction = (id: string, demand = 0, elevation = 0): HydraulicNode => ({ id, type: 'junction', demand, elevation });
const TANK: HydraulicNode = { id: 'tank', type: 'reservoir', head: 50 };

function network(nodes: HydraulicNode[], connections: Way[], openings: Record<string, number>, more: HydraulicValve[] = []) {
  const valves = Object.entries(openings).map(([pipe, opening]) => ({ id: `v-${pipe}`, pipe, position: 0.5, opening }));
  const solver = new HydraulicSolver({
    pipes: connections.map(([, id]) => ({ id, diameter: 0.1, length: 100, roughness: 1e-4 })),
    nodes,
    connections,
    valves: [...valves, ...more],
    maxIterations: 500,
    convergence: 1e-9,
  });
  const read = () => {
    const { converged } = solver.solve();
    const flows = Object.fromEntries(connections.map(([, id], i) => [id, solver.getFlowRates()[i] * 1000]));
    const heads = Object.fromEntries(nodes.map(({ id }, i) => [id, solver.getPressureField()[i]]));
    return { flows, heads, converged, unserved: solver.getStats().unserved };
  };
  return { solver, read };
}
const LINE: Way[] = [['tank', 'a', 'mid'], ['mid', 'b', 'tap']];
const lineNodes = () => [TANK, junction('mid', 0.001), junction('tap', 0.003, 7)];

describe('a shut valve', () => {
  it('lets nothing through where there is one way, and the tap behind it is unserved', () => {
    const { flows, heads, converged, unserved } = network(lineNodes(), LINE, { b: 0 }).read();
    expect(flows.b).toBe(0);
    expect(flows.a).toBeCloseTo(1, 6); // only what the junction before it takes
    expect(unserved).toEqual(['tap']);
    expect(heads.tap).toBe(7); // an empty pipe: its elevation, and no pressure over that
    expect(heads.mid).toBeGreaterThan(49);
    expect(converged).toBe(true);
  });

  it('cuts off all that is behind it, with nothing flowing between them', () => {
    const { flows, unserved } = network(lineNodes(), LINE, { a: 0 }).read();
    expect(flows).toEqual({ a: 0, b: 0 });
    expect(unserved).toEqual(['mid', 'tap']);
  });

  it('names no junction that asks for no water', () => {
    expect(network([TANK, junction('mid'), junction('tap', 0.003)], LINE, { a: 0 }).read().unserved).toEqual(['tap']);
  });

  it('sends the water round where there is another way, and the tap is served in full', () => {
    const ring: Way[] = [...LINE, ['tank', 'c', 'tap']];
    const { flows, heads, unserved } = network(lineNodes(), ring, { b: 0 }).read();
    expect(flows.b).toBe(0);
    expect(flows.a).toBeCloseTo(1, 6);
    expect(flows.c).toBeCloseTo(3, 6);
    expect(heads.tap).toBeGreaterThan(49);
    expect(unserved).toEqual([]);
  });

  it('leaves a loop that is cut off without any flow, and solves the rest', () => {
    const nodes = [TANK, junction('mid', 0.001), junction('x', 0.002), junction('y', 0.002), junction('z', 0.001)];
    const ways: Way[] = [['tank', 'a', 'mid'], ['mid', 'b', 'x'], ['x', 'c', 'y'], ['y', 'd', 'z'], ['z', 'e', 'x']];
    const { flows, unserved } = network(nodes, ways, { b: 0 }).read();
    expect([flows.b, flows.c, flows.d, flows.e]).toEqual([0, 0, 0, 0]);
    expect(flows.a).toBeCloseTo(1, 6);
    expect(unserved).toEqual(['x', 'y', 'z']);
  });

  it('counts when it is the second valve on a pipe', () => {
    const second = { id: 'second', pipe: 'b', position: 0.9, opening: 0 };
    const { flows, unserved } = network(lineNodes(), LINE, { b: 1 }, [second]).read();
    expect(flows.b).toBe(0);
    expect(unserved).toEqual(['tap']);
  });

  it.each([['one way', LINE], ['a ring', [...LINE, ['tank', 'c', 'tap']] as Way[]]])('can be shut and opened again, with %s', (_, ways) => {
    const { solver, read } = network(lineNodes(), ways, { b: 1 });
    const before = read();
    solver.setValveOpening('v-b', 0);
    expect(read().flows.b).toBe(0);
    solver.setValveOpening('v-b', 1);
    expect(read()).toEqual(before);
    expect(before.unserved).toEqual([]);
    expect(Math.abs(before.flows.b)).toBeGreaterThan(0.1);
  });
});

describe('what is not shut', () => {
  it('still gets all its water through a valve that is nearly shut, at a loss of head', () => {
    const wide = network(lineNodes(), LINE, { b: 1 }).read();
    const { flows, heads, unserved } = network(lineNodes(), LINE, { b: 0.1 }).read();
    expect(flows.b).toBeCloseTo(3, 6);
    expect(heads.tap).toBeLessThan(wide.heads.tap);
    expect(unserved).toEqual([]);
  });

  it('counts a junction that puts water in as a source', () => {
    const { flows, unserved } = network([junction('spring', -0.003), junction('mid'), junction('tap', 0.003)], [['spring', 'a', 'mid'], ['mid', 'b', 'tap']], {}).read();
    expect(flows.b).toBeCloseTo(3, 6);
    expect(unserved).toEqual([]);
  });

  it('has a source more once a junction starts to put water in', () => {
    const { solver, read } = network([TANK, junction('mid'), junction('tap', 0.003), junction('spring')], [['tank', 'a', 'mid'], ['mid', 'b', 'tap'], ['tap', 'c', 'spring']], { b: 0 });
    expect(read().unserved).toEqual(['tap']);
    solver.setDemand('spring', -0.003);
    const { flows, unserved } = read();
    expect(Math.abs(flows.c)).toBeCloseTo(3, 6);
    expect(unserved).toEqual([]);
  });
});
