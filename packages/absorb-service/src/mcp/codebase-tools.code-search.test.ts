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
import { HybridLexicalIndex } from '../engine/HybridRetrieval';
import type { ExternalSymbolDefinition } from '../engine/types';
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
  const notes = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} is about walks.\n`);
  notes[2] = 'Parcel storage: parcel storage is on the ground floor, by the parcel storage door.\n';
  notes[55] = 'After ten days a parcel leaves storage and goes back.\n';
  write('notes.md', notes.join('\n'));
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
  const ask = async (query: string, more = {}) => {
    const reply = (await handleGraphRagTool('holo_semantic_search', {
      query,
      useCachedAbsorbIndex: true,
      ...more,
    })) as {
      results: Array<{
        type?: string;
        file: string;
        line: number;
        text?: string;
        moreLines?: Record<string, string>;
      }>;
    };
    expect(JSON.stringify(reply)).not.toContain(secret);
    return reply.results;
  };

  await absorb(true);
  const question = 'how many working days until refunds reach the customer';
  // A short reply holds the line itself and nothing else about it.
  const [brief] = await ask(question);
  expect(brief).toMatchObject({
    file: 'teller.ts',
    line: 6,
    text: 'settle(order: string) {\n// Refunds reach the customer within nine working days.\nreturn order;',
  });
  expect(Object.keys(brief).filter((key) => key !== 'moreLines')).toEqual(['file', 'line', 'text']);
  const [first] = await ask(question, { whole: true });
  expect(first).toMatchObject({
    file: 'teller.ts',
    line: 1, // the passage is shown whole, and it starts here
    text: expect.stringContaining('// Refunds reach the customer within nine working days.'),
  });
  // The key's own line matches too: it is shown, with the key masked.
  const shown = [first.text, ...Object.values(first.moreLines ?? {})];
  expect(shown.some((text) => text?.includes('REDACTED'))).toBe(true);

  // Only a word inside the file, in no name or path, leads here.
  const found = await ask('customer refunds');
  expect(new Set(found.map(({ file }) => file))).toEqual(new Set(['teller.ts']));
  expect(found.filter(({ type }) => type === 'file').length).toBeLessThanOrEqual(1);

  // A text file shows its best passage, and the other place that matches as well.
  const [note] = await ask('parcel storage');
  const places = JSON.stringify([note.text, note.moreLines]);
  expect(note.file).toBe('notes.md');
  expect(places).toContain('ground floor');
  expect(places).toContain('After ten days');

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

it('finds the answering file behind many files that only share a name with the question', async () => {
  const repo = tmp('holoabsorb-crowd-repo-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  for (let i = 0; i < 60; i++) {
    fs.mkdirSync(path.join(repo, `part${i}`));
    fs.writeFileSync(path.join(repo, `part${i}/parcel-desk.ts`), `export const colour = ${i};\n`);
  }
  const answer = '// On holidays the desk for a parcel closes at noon.';
  fs.writeFileSync(path.join(repo, 'hours.ts'), `${answer}\nexport const closing = 12;\n`);
  git('init', '-q');
  git('config', 'user.email', 'test@example.test');
  git('config', 'user.name', 'Test');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  resetCodebaseToolStateForTests();
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-crowd-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
  const reply = (await handleGraphRagTool('holo_semantic_search', {
    query: 'when does the parcel desk close on holidays',
    useCachedAbsorbIndex: true,
  })) as { results: Array<{ file: string; text?: string }> };
  expect(reply.results[0]).toMatchObject({
    file: 'hours.ts',
    text: expect.stringContaining(answer),
  });
}, 60_000);

it('reads only files inside the project, and only of a size that is indexed', async () => {
  const repo = tmp('holoabsorb-lines-');
  const outside = tmp('holoabsorb-outside-');
  const line = 'const refund = 9; // refund days\n';
  fs.writeFileSync(path.join(outside, 'private.ts'), line);
  fs.symlinkSync(path.join(outside, 'private.ts'), path.join(repo, 'link.ts'));
  fs.writeFileSync(path.join(repo, 'ok.ts'), line);
  fs.writeFileSync(path.join(repo, 'big.ts'), line.repeat(40_000));
  const read = (file: string) => matchingLines(repo, file, 'refund days');

  expect(await read('ok.ts')).toEqual([{ line: 1, text: line.trim() }]);
  expect(await read('link.ts')).toEqual([]);
  expect(await read(path.join('..', path.basename(outside), 'private.ts'))).toEqual([]);
  expect(await read('big.ts')).toEqual([]);
  expect(await read('missing.ts')).toEqual([]);
});

it('shows the answer that stands a line away from the matching words', async () => {
  const repo = tmp('holoabsorb-near-');
  const filler = Array.from({ length: 30 }, (_, i) => `step${i}();`);
  const lines = [...filler, '// refund deadline in days', 'const limit = 14;', ...filler];
  fs.writeFileSync(path.join(repo, 'near.ts'), lines.join('\n'));
  expect(await matchingLines(repo, 'near.ts', 'refund deadline')).toContainEqual({
    line: 30,
    text: 'step29();\n// refund deadline in days\nconst limit = 14;',
  });
});

it('judges a code result by its whole file, not by its name alone', () => {
  const symbol = (name: string, filePath: string, more = {}): ExternalSymbolDefinition => ({
    name,
    type: 'function',
    language: 'typescript',
    visibility: 'public',
    filePath,
    line: 1,
    column: 0,
    ...more,
  });
  const open = symbol('open', 'teller.ts');
  const other = symbol('open', 'garden.ts');
  const whole = symbol('teller.ts', 'teller.ts', { type: 'file', words: 'refund reach customer' });
  const index = new HybridLexicalIndex([open, other, whole].map((entry) => ({ symbol: entry })));
  const judge = index.relevanceScorer('refund customer');
  expect(judge?.(open)).toBeCloseTo(1);
  expect(judge?.(other)).toBe(0);
});
