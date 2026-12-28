/** `borrow` end to end: the language, the runner and a HoloKey vault. The key is made up. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHolo } from '@holoscript/core';
import { HoloScriptRuntime, takesKey, type KeyLender } from '@holoscript/core/runtime';
import {
  createEnvKekProvider,
  createInMemorySecretBackend,
  createKeyLender,
  createSecretResolver,
  createSecretStore,
  generateKekBase64,
  KEK_CURRENT_ENV,
  kekEnvVar,
} from '@holoscript/secrets-broker';
import { expect, it } from 'vitest';

const KEY = 'made-up-key-for-a-test';
const example = (name: string) => {
  const text = readFileSync(join(__dirname, `../../../../docs/proposals/${name}.md`), 'utf8');
  return /```holo\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
};

async function shop(
  authenticatedOwnerId: string | null,
  source = example('borrow'),
  duringAsk: (stop: () => Promise<unknown>) => unknown = () => {}
) {
  const env = { [KEK_CURRENT_ENV]: 'v1', [kekEnvVar('v1')]: generateKekBase64() };
  const store = createSecretStore({
    backend: createInMemorySecretBackend(),
    kekProvider: createEnvKekProvider({ env }),
  });
  await store.put({ ownerId: 'infra', name: 'OPENAI_API_KEY', value: KEY });
  const lender = createKeyLender({
    resolver: createSecretResolver({ store }),
    authenticatedOwnerId,
  });

  const runtime = new HoloScriptRuntime();
  // HoloKey's lender fits the runner's, though neither package knows the other.
  const fits: KeyLender = lender;
  runtime.setKeyLender(fits);
  const result = parseHolo(source);
  expect(result.success).toBe(true);
  const [answer, stopAction] = result.ast!.logic!.actions;
  const stop = () => runtime.executeHoloProgram(stopAction.body);
  const asked: unknown[] = [];
  const ask = takesKey(async (args: unknown[]) => {
    asked.push(args[0]);
    await duringAsk(stop);
    return 'blue';
  });
  runtime.registerFunction('ask', ask);
  const heard: unknown[] = [];
  runtime.on('answered', (data) => void heard.push(data));
  const steps = await runtime.executeHoloProgram(answer.body);
  return { steps, asked, heard, receipts: lender.receipts };
}

it('the example in the document asks with the key and leaves two receipts', async () => {
  const { steps, asked, heard, receipts } = await shop('infra');
  expect(steps).toEqual([{ success: true }]);
  expect(asked).toEqual([KEY]);
  expect(heard).toEqual(['blue']);
  expect(receipts.chain().map((r) => [r.event, r.how])).toEqual([
    ['key.lent', null],
    ['key.returned', 'finished'],
  ]);
  expect(receipts.verify().ok).toBe(true);
  expect(JSON.stringify([steps, heard, receipts.chain()])).not.toContain(KEY);
});

it.each([['nobody'], ['someone else']])('for %s it does not run', async (who) => {
  const { steps, asked, heard, receipts } = await shop(who === 'nobody' ? null : 'alice');
  expect(steps).toMatchObject([{ success: false }]);
  expect([...asked, ...heard]).toEqual([]);
  expect(receipts.chain().map((r) => r.event)).toEqual(['key.refused']);
});

it('revoke: the example in its document gives the key back early', async () => {
  const { steps, heard, receipts } = await shop('infra', example('revoke'));
  expect(steps).toEqual([{ success: true }]);
  expect(heard).toEqual(['blue']);
  expect(receipts.chain().map((r) => r.how)).toEqual([null, 'revoked']);
});

it('revoke: a stop from another action ends the loan while its block still runs', async () => {
  const twice = example('revoke').replace('revoke key', 'let again = ask(key, question)');
  const stopped = await shop('infra', twice, (stop) => stop());
  expect(stopped.steps).toMatchObject([{ success: false }]);
  expect(stopped.asked).toEqual([KEY]);
  expect(stopped.receipts.chain().map((r) => [r.event, r.how])).toEqual([
    ['key.lent', null],
    ['key.returned', 'revoked'],
    ['key.revoked', '1 loans'],
  ]);
  expect((await shop('infra', twice)).asked).toEqual([KEY, KEY]);
});
