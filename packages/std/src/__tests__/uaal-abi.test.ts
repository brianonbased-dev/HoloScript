import { describe, expect, it } from 'vitest';

import {
  HOLOSCRIPT_AGGREGATE_VALUE_ABI,
  HOLOSCRIPT_AGGREGATE_VALUE_ABI_V2,
  HOLOSCRIPT_BOOL_BINARY_ABI,
  HOLOSCRIPT_F32_BINARY_ABI,
  HOLOSCRIPT_F64_BINARY_ABI,
  HOLOSCRIPT_I32_BINARY_ABI,
  HOLOSCRIPT_STRING_BINARY_ABI,
  registerHoloScriptStdUaalAggregateReferenceHandlers,
  registerHoloScriptStdUaalOwnedBufferHandlers,
  registerHoloScriptStdUaalExecHandler,
  type HoloScriptStdUaalExecHandler,
  type HoloScriptStdUaalOperand,
} from '../uaal-abi.js';

class TestProxy {
  readonly stack: HoloScriptStdUaalOperand[] = [];
  readonly context: Record<string, HoloScriptStdUaalOperand> = {};

  push(value: HoloScriptStdUaalOperand): void {
    this.stack.push(value);
  }

  pop(): HoloScriptStdUaalOperand {
    const value = this.stack.pop();
    if (value === undefined) throw new Error('stack underflow');
    return value;
  }

  peek(): HoloScriptStdUaalOperand {
    const value = this.stack.at(-1);
    if (value === undefined) throw new Error('stack underflow');
    return value;
  }

  getState(): { context: Record<string, HoloScriptStdUaalOperand> } {
    return { context: this.context };
  }

  getContext(key: string): HoloScriptStdUaalOperand {
    return this.context[key] ?? null;
  }

  setContext(key: string, value: HoloScriptStdUaalOperand): void {
    this.context[key] = value;
  }
}

describe('HoloScript std UAAL EXEC ABI', () => {
  const evaluate = (
    abi: string,
    left: HoloScriptStdUaalOperand,
    operator: string,
    right: HoloScriptStdUaalOperand
  ): HoloScriptStdUaalOperand => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      { registerHandler: (_opcode, registered) => void (handler = registered) },
      0x20
    );
    const proxy = new TestProxy();
    proxy.push(left);
    proxy.push(right);
    void handler?.(proxy, [abi, operator]);
    expect(proxy.stack).toHaveLength(1);
    return proxy.pop();
  };

  it.each([
    [7, '/', 2, 3],
    [-7, '/', 2, -3],
    [7, '/', -2, -3],
    [7, '%', 2, 1],
    [-7, '%', 2, -1],
    [7, '%', -2, 1],
    [-4, '%', 2, 0],
    [-2_147_483_648, '/', 1, -2_147_483_648],
  ])('computes i32 %i %s %i as %i, rounding toward zero', (left, operator, right, expected) => {
    expect(evaluate(HOLOSCRIPT_I32_BINARY_ABI, left, operator, right)).toBe(expected);
  });

  it.each(['/', '%'])('traps on an i32 `%s` with no answer', (operator) => {
    expect(() => evaluate(HOLOSCRIPT_I32_BINARY_ABI, 1, operator, 0)).toThrow('division by zero');
    expect(() => evaluate(HOLOSCRIPT_I32_BINARY_ABI, -2_147_483_648, operator, -1)).toThrow(
      'does not fit in i32'
    );
  });

  it('compares booleans and strings only with their own type', () => {
    expect(evaluate(HOLOSCRIPT_BOOL_BINARY_ABI, true, '==', true)).toBe(true);
    expect(evaluate(HOLOSCRIPT_BOOL_BINARY_ABI, true, '!=', false)).toBe(true);
    expect(evaluate(HOLOSCRIPT_STRING_BINARY_ABI, 'heat', '==', 'Heat')).toBe(false);
    expect(evaluate(HOLOSCRIPT_STRING_BINARY_ABI, 'heat', '!=', 'heat')).toBe(false);
    expect(() => evaluate(HOLOSCRIPT_BOOL_BINARY_ABI, 1, '==', true)).toThrow('requires boolean');
    expect(() => evaluate(HOLOSCRIPT_STRING_BINARY_ABI, 'a', '==', null)).toThrow(
      'requires string'
    );
    expect(() => evaluate(HOLOSCRIPT_STRING_BINARY_ABI, 'a', '<', 'b')).toThrow('unsupported');
  });

  it('fails closed before a floating result becomes non-finite', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );

    const f64 = new TestProxy();
    f64.push(Number.MAX_VALUE);
    f64.push(2);
    expect(() => handler?.(f64, [HOLOSCRIPT_F64_BINARY_ABI, '*'])).toThrow(
      'produced a non-finite result'
    );

    const f32 = new TestProxy();
    f32.push(Math.fround(3.4e38));
    f32.push(2);
    expect(() => handler?.(f32, [HOLOSCRIPT_F32_BINARY_ABI, '*'])).toThrow(
      'produced a non-finite result'
    );
  });

  it('constructs and projects a layout-checked immutable aggregate value', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );
    expect(handler).toBeDefined();

    const proxy = new TestProxy();
    proxy.push(1);
    proxy.push(2);
    proxy.push(3);
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI,
      'construct',
      'Vec3I32{x:i32,y:i32,z:i32}',
      ['x', 'y', 'z'],
      ['i32', 'i32', 'i32'],
    ]);
    const aggregate = proxy.peek();
    expect(Object.isFrozen(aggregate)).toBe(true);

    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI,
      'project',
      'Vec3I32{x:i32,y:i32,z:i32}',
      'y',
      1,
      'i32',
    ]);
    expect(proxy.pop()).toBe(2);
  });

  it('projects a bounds-checked runtime index from a homogeneous scalar aggregate', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );
    const proxy = new TestProxy();
    const layout = 'StdList3I32{first:i32,second:i32,third:i32}';
    const fields = ['first', 'second', 'third'];
    proxy.push(2);
    proxy.push(4);
    proxy.push(6);
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI,
      'construct',
      layout,
      fields,
      ['i32', 'i32', 'i32'],
    ]);
    proxy.push(2);
    handler?.(proxy, [HOLOSCRIPT_AGGREGATE_VALUE_ABI, 'project_index', layout, fields, 'i32']);
    expect(proxy.pop()).toBe(6);
  });

  it('fails closed on out-of-bounds or non-homogeneous aggregate indexing', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );
    const proxy = new TestProxy();
    const layout = 'StdList3I32{first:i32,second:i32,third:i32}';
    const fields = ['first', 'second', 'third'];
    const construct = (): void => {
      proxy.push(2);
      proxy.push(4);
      proxy.push(6);
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI,
        'construct',
        layout,
        fields,
        ['i32', 'i32', 'i32'],
      ]);
    };

    construct();
    proxy.push(3);
    expect(() =>
      handler?.(proxy, [HOLOSCRIPT_AGGREGATE_VALUE_ABI, 'project_index', layout, fields, 'i32'])
    ).toThrow('index 3 is out of bounds');

    proxy.push(5);
    proxy.push(true);
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI,
      'construct',
      'Mixed{code:i32,ready:bool}',
      ['code', 'ready'],
      ['i32', 'bool'],
    ]);
    proxy.push(0);
    expect(() =>
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI,
        'project_index',
        'Mixed{code:i32,ready:bool}',
        ['code', 'ready'],
        'i32',
      ])
    ).toThrow('indexed projection descriptor mismatch');
  });

  it('fails closed on layout mismatch and malformed i32 fields', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );
    const proxy = new TestProxy();
    proxy.push(1.5);
    expect(() =>
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI,
        'construct',
        'Packet{code:i32}',
        ['code'],
        ['i32'],
      ])
    ).toThrow('field `code` requires i32');

    proxy.push(5);
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI,
      'construct',
      'Packet{code:i32}',
      ['code'],
      ['i32'],
    ]);
    expect(() =>
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI,
        'project',
        'Other{code:i32}',
        'code',
        0,
        'i32',
      ])
    ).toThrow('layout mismatch');
  });

  it('constructs nested POD values and validates scalar projection paths', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );
    const proxy = new TestProxy();
    const vecLayout = 'Vec3I32{x:i32,y:i32,z:i32}';
    const boundsLayout = 'Aabb3I32{min:Vec3I32{x:i32,y:i32,z:i32},max:Vec3I32{x:i32,y:i32,z:i32}}';
    const constructVec = (x: number, y: number, z: number): HoloScriptStdUaalOperand => {
      proxy.push(x);
      proxy.push(y);
      proxy.push(z);
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI,
        'construct',
        vecLayout,
        ['x', 'y', 'z'],
        ['i32', 'i32', 'i32'],
      ]);
      return proxy.pop();
    };

    proxy.push(constructVec(1, 2, 3));
    proxy.push(constructVec(4, 6, 8));
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI_V2,
      'construct',
      boundsLayout,
      ['min', 'max'],
      [vecLayout, vecLayout],
    ]);
    const bounds = proxy.peek();
    expect(Object.isFrozen(bounds)).toBe(true);

    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI_V2,
      'project_path',
      boundsLayout,
      ['max', 'y'],
      [1, 1],
      'i32',
    ]);
    expect(proxy.pop()).toBe(6);
  });

  it('fails closed on nested layout and projection-path descriptor mismatch', () => {
    let handler: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, registered) {
          handler = registered;
        },
      },
      0x20
    );
    const proxy = new TestProxy();
    const vecLayout = 'Vec3I32{x:i32,y:i32,z:i32}';
    const boundsLayout = `Aabb3I32{min:${vecLayout},max:${vecLayout}}`;
    proxy.push(1);
    proxy.push(2);
    proxy.push(3);
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI,
      'construct',
      vecLayout,
      ['x', 'y', 'z'],
      ['i32', 'i32', 'i32'],
    ]);
    const min = proxy.pop();
    proxy.push(min);
    proxy.push(min);
    handler?.(proxy, [
      HOLOSCRIPT_AGGREGATE_VALUE_ABI_V2,
      'construct',
      boundsLayout,
      ['min', 'max'],
      [vecLayout, vecLayout],
    ]);
    const bounds = proxy.pop();

    proxy.push(bounds);
    expect(() =>
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI_V2,
        'project_path',
        boundsLayout,
        ['max', 'missing'],
        [1, 1],
        'i32',
      ])
    ).toThrow('projection path descriptor mismatch');

    proxy.push(min);
    proxy.push(min);
    expect(() =>
      handler?.(proxy, [
        HOLOSCRIPT_AGGREGATE_VALUE_ABI_V2,
        'construct',
        boundsLayout,
        ['min', 'max'],
        [vecLayout, 'Other{x:i32}'],
      ])
    ).toThrow('nested layout mismatch');
  });
});

describe('HoloScript std UAAL owned-buffer ABI', () => {
  const opcodes = {
    allocate: 0xb7,
    move: 0xb8,
    load: 0xb9,
    store: 0xba,
    drop: 0xbb,
    length: 0xbc,
  } as const;

  function handlers(): Map<number, HoloScriptStdUaalExecHandler> {
    const registered = new Map<number, HoloScriptStdUaalExecHandler>();
    registerHoloScriptStdUaalOwnedBufferHandlers(
      {
        registerHandler(opcode, handler) {
          registered.set(opcode, handler);
        },
      },
      opcodes
    );
    return registered;
  }

  it('allocates, moves, mutates, reads, measures, and drops without copying storage', () => {
    const registered = handlers();
    const proxy = new TestProxy();

    proxy.push(3);
    proxy.push(5);
    registered.get(opcodes.allocate)?.(proxy, ['i32']);
    const original = proxy.pop();

    proxy.push(original);
    registered.get(opcodes.move)?.(proxy, ['i32']);
    const moved = proxy.pop();
    expect(moved).not.toBe(original);

    proxy.push(moved);
    proxy.push(1);
    proxy.push(9);
    registered.get(opcodes.store)?.(proxy, ['i32']);

    proxy.push(moved);
    proxy.push(1);
    registered.get(opcodes.load)?.(proxy, ['i32']);
    expect(proxy.pop()).toBe(9);

    proxy.push(moved);
    registered.get(opcodes.length)?.(proxy, ['i32']);
    expect(proxy.pop()).toBe(3);

    proxy.push(moved);
    registered.get(opcodes.drop)?.(proxy, ['i32']);
  });

  it('fails closed on stale owners, bounds violations, malformed fills, and double drop', () => {
    const registered = handlers();
    const proxy = new TestProxy();

    proxy.push(2);
    proxy.push(7);
    registered.get(opcodes.allocate)?.(proxy, ['i32']);
    const original = proxy.pop();
    proxy.push(original);
    registered.get(opcodes.move)?.(proxy, ['i32']);
    const moved = proxy.pop();

    proxy.push(original);
    proxy.push(0);
    expect(() => registered.get(opcodes.load)?.(proxy, ['i32'])).toThrow('stale owner');

    proxy.stack.length = 0;
    proxy.push(moved);
    proxy.push(2);
    expect(() => registered.get(opcodes.load)?.(proxy, ['i32'])).toThrow('out of bounds');

    proxy.stack.length = 0;
    proxy.push(moved);
    registered.get(opcodes.drop)?.(proxy, ['i32']);
    proxy.push(moved);
    expect(() => registered.get(opcodes.drop)?.(proxy, ['i32'])).toThrow('already dropped');

    proxy.stack.length = 0;
    proxy.push(1);
    proxy.push(1.5);
    expect(() => registered.get(opcodes.allocate)?.(proxy, ['i32'])).toThrow('requires i32');
  });
});

describe('HoloScript std UAAL aggregate-reference ABI', () => {
  const opcodes = {
    borrow: 0xbd,
    load: 0xbe,
    store: 0xbf,
  } as const;
  const layout = 'Packet{code:i32}';

  function handlers(): Map<number, HoloScriptStdUaalExecHandler> {
    const registered = new Map<number, HoloScriptStdUaalExecHandler>();
    registerHoloScriptStdUaalAggregateReferenceHandlers(
      {
        registerHandler(opcode, handler) {
          registered.set(opcode, handler);
        },
      },
      opcodes
    );
    return registered;
  }

  function aggregate(proxy: TestProxy, value: number): HoloScriptStdUaalOperand {
    let exec: HoloScriptStdUaalExecHandler | undefined;
    registerHoloScriptStdUaalExecHandler(
      {
        registerHandler(_opcode, handler) {
          exec = handler;
        },
      },
      0x20
    );
    proxy.push(value);
    exec?.(proxy, [HOLOSCRIPT_AGGREGATE_VALUE_ABI, 'construct', layout, ['code'], ['i32']]);
    return proxy.pop();
  }

  it('mutates through an exclusive call-scoped token while preserving frozen values', () => {
    const registered = handlers();
    const proxy = new TestProxy();
    const rootKey = 'main::packet';
    proxy.context[rootKey] = aggregate(proxy, 5);

    registered.get(opcodes.borrow)?.(proxy, ['acquire', layout, rootKey, true]);
    const writer = proxy.pop();
    proxy.push(writer);
    proxy.push(9);
    registered.get(opcodes.store)?.(proxy, [['code'], [0], 'i32']);

    proxy.push(writer);
    registered.get(opcodes.load)?.(proxy, [['code'], [0], 'i32']);
    expect(proxy.pop()).toBe(9);
    expect(Object.isFrozen(proxy.context[rootKey])).toBe(true);

    proxy.push(writer);
    registered.get(opcodes.borrow)?.(proxy, ['release']);
  });

  it('rejects mutable access through shared tokens, alias conflicts, and stale tokens', () => {
    const registered = handlers();
    const proxy = new TestProxy();
    const rootKey = 'main::packet';
    proxy.context[rootKey] = aggregate(proxy, 5);

    registered.get(opcodes.borrow)?.(proxy, ['acquire', layout, rootKey, false]);
    const reader = proxy.pop();
    proxy.push(reader);
    proxy.push(9);
    expect(() => registered.get(opcodes.store)?.(proxy, [['code'], [0], 'i32'])).toThrow(
      'requires an exclusive borrow'
    );

    proxy.stack.length = 0;
    expect(() =>
      registered.get(opcodes.borrow)?.(proxy, ['acquire', layout, rootKey, true])
    ).toThrow('borrow conflict');

    proxy.push(reader);
    registered.get(opcodes.borrow)?.(proxy, ['release']);
    proxy.push(reader);
    expect(() => registered.get(opcodes.load)?.(proxy, [['code'], [0], 'i32'])).toThrow(
      'stale borrow token'
    );
  });
});
