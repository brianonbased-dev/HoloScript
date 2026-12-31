import { describe, expect, it } from 'vitest';
import { ExportManager, HoloCompositionParser } from '@holoscript/core';
import { COMPILE_TARGET_GROUPS } from '../compileTargets';
import { MAGIC_MOMENT_DEFAULT_CODE } from '../hooks/useMagicMoment';

// The last screen says code like the visitor's can become files for each name it lists. It used
// to say "38 targets"; nine of those names are not targets at all. So compile it, every time.

const targets = COMPILE_TARGET_GROUPS.flatMap((group) => group.targets);
const composition = new HoloCompositionParser().parse(MAGIC_MOMENT_DEFAULT_CODE);
const manager = new ExportManager({ useFallback: false, useCircuitBreaker: false });

const compile = (id: string) =>
  manager.export(id as never, composition.ast!, { useFallback: false, useCircuitBreaker: false });

const text = (output: unknown) => (typeof output === 'string' ? output : JSON.stringify(output ?? ''));

describe('every compile target the wizard lists', () => {
  it('lists some, each once', () => {
    expect(targets.length).toBeGreaterThan(10);
    expect(new Set(targets.map((target) => target.id)).size).toBe(targets.length);
  });

  it.each(targets)('$name: the starter code compiles, with the cube in the file', async ({ id }) => {
    const result = await compile(id);
    expect(result.success, String(result.error?.message)).toBe(true);
    expect(result.usedFallback).toBe(false);
    expect(text(result.output)).toMatch(/MyCube/i);
  });

  it('the check above can fail: names the old screen listed do not compile', async () => {
    for (const id of ['babylon', 'threejs', 'mqtt']) expect((await compile(id)).success, id).toBe(false);
  });
});
