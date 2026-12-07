/**
 * Test-only walk instrumentation for @house_tape. No production source hook: the
 * walk exposes { sites, truncated } but not a visit count. We wrap the input with
 * Proxies so a test can count every node visit the way houseTapeWalkTo does, and
 * can prove a binary buffer was never enumerated.
 *
 * Visits are counted on every enumeration (ownKeys for objects, iterator for
 * arrays and Maps), including re-walks of the same object. Binary values are
 * left unwrapped so ArrayBuffer.isView still holds; Object.keys-style calls on
 * them are watched with vi.spyOn (no assignments to globals) and restored.
 */
import { vi } from 'vitest';

export const isBinary = (v: object): boolean =>
  ArrayBuffer.isView(v) ||
  v instanceof ArrayBuffer ||
  (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer);

export interface WalkStats {
  /** Total node enumerations (a re-walk of the same object increments again). */
  visits: number;
  /** Times Object.keys/entries/values/getOwnPropertyNames/symbols or Reflect.ownKeys ran on a binary value. */
  binaryEnumerations: number;
}

/** Same node set the production walk would consider: objects, arrays and Maps, never binary data or strings. */
export function countNodes(...roots: unknown[]): number {
  return inspectNodes(roots).nodes;
}

function inspectNodes(roots: unknown[]): { nodes: number; hasBinary: boolean } {
  const seen = new Set<unknown>();
  const stack: unknown[] = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push(roots[i]);
  let n = 0;
  let hasBinary = false;
  while (stack.length) {
    const v = stack.pop();
    if (!v || typeof v !== 'object' || seen.has(v)) continue;
    if (isBinary(v)) {
      hasBinary = true;
      continue;
    }
    seen.add(v);
    n++;
    if (v instanceof Map) {
      for (const [, val] of v) stack.push(val);
    } else if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    } else {
      const vals = Object.values(v);
      for (let i = vals.length - 1; i >= 0; i--) stack.push(vals[i]);
    }
  }
  return { nodes: n, hasBinary };
}

/**
 * Wrap `roots` so the production walk sees equivalent objects, and count visits.
 * Binary values are left unwrapped (so ArrayBuffer.isView still holds) and any
 * Object.keys-style enumeration of them is counted in binaryEnumerations.
 *
 * Map methods are bound to the raw Map (a Proxy receiver would throw). Yielded
 * values are re-wrapped so nested objects stay instrumented.
 *
 * `run` receives the wrapped roots, in the same order. Spies are always restored,
 * even if `run` throws.
 */
export function withWalkStats<T extends unknown[], R>(
  roots: [...T],
  run: (...wrapped: { [K in keyof T]: T[K] }) => R
): { result: R; stats: WalkStats; nodes: number } {
  const { nodes, hasBinary } = inspectNodes(roots);
  const stats: WalkStats = { visits: 0, binaryEnumerations: 0 };
  const wraps = new WeakMap<object, object>();
  const binaries = new WeakSet<object>();

  const wrap = (v: unknown): unknown => {
    if (!v || typeof v !== 'object') return v;
    if (isBinary(v)) {
      binaries.add(v);
      return v;
    }
    const hit = wraps.get(v);
    if (hit) return hit;
    const proxy = new Proxy(v, {
      get(t, p, r) {
        if (t instanceof Map) {
          if (p === Symbol.iterator || p === 'entries' || p === 'values' || p === 'keys') {
            stats.visits++;
            const kind: 'entries' | 'keys' | 'values' =
              p === 'keys' ? 'keys' : p === 'values' ? 'values' : 'entries';
            return () => mapIterator(t, kind, wrap);
          }
          if (p === 'forEach') {
            stats.visits++;
            return (
              cb: (val: unknown, key: unknown, map: Map<unknown, unknown>) => void,
              thisArg?: unknown
            ) => {
              t.forEach((val, key) => {
                cb.call(thisArg, wrap(val), key, proxy as Map<unknown, unknown>);
              });
            };
          }
          const got = Reflect.get(t, p, t);
          return typeof got === 'function' ? (got as (...a: unknown[]) => unknown).bind(t) : got;
        }
        if (Array.isArray(t) && p === Symbol.iterator) {
          stats.visits++;
        }
        const got = Reflect.get(t, p, r);
        return wrap(got);
      },
      ownKeys(t) {
        if (!Array.isArray(t) && !(t instanceof Map)) stats.visits++;
        return Reflect.ownKeys(t);
      },
      getOwnPropertyDescriptor(t, p) {
        return Reflect.getOwnPropertyDescriptor(t, p);
      },
    });
    wraps.set(v, proxy);
    wraps.set(proxy, proxy);
    return proxy;
  };

  const orig = {
    keys: Object.keys,
    entries: Object.entries,
    values: Object.values,
    getOwnPropertyNames: Object.getOwnPropertyNames,
    getOwnPropertySymbols: Object.getOwnPropertySymbols,
    ownKeys: Reflect.ownKeys,
  };
  const watch = (o: unknown) => {
    if (o && typeof o === 'object' && binaries.has(o)) stats.binaryEnumerations++;
  };
  const spies: Array<{ mockRestore: () => void }> = [];
  if (hasBinary) {
    spies.push(
      vi.spyOn(Object, 'keys').mockImplementation(((o: object) => {
        watch(o);
        return orig.keys(o);
      }) as typeof Object.keys),
      vi.spyOn(Object, 'entries').mockImplementation(((o: object) => {
        watch(o);
        return orig.entries(o);
      }) as typeof Object.entries),
      vi.spyOn(Object, 'values').mockImplementation(((o: object) => {
        watch(o);
        return orig.values(o);
      }) as typeof Object.values),
      vi.spyOn(Object, 'getOwnPropertyNames').mockImplementation(((o: object) => {
        watch(o);
        return orig.getOwnPropertyNames(o);
      }) as typeof Object.getOwnPropertyNames),
      vi.spyOn(Object, 'getOwnPropertySymbols').mockImplementation(((o: object) => {
        watch(o);
        return orig.getOwnPropertySymbols(o);
      }) as typeof Object.getOwnPropertySymbols),
      vi.spyOn(Reflect, 'ownKeys').mockImplementation(((o: object) => {
        watch(o);
        return orig.ownKeys(o);
      }) as typeof Reflect.ownKeys)
    );
  }

  try {
    const wrapped = roots.map((r) => wrap(r)) as { [K in keyof T]: T[K] };
    const result = run(...wrapped);
    return { result, stats, nodes };
  } finally {
    for (const s of spies) s.mockRestore();
  }
}

function mapIterator(
  t: Map<unknown, unknown>,
  kind: 'entries' | 'keys' | 'values',
  wrap: (v: unknown) => unknown
): IterableIterator<unknown> {
  const raw = kind === 'keys' ? t.keys() : kind === 'values' ? t.values() : t.entries();
  const it: IterableIterator<unknown> = {
    next(): IteratorResult<unknown> {
      const n = raw.next();
      if (n.done) return n;
      if (kind === 'entries') {
        const [k, val] = n.value as [unknown, unknown];
        return { done: false, value: [k, wrap(val)] };
      }
      return { done: false, value: wrap(n.value) };
    },
    [Symbol.iterator]() {
      return it;
    },
  };
  return it;
}

/** visits must be linear in the node count: at most `nodes` plus a small constant. */
export const WALK_VISIT_SLACK = 8;

export function expectLinearVisits(stats: WalkStats, nodes: number): void {
  if (stats.visits > nodes + WALK_VISIT_SLACK) {
    throw new Error(
      `walk visits ${stats.visits} exceeded nodes ${nodes} + slack ${WALK_VISIT_SLACK}`
    );
  }
}
