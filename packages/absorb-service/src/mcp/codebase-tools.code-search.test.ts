/**
 * End to end: a question about what code does finds the file by the words inside
 * it and gets the answering line, masked, as the file stands now.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, expect, it } from 'vitest';
import { matchingLines } from '../engine/code-lines';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

const saved = { ...process.env };
const made: string[] = [];
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string): string => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};
/** All small letters, so it would survive whole as one stored word. */
const keyBody = 'qz7k'.repeat(10);
const secret = 'sk' + '-ant-' + keyBody;

const teller = (days: string): string => `export class Teller {
  open() {
    return 1;
  }

  settle(order: string) {
    // Refunds reach the customer within ${days} working days.
    return order;
  }

  connect() {
    const refundsKey = '${secret}'; // refunds billing
    return refundsKey;
  }
}
`;

it('answers from inside code, follows edits and never shows a key', async () => {
  const repo = tmp('holoabsorb-code-repo-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  const write = (file: string, text: string) => fs.writeFileSync(path.join(repo, file), text);
  git('init', '-q');
  git('config', 'user.email', 'test@example.test');
  git('config', 'user.name', 'Test');
  write('teller.ts', teller('nine'));
  for (const name of ['garden', 'engine', 'planet', 'violin'])
    write(`${name}.ts`, `export class ${name} {\n  open() {\n    return '${name}';\n  }\n}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  resetCodebaseToolStateForTests();
  const cache = tmp('holoabsorb-code-cache-');
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: cache,
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  const absorb = (force: boolean) =>
    handleCodebaseTool('holo_absorb_repo', { rootDir: repo, force, outputFormat: 'graph' });
  const ask = async (query: string) => {
    const reply = (await handleGraphRagTool('holo_semantic_search', {
      query,
      useCachedAbsorbIndex: true,
    })) as {
      results: Array<{
        type: string;
        file: string;
        line: number;
        text?: string;
        moreLines?: Array<{ line: number; text: string }>;
      }>;
    };
    expect(JSON.stringify(reply)).not.toContain(secret);
    return reply.results;
  };

  await absorb(true);
  const question = 'how many working days until refunds reach the customer';
  const [first] = await ask(question);
  expect(first).toMatchObject({
    file: 'teller.ts',
    line: 7,
    text: '// Refunds reach the customer within nine working days.',
  });
  // The key's own line matches too: it is shown, with the key masked.
  const shown = [first, ...(first.moreLines ?? [])];
  expect(shown.find(({ line }) => line === 12)?.text).toContain('REDACTED');

  // Only a word inside the file, in no name or path, leads here.
  const found = await ask('customer refunds');
  expect(new Set(found.map(({ file }) => file))).toEqual(new Set(['teller.ts']));
  expect(found.filter(({ type }) => type === 'file').length).toBeLessThanOrEqual(1);

  // Edited but not absorbed again: refused, so old and new are never mixed.
  write('teller.ts', teller('twelve'));
  expect(await ask(question)).toBeUndefined();
  await absorb(false);
  expect((await ask(question))[0].text).toContain('within twelve working days');

  for (const name of fs.readdirSync(cache, { recursive: true }) as string[]) {
    const file = path.join(cache, name);
    if (!fs.statSync(file).isFile()) continue;
    // Stored words are split at dashes, so look for the key's body.
    expect(fs.readFileSync(file, 'latin1')).not.toContain(keyBody);
  }
}, 60_000);

it('reads only files inside the project, and only of a size that is indexed', async () => {
  const repo = tmp('holoabsorb-lines-');
  const outside = tmp('holoabsorb-outside-');
  const line = 'const refund = 9; // refund days\n';
  fs.writeFileSync(path.join(outside, 'private.ts'), line);
  fs.symlinkSync(path.join(outside, 'private.ts'), path.join(repo, 'link.ts'));
  fs.writeFileSync(path.join(repo, 'ok.ts'), line);
  fs.writeFileSync(path.join(repo, 'big.ts'), line.repeat(40_000));
  const read = (file: string) => matchingLines(repo, file, 'refund days', 'x');

  expect(await read('ok.ts')).toEqual([{ line: 1, text: line.trim() }]);
  expect(await read('link.ts')).toEqual([]);
  expect(await read(path.join('..', path.basename(outside), 'private.ts'))).toEqual([]);
  expect(await read('big.ts')).toEqual([]);
  expect(await read('missing.ts')).toEqual([]);
});
