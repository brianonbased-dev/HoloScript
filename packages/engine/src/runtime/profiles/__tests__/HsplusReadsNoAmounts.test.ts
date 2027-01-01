/**
 * Case C26 of the amounts design: text known to be `.hsplus` is never read with amounts, whatever the
 * default is. The scene reader stands in here with its release default, amounts on, and every use of it
 * on `.hsplus` text has to say `readAmounts: false`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: unknown[] = [];
vi.mock('@holoscript/core', async (original) => {
  const core = await original<typeof import('@holoscript/core')>();
  const parseHolo: typeof core.parseHolo = (source, options) => {
    calls.push(options?.readAmounts);
    return core.parseHolo(source, options);
  };
  return { ...core, parseHolo };
});
import {
  createDeterministicHsplusActionRuntime,
  createDeterministicHsplusTraitRuntime,
} from '../DeterministicHsplusTextRuntime';
import { parseLifecycleBody } from '../HeadlessLifecycleBody';

const TRAIT = `@trait probe {
  @on_spawn => {
    lib = get_std_collections_lib()
    emit("made", {})
  }
  @on_range(start, end) => {
    return lib.list_range(start, end, 1)
  }
}`;

describe('.hsplus text in the engine', () => {
  beforeEach(() => void (calls.length = 0));

  it('the actions of a composition', () => {
    createDeterministicHsplusActionRuntime(
      'composition "A" { state { on: 0 } logic { action go() { state.on = 1 return { allowed: true, outcome: "done" } } } }'
    );
    expect(calls).toEqual([false]);
  });

  it('a trait: its aliases, its handler, and what it does when it is made', () => {
    const hostBindings = { lists: { list_range: () => [] } };
    const runtime = createDeterministicHsplusTraitRuntime(TRAIT, 'probe', {
      hostBindings: { list_lib: hostBindings.lists, map_lib: {}, set_lib: {} },
    } as never);
    const entry = { kind: 'observation', scheduleEntryId: 'e', order: 0, tick: 0, phase: 't' };
    runtime.invoke({ ...entry, entrypoint: 'on_range', args: { start: 0, end: 1 } } as never);
    const before = calls.length;
    runtime.invokeLifecycle();
    expect(before).toBeGreaterThan(1);
    expect(calls.length).toBeGreaterThan(before);
    expect(new Set(calls)).toEqual(new Set([false]));
  });

  it('the steps of a lifecycle handler', () => {
    parseLifecycleBody('on_mount', [], 'state.count = 5', {});
    expect(calls).toEqual([false]);
  });
});
