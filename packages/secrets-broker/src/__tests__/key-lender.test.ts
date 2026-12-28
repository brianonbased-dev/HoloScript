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
