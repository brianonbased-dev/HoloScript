import { describe, expect, it } from 'vitest';

import { HoloScriptFormatter } from '../index';

const format = (source: string): string => new HoloScriptFormatter().format(source, 'hs').formatted;

describe('typed .hs policy', () => {
  it('leaves tidy policy exactly as it is', () => {
    const tidy = `/**
 * Fuel rule.
 *   Units: percent.
 */
struct Reading {
  fuel_pct: i32
  running: bool
}

// A brace in a comment { does not open a block.
export function runtime_minutes(fuel_pct: i32): i32 {
  if (fuel_pct < 15) {
    return 0
  } else {
    if (fuel_pct > 90) {
      return 200
    }
  }
  let label: string = "a } in text"
  return fuel_pct * 2
}

function longer<'a, 'b>(left: &'a [i32], right: &'b [i32]): i32 {
  return load(left[0])
}

export function may_run(r: Reading): bool {
  let enough: bool =
    r.fuel_pct >= 15
  return enough
    && !r.running
    && runtime_minutes(
      r.fuel_pct
    ) > 0
}
`;
    expect(format(tidy)).toBe(tidy);
  });

  it('restores the indentation of flattened policy, and a second pass changes nothing', () => {
    const flat = `function f(a: i32): i32 {
if (a < 1) {
return 0
} else {
if (a < 2) {
return 1
}
}
/* note
   kept in shape */
return a
}
`;
    const once = format(flat);
    expect(once).toBe(`function f(a: i32): i32 {
  if (a < 1) {
    return 0
  } else {
    if (a < 2) {
      return 1
    }
  }
  /* note
     kept in shape */
  return a
}
`);
    expect(format(once)).toBe(once);
  });

  it('never pulls a brace into the comment above it', () => {
    expect(format('function f(): i32 // why\n{\n  return 1\n}\n')).toContain('// why\n{');
  });
});
