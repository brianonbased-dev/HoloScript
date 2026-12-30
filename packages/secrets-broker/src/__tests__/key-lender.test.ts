import { beforeEach, describe, expect, it } from 'vitest';
import { createKeyLender, createKeyLoanReceipts, type KeyLoanReceipt } from '../key-lender';
import { createSecretResolver } from '../secret-resolver';

// Made up. No real key is used here.
const KEY = 'made-up-key-for-a-test';
const TERMS = { ref: 'vault:A', operations: ['ask'], seconds: 300 };

let clock: number;
const now = () => new Date(clock);
const store = {
  get: async ({ ownerId, ref }: { ownerId: string; ref: string }) => {
    if (ownerId !== 'infra' || ref !== 'vault:A') throw new RangeError('not there');
    return { value: KEY };
  },
};
const lender = (authenticatedOwnerId: string | null = 'infra') =>
  createKeyLender({
    resolver: createSecretResolver({ store: store as never, now }),
    authenticatedOwnerId,
    now,
  });
beforeEach(() => {
  clock = Date.parse('2026-01-01T00:00:00Z');
});

it('lends the key for its operation, and both receipts say who, what and how', async () => {
  const holoKey = lender();
  const loan = await holoKey.lend(TERMS);
  expect(loan.use('ask')).toBe(KEY);
  expect(loan.use('ask')).toBe(KEY);
  clock += 1000;
  loan.end('finished');
  const [lent, returned] = holoKey.receipts.chain();
  expect(lent).toMatchObject({
    event: 'key.lent',
    ownerId: 'infra',
    ref: 'vault:A',
    operations: ['ask'],
    seconds: 300,
    at: '2026-01-01T00:00:00.000Z',
  });
  expect(returned).toMatchObject({
    event: 'key.returned',
    loanId: lent.loanId,
    how: 'finished',
    at: '2026-01-01T00:00:01.000Z',
  });
  expect(holoKey.receipts.verify()).toEqual({ ok: true, brokenAt: null });
  expect(JSON.stringify(holoKey.receipts.chain())).not.toContain(KEY);
});

it('gives no key once the loan is over, and it ends once', async () => {
  const holoKey = lender();
  const loan = await holoKey.lend(TERMS);
  loan.end('failed');
  loan.end('finished');
  expect(() => loan.use('ask')).toThrow(/over/);
  expect(holoKey.receipts.chain().map((r) => r.how)).toEqual([null, 'failed']);
});

it('gives no key when the time is up, and says it expired', async () => {
  const holoKey = lender();
  const loan = await holoKey.lend(TERMS);
  clock += 299_999;
  expect(loan.use('ask')).toBe(KEY);
  clock += 1;
  expect(() => loan.use('ask')).toThrow(/over/);
  loan.end('finished');
  expect(holoKey.receipts.chain().map((r) => r.how)).toEqual([null, 'expired']);
});

it('says a loan expired, even when nobody used it again', async () => {
  const holoKey = lender();
  const loan = await holoKey.lend(TERMS);
  clock += 300_000;
  loan.end('finished');
  expect(holoKey.receipts.chain()[1].how).toBe('expired');
});

it('gives no key for another operation', async () => {
  const asked = ['ask'];
  const loan = await lender().lend({ ...TERMS, operations: asked });
  asked.push('tell');
  expect(() => loan.use('tell')).toThrow(/not for that/);
});

describe('refused, with a receipt that holds no key', () => {
  it.each([
    ['nobody signed in', null, TERMS, 'AuthRequiredError'],
    ['another owner', 'alice', TERMS, 'RangeError'],
    ['no operation', 'infra', { ...TERMS, operations: [] }, 'KeyLoanError'],
    ['too short', 'infra', { ...TERMS, seconds: 59 }, 'KeyLoanError'],
    ['too long', 'infra', { ...TERMS, seconds: 3601 }, 'KeyLoanError'],
    ['no time', 'infra', { ...TERMS, seconds: NaN }, 'KeyLoanError'],
    ['a pasted key', 'infra', { ...TERMS, ref: KEY }, 'KeyLoanError'],
  ])('%s', async (_, owner, terms, how) => {
    const holoKey = lender(owner);
    await expect(holoKey.lend(terms)).rejects.toThrow();
    expect(holoKey.receipts.chain()).toMatchObject([{ event: 'key.refused', loanId: null, how }]);
    expect(JSON.stringify(holoKey.receipts.chain())).not.toContain(KEY);
  });
});

it('a receipt changed afterwards breaks the chain, whichever part it is', async () => {
  const kept: KeyLoanReceipt[] = [];
  const receipts = createKeyLoanReceipts((receipt) => void kept.push(receipt));
  const resolver = createSecretResolver({ store: store as never, now });
  const loan = await createKeyLender({
    resolver,
    authenticatedOwnerId: 'infra',
    receipts,
    now,
  }).lend(TERMS);
  loan.end('finished');
  expect(kept).toEqual(receipts.chain());
  const changes = {
    event: 'key.refused',
    loanId: 'x',
    ownerId: 'x',
    ref: 'x',
    operations: ['x'],
    seconds: 1,
    how: 'x',
    at: 'x',
  };
  for (const [field, value] of Object.entries(changes)) {
    const chain = receipts.chain()[0] as unknown as Record<string, unknown>;
    const before = chain[field];
    chain[field] = value;
    expect(receipts.verify(), field).toMatchObject({ ok: false, brokenAt: 0 });
    chain[field] = before;
  }
  expect(receipts.verify().ok).toBe(true);
});

describe('revoke', () => {
  const events = (holoKey: ReturnType<typeof lender>) =>
    holoKey.receipts.chain().map((r) => [r.event, r.how]);

  it.each(['vault:A', 'infra://A', 'infra://mcp/A'])('%s ends every loan of key A', async (ref) => {
    const holoKey = lender();
    const loans = [await holoKey.lend(TERMS), await holoKey.lend(TERMS)];
    holoKey.revoke(ref);
    for (const loan of loans) expect(() => loan.use('ask')).toThrow(/over/);
    loans[0].end('finished');
    expect(events(holoKey)).toEqual([
      ['key.lent', null],
      ['key.lent', null],
      ['key.returned', 'revoked'],
      ['key.returned', 'revoked'],
      ['key.revoked', '2 loans'],
    ]);
    expect(holoKey.receipts.verify().ok).toBe(true);
    expect(holoKey.receipts.chain().at(-1)).toMatchObject({ ownerId: 'infra', ref });
  });

  it('leaves another key lent, and a later loan is a new one', async () => {
    const holoKey = lender();
    const loan = await holoKey.lend(TERMS);
    holoKey.revoke('vault:AA');
    expect(loan.use('ask')).toBe(KEY);
    expect(events(holoKey).at(-1)).toEqual(['key.revoked', '0 loans']);
    holoKey.revoke('vault:A');
    expect((await holoKey.lend(TERMS)).use('ask')).toBe(KEY);
  });

  it('a loan that ended before is not counted', async () => {
    const holoKey = lender();
    (await holoKey.lend(TERMS)).end('finished');
    holoKey.revoke('vault:A');
    expect(events(holoKey).at(-1)).toEqual(['key.revoked', '0 loans']);
  });

  it('a loan being made meanwhile is not made', async () => {
    const holoKey = lender();
    const making = holoKey.lend(TERMS);
    holoKey.revoke('infra://A');
    await expect(making).rejects.toThrow(/taken back/);
    expect(events(holoKey)).toEqual([
      ['key.revoked', '0 loans'],
      ['key.refused', 'KeyLoanError'],
    ]);
  });

  it.each([
    ['nobody signed in', null, 'vault:A', 'AuthRequiredError'],
    ['no pointer', 'infra', KEY, 'KeyLoanError'],
  ])('%s is refused, with a receipt that repeats nothing', (_, owner, ref, how) => {
    const holoKey = lender(owner);
    expect(() => holoKey.revoke(ref)).toThrow();
    expect(events(holoKey)).toEqual([['key.refused', how]]);
    expect(JSON.stringify(holoKey.receipts.chain())).not.toContain(KEY);
  });

  it('ends every loan although a receipt cannot be kept, and says so', async () => {
    const receipts = createKeyLoanReceipts();
    const append = receipts.append;
    const holoKey = createKeyLender({
      resolver: createSecretResolver({ store: store as never, now }),
      authenticatedOwnerId: 'infra',
      receipts,
      now,
    });
    const loans = [await holoKey.lend(TERMS), await holoKey.lend(TERMS)];
    receipts.append = (event) => {
      if (event.event === 'key.returned') throw new Error('full');
      return append(event);
    };
    expect(() => holoKey.revoke('vault:A')).toThrow(/without its receipt/);
    for (const loan of loans) expect(() => loan.use('ask')).toThrow(/over/);
  });
});
