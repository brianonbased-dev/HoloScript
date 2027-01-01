/**
 * End to end, as an agent sees it: absorb a repo of notes and settings, ask a
 * question, and get the answering lines back; edit the file and get the new ones.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, expect, it, vi } from 'vitest';
import { EmbeddingIndex } from '../engine/EmbeddingIndex';
import * as house from '../engine/house-search';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

const saved = { ...process.env };
const made: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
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

it('answers from notes, follows edits, masks keys and names files cut short', async () => {
  const secret = 'sk' + '-ant-' + 'Q7'.repeat(20);
  const repo = tmp('holoabsorb-text-repo-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  const save = (days: string) => {
    fs.writeFileSync(
      path.join(repo, 'refunds.md'),
      `# Refunds\n\nRefunds are paid within ${days} working days.\nThe billing key is ${secret}\n`
    );
    git('add', '.');
    git('commit', '-q', '-m', days);
  };
  git('init', '-q');
  git('config', 'user.email', 'test@example.test');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'pay.ts'), 'export function pay() {}\n');
  fs.writeFileSync(path.join(repo, 'dump.csv'), 'one,two,three,four\n'.repeat(5000));
  save('nine');
  fs.mkdirSync(path.join(repo, 'old'));
  fs.copyFileSync(path.join(repo, 'refunds.md'), path.join(repo, 'old/refunds.md'));
  git('add', '.');
  git('commit', '-q', '-m', 'copy');
  resetCodebaseToolStateForTests();
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-text-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });

  const absorb = async (force: boolean) =>
    (await handleCodebaseTool('holo_absorb_repo', {
      rootDir: repo,
      force,
      outputFormat: 'graph',
    })) as Record<string, unknown>;
  const ask = async (query = 'how long do refunds take', more = {}) => {
    const reply = (await handleGraphRagTool('holo_semantic_search', {
      query,
      useCachedAbsorbIndex: true,
      ...more,
    })) as {
      weakResultsHeldBack?: number;
      hint?: string;
      results: Array<{ file: string; line: number; text?: string }>;
    };
    expect(JSON.stringify(reply)).not.toContain(secret);
    return reply;
  };

  // Every later absorb must still say it, also when that file did not change.
  const textCutShort = { count: 1, files: ['dump.csv'] };
  expect(await absorb(true)).toMatchObject({ textCutShort });
  expect(await absorb(false)).toMatchObject({ cached: true, textCutShort });
  const [refund] = (await ask()).results;
  expect(refund).toMatchObject({
    file: 'refunds.md',
    line: 1,
    text: expect.stringContaining('within nine working days'),
  });

  // The reply holds what helps and nothing empty; the scores are there on request.
  expect(Object.keys(refund)).toEqual(['file', 'line', 'text', 'alsoIn']);
  expect(refund).toMatchObject({ alsoIn: ['old/refunds.md'] });
  const [scored] = (await ask(undefined, { includeScores: true })).results;
  expect(scored).toMatchObject({
    score: expect.any(Number),
    language: 'plaintext',
    lexicalScore: expect.any(Number),
  });
  const [code] = (await ask('pay')).results;
  expect(Object.keys(code)).toEqual(['name', 'type', 'file', 'line', 'signature', 'score']);

  const nothing = await ask('zebra quantum marmalade');
  expect(nothing).toMatchObject({ results: [], hint: expect.stringContaining('includeWeak') });
  const weak = await ask('zebra quantum marmalade', { includeWeak: true });
  expect(weak.results).toHaveLength(nothing.weakResultsHeldBack ?? 0);
  expect(weak.results.length).toBeGreaterThan(0);

  // Whether it is here is judged by the whole project's words, not by the files read.
  const words = vi.spyOn(EmbeddingIndex.prototype, 'projectWords');
  const search = vi.spyOn(house, 'placesByHouse');
  await ask('how long do refunds take');
  expect(words).toHaveBeenCalled();
  expect(search.mock.lastCall?.[5]).toBe(words.mock.results.at(-1)?.value);

  // The copy keeps the old text, so after the edit both versions are true of a file.
  save('twelve');
  expect(await absorb(false)).toMatchObject({ incremental: true, textCutShort });
  const edited = (await ask()).results.find((hit) => hit.file === 'refunds.md');
  expect(edited?.text).toContain('within twelve working days');

  // After a restart the saved vectors are used, unless the file was changed since.
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const restart = async () => {
    log.mockClear();
    resetCodebaseToolStateForTests(false);
    await absorb(false);
    expect((await ask()).results.map((hit) => hit.file)).toContain('refunds.md');
    return log.mock.calls.some(([line]) => String(line).includes('loaded embeddings from disk'));
  };
  expect(await restart()).toBe(true);
  const cache = process.env.HOLOSCRIPT_CACHE_DIR as string;
  for (const name of fs.readdirSync(cache, { recursive: true }) as string[]) {
    if (!name.endsWith('embeddings-cache.bin')) continue;
    // Several names can be one file, so set the bytes rather than flip them.
    const bytes = fs.readFileSync(path.join(cache, name));
    bytes.fill(1, bytes.length - 4);
    fs.writeFileSync(path.join(cache, name), bytes);
  }
  expect(await restart()).toBe(false);
}, 60_000);

it('answers from the end of a text of more than a megabyte', async () => {
  const repo = tmp('holoabsorb-long-repo-');
  const line = 'The office keeps its usual papers in the usual order.\n';
  fs.writeFileSync(
    path.join(repo, 'law.md'),
    `${line.repeat(22_000)}\n## Gnomes\n\nThe gnome tax is seven florins.\n`
  );
  fs.writeFileSync(path.join(repo, 'note.md'), 'The canteen opens at noon.\n');
  resetCodebaseToolStateForTests();
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-long-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  await handleCodebaseTool('holo_absorb_repo', { rootDir: repo, force: true });
  const reply = (await handleGraphRagTool('holo_semantic_search', {
    query: 'how much is the gnome tax',
    useCachedAbsorbIndex: true,
  })) as { results: Array<{ file: string; text?: string }> };
  expect(reply.results[0]).toMatchObject({
    file: 'law.md',
    text: expect.stringContaining('seven florins'),
  });
});
