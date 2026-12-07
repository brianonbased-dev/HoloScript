/**
 * Test-only walk instrumentation for @house_tape. No production source hook: the
 * walk exposes { sites, truncated } but not a visit count. We wrap the input with
 * Proxies (and hook Object.keys / Object.entries / Reflect.ownKeys) so a test can
 * count node visits the way houseTapeWalkTo does, and can prove a binary buffer
 * was never enumerated.
 */
export const isBinary = (v: object): boolean =>
  ArrayBuffer.isView(v) ||
  v instanceof ArrayBuffer ||
  (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer);

export interface WalkStats {
  /** Unique non-binary objects that were enumerated (ownKeys / array or Map iteration). */
  visits: number;
  /** Times Object.keys/entries/getOwnPropertyNames/Reflect.ownKeys were called on a binary value. */
  binaryEnumerations: number;
}

/** Same node set the production walk would consider: objects, arrays and Maps, never binary data or strings. */
export function countNodes(...roots: unknown[]): number {
  const seen = new Set<unknown>();
  const stack: unknown[] = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push(roots[i]);
  let n = 0;
  while (stack.length) {
    const v = stack.pop();
    if (!v || typeof v !== 'object' || seen.has(v) || isBinary(v)) continue;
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
  return n;
}

/**
 * Wrap `roots` so the production walk sees equivalent objects, and count visits.
 * Binary values are left unwrapped (so ArrayBuffer.isView still holds) and any
 * Object.keys-style enumeration of them is counted in binaryEnumerations.
 *
 * `run` receives the wrapped roots, in the same order. Always restores the
 * Object.* hooks, even if `run` throws.
 */
export function withWalkStats<T extends unknown[], R>(
  roots: [...T],
  run: (...wrapped: { [K in keyof T]: T[K] }) => R
): { result: R; stats: WalkStats; nodes: number } {
  const nodes = countNodes(...roots);
  const stats: WalkStats = { visits: 0, binaryEnumerations: 0 };
  const wraps = new WeakMap<object, object>();
  const visited = new WeakSet<object>();
  const binaries = new WeakSet<object>();

  const markVisit = (target: object) => {
    if (visited.has(target)) return;
    visited.add(target);
    stats.visits++;
  };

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
        if (
          Array.isArray(t) &&
          (p === 'length' ||
            p === Symbol.iterator ||
            typeof p === 'number' ||
            (typeof p === 'string' && /^\d+$/.test(p)))
        ) {
          markVisit(t);
        }
        if (
          t instanceof Map &&
          (p === Symbol.iterator ||
            p === 'entries' ||
            p === 'forEach' ||
            p === 'keys' ||
            p === 'values' ||
            p === 'size')
        ) {
          markVisit(t);
        }
        const got = Reflect.get(t, p, r);
        return wrap(got);
      },
      ownKeys(t) {
        markVisit(t);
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
  Object.keys = ((o: object) => {
    watch(o);
    return orig.keys(o);
  }) as typeof Object.keys;
  Object.entries = ((o: object) => {
    watch(o);
    return orig.entries(o);
  }) as typeof Object.entries;
  Object.values = ((o: object) => {
    watch(o);
    return orig.values(o);
  }) as typeof Object.values;
  Object.getOwnPropertyNames = ((o: object) => {
    watch(o);
    return orig.getOwnPropertyNames(o);
  }) as typeof Object.getOwnPropertyNames;
  Object.getOwnPropertySymbols = ((o: object) => {
    watch(o);
    return orig.getOwnPropertySymbols(o);
  }) as typeof Object.getOwnPropertySymbols;
  Reflect.ownKeys = ((o: object) => {
    watch(o);
    return orig.ownKeys(o);
  }) as typeof Reflect.ownKeys;

  try {
    const wrapped = roots.map((r) => wrap(r)) as { [K in keyof T]: T[K] };
    const result = run(...wrapped);
    return { result, stats, nodes };
  } finally {
    Object.keys = orig.keys;
    Object.entries = orig.entries;
    Object.values = orig.values;
    Object.getOwnPropertyNames = orig.getOwnPropertyNames;
    Object.getOwnPropertySymbols = orig.getOwnPropertySymbols;
    Reflect.ownKeys = orig.ownKeys;
  }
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
