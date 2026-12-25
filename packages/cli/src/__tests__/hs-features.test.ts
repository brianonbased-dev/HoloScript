import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runHsTests } from '../hs/test-command';

/**
 * One small program per language feature the portable engine runs, each with an answer known in
 * advance. `holds` must pass and `broken` states a false answer that must fail, so a feature that
 * returned the same thing for everything could not satisfy both.
 */
const FEATURES: Array<{ feature: string; source: string; holds: string; broken: string }> = [
  {
    feature: 'not',
    source: `function stale(fresh: bool): bool { return !fresh }`,
    holds: `!stale(true) && stale(false) && !(1 > 2)`,
    broken: `stale(true)`,
  },
  {
    feature: 'negation of a value',
    source: `function below(n: i32): i32 { return -n }`,
    holds: `below(5) == -5 && -below(5) == 5`,
    broken: `below(5) == 5`,
  },
  {
    feature: 'true/false comparison',
    source: `function disagree(a: bool, b: bool): bool { return a != b }`,
    holds: `disagree(true, false) == true && disagree(true, true) == false`,
    broken: `disagree(false, false) == true`,
  },
  {
    feature: 'text comparison',
    source: `function advice(mode: i32): string { if (mode == 1) { return "heat" } return "off" }`,
    holds: `advice(1) == "heat" && advice(2) != "heat"`,
    broken: `advice(1) == "Heat"`,
  },
  {
    feature: 'whole-number division',
    source: `function half(n: i32): i32 { return n / 2 }`,
    holds: `half(7) == 3 && half(-7) == -3 && half(8) == 4`,
    broken: `half(-7) == -4`,
  },
  {
    feature: 'remainder',
    source: `function left_over(n: i32, by: i32): i32 { return n % by }`,
    holds: `left_over(7, 2) == 1 && left_over(-7, 2) == -1 && left_over(-4, 2) == 0`,
    broken: `left_over(-7, 2) == 1`,
  },
  {
    feature: 'records the short way',
    source: `struct Size { w: i32, h: i32 }
      struct Box { size: Size, open: bool }
      function make(w: i32): Size { return Size(w, 2) }
      function area(s: Size): i32 { return s.w * s.h }
      function twice(s: Size): i32 { return area(s) + area(s) }
      function wrap(s: Size): Box { return Box(s, true) }
      function total(): i32 {
        let s: Size = make(3)
        let b: Box = wrap(s)
        let inner: Size = b.size
        if (!b.open) { return 0 }
        return twice(s) + inner.w + b.size.h
      }`,
    holds: `total() == 17`,
    broken: `total() == 12`,
  },
  {
    feature: 'records by reference',
    source: `struct Device { fan: bool, low: i32 }
      function has_fan(d: &Device): bool { return d.fan }
      function low(d: &Device): i32 { return d.low }
      function ask(): i32 {
        slot d: Device = Device(true, 40)
        if (has_fan(&d)) { return low(&d) }
        return 0
      }`,
    holds: `ask() == 40`,
    broken: `ask() == 0`,
  },
  {
    feature: 'lists the short way',
    source: `function sum(v: &[i32]): i32 { return v[0] + v[1] }
      function also(v: &[i32]): i32 { return load(v[0]) + load(v[1]) }
      function add(): i32 { let b: [i32] = buffer(2, 4) return sum(&b) + also(&b) }`,
    holds: `add() == 16`,
    broken: `add() == 8`,
  },
  {
    feature: 'named choices',
    source: `enum Action { Feed, Wait, Discard }
      function on_missed(days: i32): Action {
        if (days >= 4) { return Discard }
        if (days >= 1) { return Action.Feed }
        return Wait
      }
      struct Plan { next: Action, days: i32 }
      function plan(days: i32): Plan { return Plan(on_missed(days), days) }
      function planned(days: i32): bool { let p: Plan = plan(days) return p.next == Discard }`,
    holds: `on_missed(4) == Discard && on_missed(1) == Feed && on_missed(0) != Feed && planned(4)`,
    broken: `on_missed(0) == Action.Discard`,
  },
  {
    feature: 'a state machine beside the rules',
    source: `state_machine Heat { initial: "idle" states: { "idle": { entry: "wait" } } }
      function limit(): i32 { return 68 }`,
    holds: `limit() == 68`,
    broken: `limit() == 0`,
  },
];

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'hs-features-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const write = (name: string, source: string): string => {
  const file = path.join(folder, name);
  writeFileSync(file, source);
  return file;
};

describe('features of typed .hs on the portable engine', () => {
  it.each(FEATURES)('runs $feature', async ({ source, holds, broken }) => {
    const file = write(
      'feature.test.hs',
      `${source}
      export function test_holds(): bool { return ${holds} }
      export function test_broken(): bool { return ${broken} }`
    );
    const report = await runHsTests(file);
    expect(report.checks).toEqual([
      { file, name: 'test_holds', verdict: 'passed' },
      { file, name: 'test_broken', verdict: 'failed', reason: 'returned false' },
    ]);
  });

  it('runs a policy split across files, keeping private names apart', async () => {
    write(
      'limits.hs',
      `function base(): i32 { return 60 } export function limit(): i32 { return base() + 8 }`
    );
    write(
      'policy.hs',
      `import { limit as top } from "./limits.hs"
       export struct Reading { temp: i32 }
       export enum Verdict { Cold, Fine }
       function base(): i32 { return 1 }
       export function judge(r: Reading): Verdict { if (r.temp + base() < top()) { return Cold } return Fine }`
    );
    const file = write(
      'policy.test.hs',
      `import { Reading, Verdict, judge } from "./policy.hs"
       export function test_cold(): bool { return judge(Reading(66)) == Cold }
       export function test_edge(): bool { return judge(Reading(67)) == Verdict.Fine }
       export function test_wrong(): bool { return judge(Reading(67)) == Cold }`
    );
    const report = await runHsTests(file);
    expect(report.checks.map(({ name, verdict }) => [name, verdict])).toEqual([
      ['test_cold', 'passed'],
      ['test_edge', 'passed'],
      ['test_wrong', 'failed'],
    ]);
  });

  it('names every part that is not run', async () => {
    const file = write(
      'scene.test.hs',
      `composition "Home" { orb thermostat { temp: 68 } }
state_machine Heat { initial: "idle" }
export function test_ok(): bool { return true }`
    );
    const report = await runHsTests(file);
    expect(report.passed).toBe(1);
    expect(report.skipped.map(({ part }) => part)).toEqual([
      'composition "Home" (line 1)',
      'state machine "Heat" (line 2)',
    ]);
  });

  it.each([
    [
      'division by zero',
      `function d(n: i32): i32 { return 1 / n }`,
      `d(0) == 0`,
      'division by zero',
    ],
    [
      'remainder by zero',
      `function d(n: i32): i32 { return 1 % n }`,
      `d(0) == 0`,
      'division by zero',
    ],
    [
      'an overflowing division',
      `function d(n: i32): i32 { return -2147483648 / n }`,
      `d(-1) == 0`,
      'does not fit in i32',
    ],
    [
      'a choice compared with a number',
      `enum A { X, Y } function f(): A { return Y }`,
      `f() == 1`,
      'compares two different things',
    ],
    [
      'a choice compared with another kind of choice',
      `enum A { X } enum B { Y } function f(): A { return X }`,
      `f() == Y`,
      'compares two different things',
    ],
    [
      'a choice name shared by two enums',
      `enum A { X } enum B { X } function f(): A { return A.X }`,
      `f() == X`,
      'more than one enum',
    ],
    [
      'a number given where a choice belongs',
      `enum A { X } function f(a: A): bool { return a == X }`,
      `f(0)`,
      'incompatible type',
    ],
    ['an ordering between choices', `enum A { X, Y }`, `X < Y`, 'only `==` and `!=`'],
  ])('refuses %s instead of guessing', async (_what, source, expression, reason) => {
    const file = write(
      'refused.test.hs',
      `${source}\nexport function test_x(): bool { return ${expression} }`
    );
    const report = await runHsTests(file);
    expect(report.checks).toHaveLength(1);
    expect(report.checks[0].verdict).toBe('could-not-run');
    expect(report.checks[0].reason).toContain(reason);
  });

  it('lets a local name hide a choice of the same name', async () => {
    const file = write(
      'shadow.test.hs',
      `enum A { X, Y }
       function same(X: i32): bool { return X == 7 }
       export function test_x(): bool { return same(7) }`
    );
    expect((await runHsTests(file)).passed).toBe(1);
  });

  it('still asks for an explicit copy of a record that can change', async () => {
    const file = write(
      'slot.test.hs',
      `struct R { a: i32 }
       function read(r: R): i32 { return r.a }
       export function test_x(): bool { slot r: R = R(1) return read(r) == 1 }`
    );
    const report = await runHsTests(file);
    expect(report.checks[0].verdict).toBe('could-not-run');
    expect(report.checks[0].reason).toContain('move(r)');
  });
});
