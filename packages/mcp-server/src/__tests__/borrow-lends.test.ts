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
const text = readFileSync(join(__dirname, '../../../../docs/proposals/borrow.md'), 'utf8');
const source = /```holo\n([\s\S]*?)```/.exec(text)?.[1] ?? '';

async function shop(authenticatedOwnerId: string | null) {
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
  const asked: unknown[] = [];
  const ask = takesKey((args: unknown[]) => {
    asked.push(args[0]);
    return 'blue';
  });
  runtime.registerFunction('ask', ask);
  const heard: unknown[] = [];
  runtime.on('answered', (data) => void heard.push(data));
  const result = parseHolo(source);
  expect(result.success).toBe(true);
  const steps = await runtime.executeHoloProgram(result.ast!.logic!.actions[0].body);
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
