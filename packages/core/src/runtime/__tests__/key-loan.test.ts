/** What the runner does with a `borrow` (src/runtime/key-loan.ts). Every key here is made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloScriptValue } from '../../types';
import { takesKey, type KeyLender, type KeyLoanRequest } from '../key-loan';

const KEY = 'made-up-key-for-a-test';
const LOAN = 'borrow key from "vault:A" for ask until "5m" {\nlet reply = ask(key, "hello")\n}';
const steps = (body: string) =>
  parseHolo(`composition "T" {\nlogic {\naction go() {\n${body}\n}\n}\n}`).ast!.logic!.actions[0]
    .body;

let asked: KeyLoanRequest[];
let ended: string[];
let got: unknown[][];
let said: string;
let lender: KeyLender;
let runtime: HoloScriptRuntime;
const printed: string[] = [];

/** Runs `body`, and returns what the runner reports for each step. */
const run = async (body: string) => {
  const results = await runtime.executeHoloProgram(steps(body));
  printed.push(JSON.stringify(results));
  return results;
};
const host = (name: string, answer: (args: HoloScriptValue[]) => unknown) =>
  runtime.registerFunction(
    name,
    takesKey((args: HoloScriptValue[]) => {
      got.push([name, ...args]);
      return answer(args) as HoloScriptValue;
    })
  );

beforeEach(() => {
  asked = [];
  ended = [];
  got = [];
  said = '';
  printed.length = 0;
  for (const way of ['log', 'warn', 'error', 'info'] as const) {
    vi.spyOn(console, way).mockImplementation(
      (...all) => void printed.push(all.map(String).join(' '))
    );
  }
  lender = {
    lend: async (request) => {
      asked.push(request);
      return {
        use: (operation) => {
          if (!request.operations.includes(operation)) throw new Error(`no: ${KEY}`);
          return KEY;
        },
        end: (how) => void ended.push(how),
      };
    },
  };
  runtime = new HoloScriptRuntime();
  runtime.setKeyLender(lender);
  host('ask', () => 'hi');
  host('tell', () => 'told');
});
afterEach(() => {
  vi.restoreAllMocks();
  said = printed.join('\n') + JSON.stringify([...runtime.getContext().variables]);
  expect(said).not.toContain(KEY);
});

it('the operation gets the key, the program gets the answer, and the key goes back', async () => {
  const results = await run(LOAN);
  expect(results).toEqual([{ success: true }]);
  expect(asked).toEqual([{ ref: 'vault:A', operations: ['ask'], seconds: 300 }]);
  expect(got).toEqual([['ask', KEY, 'hello']]);
  expect(ended).toEqual(['finished']);
  expect(runtime.getVariable('reply')).toBe('hi');
  expect(runtime.getVariable('key')).toBeUndefined();
});

it('a function kept in an object gets it too, by the name the loan gives it', async () => {
  const send = takesKey(vi.fn(() => 'sent'));
  runtime.setVariable('helper', { send } as unknown as HoloScriptValue);
  await run('borrow key from "vault:A" for helper.send until "5m" {\nhelper.send(key)\n}');
  expect(send).toHaveBeenCalledWith(KEY);
});

describe('no block runs', () => {
  it.each([
    ['nobody lends', LOAN, () => runtime.setKeyLender(null), /Nothing here can lend/],
    [
      'the lender refuses',
      LOAN,
      () => runtime.setKeyLender({ lend: () => Promise.reject(new Error(`no: ${KEY}`)) }),
      /lender refused/,
    ],
    ['it is for too long', LOAN.replace('5m', '2h'), () => {}, /does not say/],
    ['it names no operation', LOAN.replace('for ask ', ''), () => {}, /does not say/],
    ['it does not point to a key', LOAN.replace('vault:A', KEY), () => {}, /does not say/],
    ['it is for something that shows it', LOAN.replace('for ask', 'for log'), () => {}, /does not/],
  ])('when %s', async (_, body, set, says) => {
    set();
    const [result] = await run(body);
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(says) });
    expect(got).toEqual([]);
    expect(ended).toEqual([]);
  });
});

describe('a program nobody checked still gets no key', () => {
  it.each([
    ['a copy', 'let copy = key', 'copy'],
    ['a store', 'store.copy = key', 'store'],
  ])('%s is only the stand-in', async (_, step, name) => {
    await run(LOAN.replace('let reply', `${step}\nlet reply`));
    expect(JSON.stringify(runtime.getVariable(name))).toContain('[borrowed key]');
  });

  it('an event carries only the stand-in', async () => {
    const heard: unknown[] = [];
    runtime.on('out', (data) => void heard.push(data));
    await run(LOAN.replace('let reply', 'emit("out", key)\nlet reply'));
    expect(heard).toHaveLength(1);
    expect(JSON.stringify(heard)).not.toContain(KEY);
  });

  it('another operation is not called at all', async () => {
    const [result] = await run(LOAN.replace('let reply', 'tell(key)\nlet reply'));
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/refused to/) });
    expect(got.map(([name]) => name)).toEqual(['ask']);
    expect(ended).toEqual(['failed']);
  });

  it('a stand-in kept past its block is refused', async () => {
    await run(LOAN.replace('let reply', 'let copy = key\nlet reply'));
    got = [];
    await run('ask(copy)');
    expect(got).toEqual([]);
  });

  it('a function written in the program gets only the stand-in', async () => {
    runtime.getContext().functions.set('mine', {
      type: 'method',
      name: 'mine',
      parameters: [{ name: 'given' }],
      body: [],
    } as never);
    const seen: unknown[] = [];
    const original = runtime.executeProgram.bind(runtime);
    runtime.executeProgram = async (...all) => {
      seen.push(runtime.getVariable('given'));
      return original(...all);
    };
    await run('borrow key from "vault:A" for mine until "5m" {\nmine(key)\n}');
    expect(seen).toHaveLength(1);
    expect(String(seen[0])).toBe('[borrowed key]');
  });
});

describe('a function the host has not said may take a key is not called with one', () => {
  const refused = { success: false, error: expect.stringMatching(/has not said/) };
  const borrowFor = (name: string) =>
    `borrow key from "vault:A" for ${name} until "5m" {\n${name}(key)\n}`;

  it('whatever it is called', async () => {
    const plain = vi.fn();
    runtime.registerFunction('assist', plain);
    expect(await run(borrowFor('assist'))).toMatchObject([refused]);
    expect(plain).not.toHaveBeenCalled();
    expect(ended).toEqual(['failed']);
    await run('assist("hello")');
    expect(plain).toHaveBeenCalledWith(['hello']);
  });

  it('nor one in an object, nor one beside a trusted one', async () => {
    const show = vi.fn();
    const send = takesKey(vi.fn());
    runtime.setVariable('helper', { show, send } as unknown as HoloScriptValue);
    expect(await run(borrowFor('helper.show'))).toMatchObject([refused]);
    expect(show).not.toHaveBeenCalled();
  });

  it('nor one the program puts under a trusted name', async () => {
    const show = vi.fn();
    const send = takesKey(vi.fn());
    runtime.setVariable('helper', { send } as unknown as HoloScriptValue);
    runtime.setVariable('other', { show } as unknown as HoloScriptValue);
    const swap = 'helper.send = other.show';
    const results = await run(`${swap}\n${borrowFor('helper.send')}`);
    expect(results.at(-1)).toMatchObject(refused);
    expect(show).not.toHaveBeenCalled();
  });

  it('nor one of the runner itself', async () => {
    for (const name of runtime['builtinFunctions'].keys()) {
      if (name === 'ask' || name === 'tell') continue;
      const [result] = await run(borrowFor(name));
      expect(result.success, name).toBe(false);
    }
  });
});

describe('the key goes back however the block ends', () => {
  it('on a return, which also ends the action with its value', async () => {
    const results = await run(`${LOAN.replace('let reply =', 'return')}\ntell("after")`);
    expect(results).toEqual([{ success: true, output: 'hi' }]);
    expect(ended).toEqual(['returned']);
    expect(got.map(([name]) => name)).toEqual(['ask']);
  });

  it('when the operation fails, whose own words do not get out', async () => {
    host('ask', () => {
      throw new Error(`bad key ${KEY}`);
    });
    const [result] = await run(LOAN);
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/failed while/) });
    expect(ended).toEqual(['failed']);
  });

  it.each([
    ['a text', `it is ${KEY}`],
    ['an object', { deep: [{ key: KEY }] }],
    ['a name in an object', { [KEY]: 1 }],
    ['a list', [1, [KEY]]],
  ])('when the operation hands the key back in %s, which is refused', async (_, answer) => {
    host('ask', () => answer);
    const [result] = await run(LOAN);
    expect(result).toMatchObject({
      success: false,
      error: expect.stringMatching(/give a borrowed/),
    });
    expect(runtime.getVariable('reply')).toBeUndefined();
    expect(ended).toEqual(['failed']);
  });

  const DIGITS = '1234567890123456';
  const hiding: [string, () => unknown][] = [
    ['a function', () => () => KEY],
    ['a symbol', () => ({ [Symbol('x')]: KEY })],
    ['a symbol of its own', () => Symbol(KEY)],
    ['a part that does not show', () => Object.defineProperty({}, 'x', { value: KEY })],
    [
      'a getter',
      () => ({
        get x() {
          return KEY;
        },
      }),
    ],
    ['bytes', () => new TextEncoder().encode(KEY)],
    ['a map', () => new Map([['x', KEY]])],
    ['an error', () => new Error(KEY)],
    [
      'a thing with a private part',
      () =>
        new (class {
          #key = KEY;
          tell() {
            return this.#key;
          }
        })(),
    ],
    ['a promise in an object', () => ({ later: Promise.resolve(KEY) })],
    ['what an object inherits', () => Object.create({ x: KEY })],
    ['a list that is more than a list', () => Object.assign([1], { [Symbol('x')]: KEY })],
    ['a list with another parent', () => Object.setPrototypeOf([1], { x: KEY })],
    ['a big number', () => BigInt(DIGITS)],
    [
      'an object that throws it',
      () =>
        new Proxy(
          {},
          {
            ownKeys() {
              throw new Error(KEY);
            },
          }
        ),
    ],
  ];
  it.each(hiding)('when the answer could hide it in %s, which is refused', async (_, answer) => {
    host('ask', answer);
    const [result] = await run(LOAN);
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/plain data/) });
    expect(runtime.getVariable('reply')).toBeUndefined();
    expect(ended).toEqual(['failed']);
  });

  it('when a key of digits comes back as a number', async () => {
    lender.lend = async () => ({ use: () => DIGITS, end: () => {} });
    host('ask', () => ({ n: Number(DIGITS) }));
    expect(await run(LOAN)).toMatchObject([{ error: expect.stringMatching(/give a borrowed/) }]);
  });

  it('only once the operation is done with it', async () => {
    const order: string[] = [];
    lender.lend = async () => ({ use: () => KEY, end: () => void order.push('back') });
    host('ask', async () => {
      await new Promise((done) => setTimeout(done, 5));
      order.push('asked');
    });
    await run(LOAN);
    expect(order).toEqual(['asked', 'back']);
  });

  it('and says so when the lender cannot record it', async () => {
    lender.lend = async () => ({
      use: () => KEY,
      end: () => {
        throw new Error(KEY);
      },
    });
    const [result] = await run(LOAN);
    expect(result).toMatchObject({
      success: false,
      error: expect.stringMatching(/could not record/),
    });
  });
});

describe('revoke', () => {
  const after = (step: string) => LOAN.replace('"hello")', `"hello")\n${step}`);

  it('of the name gives the key back once, and the rest of the block runs', async () => {
    expect(await run(after('revoke key\ntell("on")'))).toEqual([{ success: true }]);
    expect(ended).toEqual(['revoked']);
    expect(got.map(([name]) => name)).toEqual(['ask', 'tell']);
  });

  it('of the name ends every later use, also through a copy', async () => {
    const [result] = await run(after('let copy = key\nif (true) {\nrevoke copy\n}\nask(key)'));
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/loan is over/) });
    expect(got).toHaveLength(1);
    expect(ended).toEqual(['revoked']);
  });

  it('twice, or of a thing that is no borrowed key, fails', async () => {
    const failed = { success: false, error: expect.stringMatching(/no key was taken back/) };
    expect(await run(after('revoke key\nrevoke key'))).toMatchObject([failed]);
    expect(await run('let x = "hello"\nrevoke x')).toMatchObject([{ success: true }, failed]);
    expect(await run('revoke "vault:" + "A"')).toMatchObject([failed]);
  });

  it('of a pointer asks the lender, wherever it stands', async () => {
    const revoke = vi.fn();
    lender.revoke = revoke;
    expect(await run('revoke "vault:A"')).toEqual([{ success: true }]);
    expect(revoke).toHaveBeenCalledWith('vault:A');
  });

  it('of a text that is no pointer does not reach the lender', async () => {
    const revoke = vi.fn();
    lender.revoke = revoke;
    const [result] = await run(`revoke "${KEY}"`);
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/which key/) });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('waits for the lender', async () => {
    let over = false;
    lender.revoke = async () => {
      await new Promise((done) => setTimeout(done, 5));
      over = true;
    };
    host('tell', () => over);
    await run('revoke "vault:A"\nlet reply = tell()');
    expect(runtime.getVariable('reply')).toBe(true);
  });

  it('says so when no lender can, or when it does not say it did', async () => {
    expect(await run('revoke "vault:A"')).toMatchObject([
      { success: false, error: expect.stringMatching(/Nothing here can take/) },
    ]);
    const fails = () => Promise.reject(new Error(KEY));
    lender.revoke = fails;
    const notSaid = { success: false, error: expect.stringMatching(/did not say/) };
    expect(await run('revoke "vault:A"')).toMatchObject([notSaid]);
    lender.lend = async () => ({ use: () => KEY, end: fails });
    expect(await run(after('revoke key'))).toMatchObject([notSaid]);
  });
});

describe('what goes in and out beside a key is a copy', () => {
  const WITH_BOX = LOAN.replace('"hello"', 'box');

  it('an answer changed later does not change what the program has', async () => {
    const answer = { x: 'fine', list: [1, null, true, undefined] };
    host('ask', () => answer);
    expect(await run(LOAN)).toEqual([{ success: true }]);
    answer.x = KEY;
    expect(runtime.getVariable('reply')).toEqual({ x: 'fine', list: [1, null, true, undefined] });
  });

  it('an answer that reads differently each time is read once', async () => {
    let reads = 0;
    const part = () => ({ value: reads++ ? KEY : 'fine', enumerable: true, configurable: true });
    host('ask', () => new Proxy({ x: '' }, { getOwnPropertyDescriptor: part, get: () => KEY }));
    await run(LOAN);
    expect(runtime.getVariable('reply')).toEqual({ x: 'fine' });
  });

  it('an operation cannot leave the key in what it was given', async () => {
    const box = { headers: {} as Record<string, string> };
    runtime.setVariable('box', box as unknown as HoloScriptValue);
    host('ask', ([key, given]) => {
      (given as unknown as typeof box).headers.key = String(key);
      return 'hi';
    });
    expect(await run(WITH_BOX)).toEqual([{ success: true }]);
    expect(box).toEqual({ headers: {} });
  });

  it('a function given along with the key is refused, and nothing is called', async () => {
    runtime.setVariable('box', { call: () => {} } as unknown as HoloScriptValue);
    const [result] = await run(WITH_BOX);
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/go along with/) });
    expect(got).toEqual([]);
  });

  it('an object that holds itself is copied, and a name like __proto__ is only a name', async () => {
    const answer = JSON.parse('{ "__proto__": { "x": 1 } }');
    answer.self = answer;
    host('ask', () => answer);
    await run(LOAN);
    const reply = runtime.getVariable('reply') as unknown as typeof answer;
    expect(reply.self).toBe(reply);
    expect(reply).not.toBe(answer);
    expect(reply.x).toBeUndefined();
    runtime.setVariable('reply', 'done');
  });
});

it('two loans of one name, one inside the other, each give their own key', async () => {
  lender.lend = async ({ ref }) => ({ use: () => `${KEY} ${ref}`, end: () => {} });
  const inner = LOAN.replace('vault:A', 'vault:B');
  await run(LOAN.replace('\n}', `\n${inner}\nask(key, "again")\n}`));
  expect(got.map((call) => call[1])).toEqual([
    `${KEY} vault:A`,
    `${KEY} vault:B`,
    `${KEY} vault:A`,
  ]);
});

describe('with a small function', () => {
  const block = (body: string) => `borrow key from "vault:A" for ask until "5m" {\n${body}\n}`;

  it('the operation gets the key for each item', async () => {
    const results = await run(block('let replies = ["a", "b"].map(q => ask(key, q))'));
    expect(results).toEqual([{ success: true }]);
    expect(got).toEqual([
      ['ask', KEY, 'a'],
      ['ask', KEY, 'b'],
    ]);
    expect(runtime.getVariable('replies')).toEqual(['hi', 'hi']);
  });

  it.each([
    ['kept past its block', `${block('let later = q => ask(key, q)')}\nlater("a")`],
    ['used after the key is given back', block('let f = q => ask(key, q)\nrevoke key\nf("a")')],
  ])('one %s is refused', async (_, body) => {
    const results = await run(body);
    expect(results.some(({ success }) => !success)).toBe(true);
    expect(got).toEqual([]);
  });

  it.each([
    ['the program', 'let f = k => k\nf(key)'],
    ['a list', 'let xs = []\nxs.push(key)'],
    ['a list, through another', '[1].reduce((a, b) => a, key)'],
  ])('a function of %s is not handed the key', async (_, body) => {
    const [result] = await run(block(body));
    expect(result.success).toBe(false);
  });

  it('a misuse that a function of the host swallows still fails the block', async () => {
    runtime.registerFunction('quietly', (async ([use]: HoloScriptValue[]) => {
      await (use as unknown as () => Promise<unknown>)().catch(() => {});
      return 'fine';
    }) as never);
    const [result] = await run(block('quietly(() => tell(key))'));
    expect(result).toMatchObject({ success: false, error: expect.stringMatching(/refused to/) });
    expect(ended).toEqual(['failed']);
  });

  it('an operation is not told what it was called on, which the program may have made', async () => {
    const on: unknown[] = [];
    const send = takesKey(function (this: unknown) {
      on.push(this);
      return 'sent';
    });
    runtime.setVariable('send', send as unknown as HoloScriptValue);
    await run(
      'let box = { go: send }\nbox.go("no key")\nborrow key from "vault:A" for box.go until "5m" {\nbox.go(key)\n}'
    );
    expect(on).toHaveLength(2);
    expect(on[0]).toHaveProperty('go');
    expect(on[1]).toBeUndefined();
  });
});

describe('a return in a borrow in an if', () => {
  const inIf = (inner: string) =>
    `if (true) {\n${LOAN.replace('\n}', `\n${inner}\n}`)}\n}\ntell("on")`;

  it('ends the action, once the key is back', async () => {
    const results = await run(inIf('return reply'));
    expect(results.at(-1)).toEqual({ success: true, output: 'hi' });
    expect(ended).toEqual(['returned']);
    expect(got.map(([name]) => name)).toEqual(['ask']);
  });

  it('also when it returns nothing, or a step before it failed', async () => {
    await run(inIf('return'));
    await run(inIf('tell(key)\nreturn reply'));
    expect(got.map(([name]) => name)).toEqual(['ask', 'ask']);
    expect(ended).toEqual(['returned', 'failed']);
  });
});
