/**
 * HoloExpression evaluator — extracted from HoloScriptRuntime (W1-T4 slice).
 *
 * Pure recursive evaluator for HoloExpression AST nodes. Covers:
 *   - Literal / Identifier / MemberExpression
 *   - CallExpression (direct function-value spread + named callFunction dispatch)
 *   - BinaryExpression (+ - * / == === != !== < > <= >= && ||)
 *   - ConditionalExpression (ternary)
 *   - UpdateExpression (++/--) with getMemberPath-resolved writeback
 *   - ArrayExpression / ObjectExpression
 *
 * **Pattern**: multi-callback context (pattern 5 variant). The runtime
 * threads in four callbacks (getVariable, setVariable, callFunction,
 * scope) plus nothing else; the pure module has no `this` binding and
 * no hidden runtime dependencies.
 *
 * **Memoization preservation**: the original `getMemberPath` was
 * decorated with `@engineRuntime.MethodMemoize(500)`. Decorators bind
 * to class methods, so we reproduce the same semantics with a
 * standalone module-level FIFO cache (max 500, JSON-stringified key,
 * first-inserted eviction). Identical eviction order to the original.
 *
 * Behavior is LOCKED by HoloScriptRuntime.characterization.test.ts
 * (L12-L14 cover the string `evaluateExpression` surface; this module
 * covers the AST `evaluateHoloExpression` surface that the parser
 * emits for `.hs`/`.hsplus` statements).
 *
 * **See**: W1-T4 slice — extraction of evaluateHoloExpression + getMemberPath
 *         packages/core/src/HoloScriptRuntime.ts (pre-extraction
 *         LOC 2303-2417, ~115 LOC counting doc + dispatch)
 */

import type { HoloExpression, HoloFunctionExpression } from '../parser/HoloCompositionTypes';
import type { HoloScriptValue, ExecutionResult } from '../types';
import { calledName } from '../validation/BorrowCheck';
import { callHost } from './key-loan';
import { everyday } from './everyday';

/**
 * Structural mirror of HoloScriptRuntime's `Scope`. Duplicated (not
 * imported) to keep this pure module free of back-references into
 * HoloScriptRuntime.ts — the same convention used by the other W1-T4
 * slices. Runtime passes its `Scope` through; structural typing makes
 * them assignable.
 */
export interface HoloExpressionScope {
  variables: Map<string, HoloScriptValue>;
  parent?: HoloExpressionScope;
}

/**
 * Context threaded in by the runtime — three callbacks (getVariable,
 * setVariable, callFunction). `scopeOverride` is forwarded through
 * every recursive call so lexical scope in for-loops / match arms
 * resolves correctly.
 */
export interface HoloExpressionContext {
  /** Read a variable from the runtime scope chain. */
  getVariable: (name: string, scopeOverride?: HoloExpressionScope) => HoloScriptValue;
  /** Write a variable into the runtime scope chain. UpdateExpression target. */
  setVariable: (name: string, value: HoloScriptValue, scopeOverride?: HoloExpressionScope) => void;
  /** Invoke a named function on the runtime (CallExpression w/ Identifier callee). */
  callFunction: (name: string, args: HoloScriptValue[]) => Promise<ExecutionResult>;
  /** How many small functions run at this moment, kept by the runtime to stop one that never ends. */
  running?: { count: number };
}

/** One function in another, this deep, is one that calls itself without an end. */
const MAX_RUNNING_FUNCTIONS = 1000;

/** Standalone memo cache — preserves MethodMemoize(500) semantics. */
const GET_MEMBER_PATH_CACHE = new Map<string, string | null>();
const GET_MEMBER_PATH_MAX = 500;

/**
 * Resolve a MemberExpression/Identifier chain to a dotted path string,
 * or `null` for anything else (Call, Binary, Literal, …).
 *
 * Used by UpdateExpression (`++x`, `obj.prop--`) to know which
 * variable to write the new value back into.
 *
 * Preserves the memoization of the original `@MethodMemoize(500)`:
 * - max 500 entries
 * - JSON-stringify the single arg as cache key
 * - FIFO eviction (delete first-inserted when full)
 */
export function getMemberPath(expr: HoloExpression): string | null {
  const key = JSON.stringify(expr);
  const cached = GET_MEMBER_PATH_CACHE.get(key);
  if (cached !== undefined || GET_MEMBER_PATH_CACHE.has(key)) {
    return cached ?? null;
  }

  let result: string | null = null;
  if (expr.type === 'Identifier') {
    result = expr.name;
  } else if (expr.type === 'MemberExpression') {
    const parentPath = getMemberPath(expr.object);
    if (parentPath) result = `${parentPath}.${expr.property}`;
  }

  if (GET_MEMBER_PATH_CACHE.size >= GET_MEMBER_PATH_MAX) {
    const firstKey = GET_MEMBER_PATH_CACHE.keys().next().value;
    if (firstKey !== undefined) GET_MEMBER_PATH_CACHE.delete(firstKey);
  }
  GET_MEMBER_PATH_CACHE.set(key, result);
  return result;
}

/**
 * The dotted path that a write to `expr` goes to, with every a[b] worked out once; null for anything
 * that is no place. The key can come from data, so it may not reach what every object inherits.
 */
export async function placeToWrite(
  expr: HoloExpression,
  evaluate: (expr: HoloExpression) => Promise<HoloScriptValue>
): Promise<string | null> {
  if (expr.type !== 'MemberExpression') return getMemberPath(expr);
  const parent = await placeToWrite(expr.object, evaluate);
  if (parent === null) return null;
  if (!expr.index) {
    refuseShared(expr.property);
    return `${parent}.${expr.property}`;
  }
  const key = await evaluate(expr.index);
  const isPlace =
    typeof key === 'number'
      ? Number.isInteger(key) && key >= 0
      : typeof key === 'string' && key !== '' && !key.includes('.') && !INHERITED.has(key);
  if (!isPlace) throw new Error('An item to change needs a whole number from 0, or a plain name');
  return `${parent}.${key}`;
}

const INHERITED = new Set(['__proto__', 'constructor', 'prototype']);

/** What `+` and `+=` make: a text beside anything is joined to it, the rest is added up. */
export function addValues(left: HoloScriptValue, right: HoloScriptValue): HoloScriptValue {
  return typeof left === 'string' || typeof right === 'string'
    ? `${left}${right}`
    : Number(left) + Number(right);
}

/** Throws for a name that leads to what every object shares, where a change would reach the host. */
export function refuseShared(key: string): void {
  if (INHERITED.has(key)) throw new Error(`'${key}' is not a name that can be changed`);
}

/** Reads `obj[key]`. What every object shares, such as `toString`, is not there. */
export function readKey(obj: object, key: string): HoloScriptValue {
  const shared = key in Object.prototype || INHERITED.has(key);
  if (shared && !Object.prototype.hasOwnProperty.call(obj, key)) return undefined;
  return (obj as Record<string, HoloScriptValue>)[key];
}

/** What a list, a text and a number can be asked to do: `xs.push(2)`, `name.trim()`, `n.toFixed(1)`. */
const OWN_CALLS: Record<string, Set<string>> = {
  list: new Set(
    'push pop shift unshift splice slice concat includes indexOf join reverse'.split(' ')
  ),
  string: new Set(
    'toUpperCase toLowerCase trim includes indexOf startsWith endsWith slice substring split replace'.split(
      ' '
    )
  ),
  number: new Set(['toFixed', 'toLocaleString', 'toString']),
};

type HoloFunction = (...args: HoloScriptValue[]) => HoloScriptValue | Promise<HoloScriptValue>;

/** What a list does with a function. Each item in turn, and the list as it stood at the start. */
const LIST_CALLS_WITH_FUNCTION: Record<
  string,
  (items: HoloScriptValue[], use: HoloFunction, rest: HoloScriptValue[]) => Promise<HoloScriptValue>
> = {
  async map(items, use) {
    const out: HoloScriptValue[] = [];
    for (let i = 0; i < items.length; i++) out.push(await use(items[i], i));
    return out;
  },
  async forEach(items, use) {
    for (let i = 0; i < items.length; i++) await use(items[i], i);
    return undefined;
  },
  async filter(items, use) {
    const out: HoloScriptValue[] = [];
    for (let i = 0; i < items.length; i++) if (await use(items[i], i)) out.push(items[i]);
    return out;
  },
  async findIndex(items, use) {
    for (let i = 0; i < items.length; i++) if (await use(items[i], i)) return i;
    return -1;
  },
  async find(items, use) {
    return items[(await this.findIndex(items, use, [])) as number];
  },
  async some(items, use) {
    return (await this.findIndex(items, use, [])) !== -1;
  },
  async every(items, use) {
    return (await this.findIndex(items, async (item, i) => !(await use(item, i)), [])) === -1;
  },
  async reduce(items, use, rest) {
    if (items.length === 0 && rest.length === 0) {
      throw new Error("An empty list has nothing to 'reduce' without a first value");
    }
    let sum = rest.length > 0 ? rest[0] : items[0];
    for (let i = rest.length > 0 ? 0 : 1; i < items.length; i++) sum = await use(sum, items[i], i);
    return sum;
  },
};

/** The function `x => ...` as a value. Its own names are its own; the rest are those around it. */
function makeFunction(
  expr: HoloFunctionExpression,
  outer: HoloExpressionScope | undefined,
  ctx: HoloExpressionContext
): HoloFunction {
  return async (...args) => {
    const own: HoloExpressionScope = {
      variables: new Map(expr.parameters.map((name, i) => [name, args[i]])),
    };
    // Only this function's own scope is looked at here; one in it keeps its scope as it comes.
    const place = (name: string, scope?: HoloExpressionScope) =>
      scope === own && !own.variables.has(name.split('.')[0]) ? outer : scope;
    const inside: HoloExpressionContext = {
      ...ctx,
      getVariable: (name, scope) => ctx.getVariable(name, place(name, scope)),
      setVariable: (name, value, scope) => ctx.setVariable(name, value, place(name, scope)),
    };
    const running = ctx.running ?? { count: 0 };
    if (running.count >= MAX_RUNNING_FUNCTIONS)
      throw new Error('A function calls itself without an end');
    running.count++;
    try {
      return await evaluateHoloExpression(expr.body, own, inside);
    } finally {
      running.count--;
    }
  };
}

/**
 * The host function behind `xs.push`, `name.trim` or `n.toFixed`, or undefined for any other name.
 * Every runner asks here, so one list says what a program may run on a value.
 */
export function ownCall(
  value: unknown,
  key: string
): ((...args: unknown[]) => unknown) | undefined {
  if (!OWN_CALLS[Array.isArray(value) ? 'list' : typeof value]?.has(key)) return undefined;
  return (value as Record<string, (...args: unknown[]) => unknown>)[key];
}

/** The function that `value.key(...)` runs, or undefined when `value` has none of that name. */
function callOf(value: HoloScriptValue, key: string): HoloScriptValue {
  const isList = Array.isArray(value);
  const own = ownCall(value, key);
  if (own) return own as unknown as HoloScriptValue;
  if (isList && Object.hasOwnProperty.call(LIST_CALLS_WITH_FUNCTION, key)) {
    const run = async (use: HoloScriptValue, ...rest: HoloScriptValue[]) => {
      if (typeof use !== 'function')
        throw new Error(`'${key}' needs a function, such as x => x + 1`);
      return LIST_CALLS_WITH_FUNCTION[key]([...value], use as HoloFunction, rest);
    };
    return run as unknown as HoloScriptValue;
  }
  if (!value || typeof value !== 'object') return undefined;
  // What else every list has is refused; `sort`, for one, would put 10 before 9.
  if (isList && !Object.prototype.hasOwnProperty.call(value, key)) return undefined;
  return readKey(value, key);
}

/** Test-only: clear the getMemberPath memo cache. */
export function __clearGetMemberPathCache(): void {
  GET_MEMBER_PATH_CACHE.clear();
}

/**
 * Evaluate a HoloExpression AST node to a HoloScriptValue.
 *
 * Fully async + fully recursive. Array/Object literals evaluate
 * children in parallel via Promise.all (matches original behavior —
 * element evaluation order is not guaranteed across async boundaries
 * in either the old or new code).
 */
export async function evaluateHoloExpression(
  expr: HoloExpression,
  scopeOverride: HoloExpressionScope | undefined,
  ctx: HoloExpressionContext
): Promise<HoloScriptValue> {
  switch (expr.type) {
    case 'Literal':
      return expr.value;
    case 'Identifier':
      return ctx.getVariable(expr.name, scopeOverride) ?? (everyday(expr.name) as HoloScriptValue);
    case 'MemberExpression': {
      const obj = await evaluateHoloExpression(expr.object, scopeOverride, ctx);
      if (typeof obj !== 'string' && (!obj || typeof obj !== 'object')) return undefined;
      const key = expr.index
        ? await evaluateHoloExpression(expr.index, scopeOverride, ctx)
        : expr.property;
      if (typeof obj !== 'string') return readKey(obj, String(key));
      // A text has a length, and its letters by number.
      return key === 'length' || typeof key === 'number'
        ? (obj as unknown as Record<string, HoloScriptValue>)[key]
        : undefined;
    }
    case 'CallExpression': {
      if (!Array.isArray(expr.arguments)) {
        console.error('[CRITICAL] arguments is not an array for', JSON.stringify(expr));
        return undefined;
      }
      // `value.name(...)` runs on that value, so the value is worked out first and kept.
      let on: HoloScriptValue;
      let callee: HoloScriptValue;
      if (expr.callee.type === 'MemberExpression') {
        on = await evaluateHoloExpression(expr.callee.object, scopeOverride, ctx);
        const key = expr.callee.index
          ? await evaluateHoloExpression(expr.callee.index, scopeOverride, ctx)
          : expr.callee.property;
        callee = callOf(on, String(key));
      } else {
        // A program's own function of that name is found by `callFunction`, before any helper.
        callee =
          expr.callee.type === 'Identifier'
            ? ctx.getVariable(expr.callee.name, scopeOverride)
            : await evaluateHoloExpression(expr.callee, scopeOverride, ctx);
      }
      const args = await Promise.all(
        expr.arguments.map((a: HoloExpression) => evaluateHoloExpression(a, scopeOverride, ctx))
      );

      if (typeof callee === 'function') {
        // A function that is handed a borrowed key is not told what it was called on.
        return (await callHost(calledName(expr.callee), callee, args, (given, isLent) =>
          (callee as (...a: HoloScriptValue[]) => HoloScriptValue).apply(
            isLent ? undefined : on,
            given
          )
        )) as HoloScriptValue;
      }
      if (expr.callee.type === 'Identifier') {
        const result = await ctx.callFunction(expr.callee.name, args);
        if (!result.success) throw new Error(result.error ?? `${expr.callee.name} failed`);
        return result.output;
      }
      const name = getMemberPath(expr.callee);
      throw new Error(name ? `There is no '${name}' to call` : 'This is not something to call');
    }
    case 'UnaryExpression': {
      const value = await evaluateHoloExpression(expr.argument, scopeOverride, ctx);
      return expr.operator === '!' ? !value : -Number(value);
    }
    case 'BinaryExpression': {
      const left = await evaluateHoloExpression(expr.left, scopeOverride, ctx);
      // The right side may call something, so it runs only when it is needed.
      if (expr.operator === '&&' && !left) return left;
      if (expr.operator === '||' && left) return left;
      if (expr.operator === '??' && left !== null && left !== undefined) return left;
      const right = await evaluateHoloExpression(expr.right, scopeOverride, ctx);
      switch (expr.operator) {
        case '+':
          return addValues(left, right);
        case '-':
          return (Number(left) - Number(right)) as HoloScriptValue;
        case '*':
          return (Number(left) * Number(right)) as HoloScriptValue;
        case '/':
          return (Number(left) / Number(right)) as HoloScriptValue;
        case '%':
          return (Number(left) % Number(right)) as HoloScriptValue;
        case '==':
          return left == right;
        case '===':
          return left === right;
        case '!=':
          return left != right;
        case '!==':
          return left !== right;
        case '<':
          return Number(left) < Number(right);
        case '>':
          return Number(left) > Number(right);
        case '<=':
          return Number(left) <= Number(right);
        case '>=':
          return Number(left) >= Number(right);
        case '&&':
        case '||':
        case '??':
          return right;
        default:
          return undefined;
      }
    }
    case 'ConditionalExpression': {
      const test = await evaluateHoloExpression(expr.test, scopeOverride, ctx);
      return test
        ? await evaluateHoloExpression(expr.consequent, scopeOverride, ctx)
        : await evaluateHoloExpression(expr.alternate, scopeOverride, ctx);
    }
    case 'UpdateExpression': {
      const path = await placeToWrite(expr.argument, (e) =>
        evaluateHoloExpression(e, scopeOverride, ctx)
      );
      const val = path?.includes('.')
        ? ctx.getVariable(path, scopeOverride)
        : await evaluateHoloExpression(expr.argument, scopeOverride, ctx);
      const newVal = expr.operator === '++' ? (val as number) + 1 : (val as number) - 1;
      if (path) {
        ctx.setVariable(path, newVal as HoloScriptValue, scopeOverride);
      }
      return expr.prefix ? newVal : val;
    }
    case 'FunctionExpression':
      return makeFunction(expr, scopeOverride, ctx) as unknown as HoloScriptValue;
    case 'ArrayExpression': {
      return await Promise.all(
        expr.elements.map((e) => evaluateHoloExpression(e, scopeOverride, ctx))
      );
    }
    case 'ObjectExpression': {
      const obj: Record<string, HoloScriptValue> = {};
      for (const prop of expr.properties) {
        obj[prop.key] = await evaluateHoloExpression(prop.value, scopeOverride, ctx);
      }
      return obj;
    }
    default:
      return undefined;
  }
}
