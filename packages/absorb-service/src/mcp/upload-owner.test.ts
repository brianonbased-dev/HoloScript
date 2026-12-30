/**
 * End to end: files a caller sends in answer that caller and nobody else, and are never
 * mistaken for a project on disk. "ann" and "bob" are two callers of one server.
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbeddingIndex } from '../engine/EmbeddingIndex';
import { GitChangeDetector } from '../engine/GitChangeDetector';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { UPLOAD_FOLDER_PREFIX } from '../engine/project-files';
import { handleGraphRagTool } from './graph-rag-tools';
import { runAsCaller, type Caller } from './upload-owner';

const saved = { ...process.env };
let base: string;
let repo: string;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'holo-upload-owner-')));
  repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  resetCodebaseToolStateForTests();
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: path.join(base, 'cache'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_ALLOWED_ROOTS: base,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
    ABSORB_GRAPH_STATUS_SNAPSHOT_TTL_MS: '60000',
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(base, { recursive: true, force: true });
});

const ann: Caller = { principal: 'ann', mayNameFolders: false };
const bob: Caller = { principal: 'bob', mayNameFolders: false };
const nameless: Caller = { mayNameFolders: false };
const owner: Caller = { principal: 'owner', mayNameFolders: true };

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@example.test', '-c', 'user.name=T', ...args], {
    cwd: repo,
  });
const project = (gitFolder = path.join(repo, '.git')) => {
  fs.writeFileSync(
    path.join(repo, 'shop.ts'),
    '/** Opens the shop door in the morning. */\nexport function openShopDoor() {\n  return 1;\n}\n'
  );
  git('init', '-q', ...(gitFolder.startsWith(repo) ? [] : ['--separate-git-dir', gitFolder]));
  git('add', 'shop.ts');
  git('commit', '-q', '-m', 'x');
};
const tool = async (who: Caller, name: string, args: Record<string, unknown>) =>
  (await runAsCaller(who, () =>
    /semantic|ask|visual/.test(name)
      ? handleGraphRagTool(name, args)
      : handleCodebaseTool(name, args)
  )) as Record<string, any>;
const SECRET = 'mixSecretGravy';
const sourceFiles = [
  {
    path: 'gravy.ts',
    content: `/** Mixes the family gravy recipe. */\nexport function ${SECRET}() {\n  return stirPot();\n}\nexport function stirPot() {\n  return 2;\n}\n`,
  },
];
const send = (who: Caller, more = {}) =>
  tool(who, 'holo_absorb_repo', { sourceFiles, outputFormat: 'graph', ...more });
const read = (who: Caller) =>
  tool(who, 'holo_absorb_repo', { rootDir: repo, force: false, outputFormat: 'graph' });
const search = (who: Caller, query = 'family gravy recipe') =>
  tool(who, 'holo_semantic_search', { query, useCachedAbsorbIndex: true });
const everyQuestion: Array<[string, string, Record<string, unknown>]> = [
  ['search', 'holo_semantic_search', { query: 'family gravy', useCachedAbsorbIndex: true }],
  ['ask', 'holo_ask_codebase', { question: 'how is the family gravy mixed?' }],
  ['picture', 'holo_visual_graph_context', { selectedNodeIds: ['stirPot'] }],
  ['find', 'holo_query_codebase', { query: 'find', queryType: 'find', symbolName: 'stirPot' }],
  ['callers', 'holo_query_codebase', { query: 'x', queryType: 'callers', symbolName: 'stirPot' }],
  ['symbols', 'holo_query_codebase', { query: 'x', queryType: 'symbols', filePath: 'gravy.ts' }],
  ['impact', 'holo_impact_analysis', { changedSymbol: 'stirPot' }],
  ['status', 'holo_graph_status', {}],
];
// What the question itself said is not a leak, so it is taken out of the reply first.
const reveals = (reply: unknown, args: Record<string, unknown>) => {
  let text = JSON.stringify(reply);
  for (const value of Object.values(args).flat())
    if (typeof value === 'string') text = text.replaceAll(value, '');
  return [SECRET, 'gravy.ts', UPLOAD_FOLDER_PREFIX].some((mark) => text.includes(mark));
};

it('answers the caller who sent the files, wherever the server stands', async () => {
  await send(ann);
  expect(JSON.stringify((await search(ann)).results)).toContain(SECRET);
  const asked = await tool(ann, 'holo_ask_codebase', { question: 'how is the gravy mixed?' });
  expect(asked.error).toBeUndefined();
  expect(JSON.stringify(asked)).toContain(SECRET);
}, 60_000);

it('shows the sender the picture and the status of their own files', async () => {
  await send(ann);
  for (const [, name, args] of [everyQuestion[2], everyQuestion[7]]) {
    expect(reveals(await tool(ann, name, args), args), name).toBe(true);
  }
}, 60_000);

it('answers after files were read in the background', async () => {
  const { jobId } = await send(ann, { async: true });
  await vi.waitFor(async () => {
    const job = await tool(ann, 'holo_get_absorb_status', { jobId });
    expect(job.status).toBe('complete');
  }, 20_000);
  expect(JSON.stringify((await search(ann)).results)).toContain(SECRET);
}, 60_000);

it('keeps the files for their sender after a question about the project', async () => {
  await send(ann);
  expect(await tool(ann, 'holo_query_codebase', { query: 'stats' })).toHaveProperty('error');
  expect(JSON.stringify((await search(ann)).results)).toContain(SECRET);
}, 60_000);

describe.each(everyQuestion)('%s', (_label, name, args) => {
  it.each([
    ['another caller', bob, ann],
    ['a caller with no name', nameless, ann],
    ['one nameless caller from another', nameless, nameless],
  ])(
    'does not show the files to %s',
    async (_who, asker, sender) => {
      await send(sender);
      if (name === 'holo_graph_status') await tool(sender, name, args);
      const reply = await tool(asker, name, args);
      expect(reveals(reply, args)).toBe(false);
      if (name === 'holo_graph_status') expect(reply.inMemory).toBe(false);
    },
    60_000
  );

  it('shows nothing when only the numbers were asked for', async () => {
    await send(ann, { outputFormat: 'stats' });
    expect(reveals(await tool(bob, name, args), args)).toBe(false);
  }, 60_000);
});

it('refuses when files were sent for numbers only and the project has changed', async () => {
  project();
  await read(owner);
  expect(JSON.stringify((await search(owner, 'open the shop door')).results)).toContain('openShop');
  await send(owner, { outputFormat: 'stats' });
  fs.writeFileSync(path.join(repo, 'shop.ts'), 'export function closed() {}\n');
  // Replies show a file's lines as they are now, so only no results proves it.
  expect((await search(owner, 'open the shop door')).results).toBeUndefined();
}, 60_000);

it('searches the sent files, not the project that is also saved here', async () => {
  project();
  await read(owner);
  await send(ann);
  expect(JSON.stringify((await search(ann)).results)).toContain(SECRET);
}, 60_000);

it("does not lose the sender's files to somebody else's question", async () => {
  await send(ann);
  const args = { query: 'find', queryType: 'find', symbolName: 'stirPot' };
  expect(await tool(bob, 'holo_query_codebase', args)).toHaveProperty('error');
  expect(JSON.stringify((await search(ann)).results)).toContain(SECRET);
}, 60_000);

it('does not take a snapshot receipt as leave to answer everyone', async () => {
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  const now = new Date().toISOString();
  const root = path.join(base, 'elsewhere');
  const size = sourceFiles[0].content.length;
  const localCodebaseSnapshotReceipt = {
    schema: 'LocalCodebaseSnapshotReceipt.v1',
    version: '0.1.0',
    emittedAt: now,
    agent: 'test',
    surface: 'test',
    roots: [root],
    rootHashes: [{ root, hash: sha(`${root}|${now}`) }],
    sourceFiles: [{ ...sourceFiles[0], size, hash: sha(sourceFiles[0].content), mtime: now }],
    stats: { totalFiles: 1, totalBytes: size, skippedCount: 0 },
    skipped: [],
    redactionPolicy: 'test',
    replayCommand: 'holo_absorb_repo',
    privacyClass: 'test',
    freshness: { generatedAt: now },
  };
  const args = { query: 'find', queryType: 'find', symbolName: 'stirPot' };
  const sent = { localCodebaseSnapshotReceipt, outputFormat: 'graph' };
  expect(await tool(ann, 'holo_absorb_repo', sent)).toMatchObject({
    error: 'upload_root_not_allowed',
  });
  expect((await tool(owner, 'holo_absorb_repo', sent)).error).toBeUndefined();
  expect((await tool(owner, 'holo_query_codebase', args)).count).toBe(1);
  expect(reveals(await tool(bob, 'holo_query_codebase', args), args)).toBe(false);
}, 60_000);

it('answers the project from the project after someone sent files in', async () => {
  project();
  await read(owner);
  await send(ann);
  const found = await tool(bob, 'holo_query_codebase', {
    query: 'find',
    queryType: 'find',
    symbolName: 'openShopDoor',
  });
  expect(found.count).toBe(1);
  expect(JSON.stringify((await search(bob, 'open the shop door')).results)).toContain('openShop');
}, 60_000);

it('does not file sent-in files under a project that has not changed', async () => {
  project();
  await read(owner);
  await send(ann);
  // Same files, new commit: the project's saved index is written again.
  git('commit', '-q', '--allow-empty', '-m', 'y');
  await read(owner);
  expect(JSON.stringify((await search(owner, 'open the shop door')).results)).toContain('openShop');
  resetCodebaseToolStateForTests(false);
  const args = { query: 'find', queryType: 'find', symbolName: 'openShopDoor' };
  expect((await tool(bob, 'holo_query_codebase', args)).count).toBe(1);
  const leak = { query: 'find', queryType: 'find', symbolName: SECRET };
  expect((await tool(bob, 'holo_query_codebase', leak)).count).toBe(0);
}, 60_000);

it('lets only a caller who may name folders tie files to one', async () => {
  for (const named of [{ rootDir: repo }, { rootDirs: [repo] }]) {
    expect(await send(ann, named)).toMatchObject({ error: 'upload_root_not_allowed' });
  }
  expect((await send(owner, { rootDir: repo })).error).toBeUndefined();
}, 60_000);

/** Runs `meanwhile` to its end at one wait of the next question; says whether it came to that. */
const during = (wait: string, meanwhile: () => Promise<unknown>) => {
  let seen = false;
  const once = async (): Promise<void> => {
    if (seen) return;
    seen = true;
    await meanwhile();
  };
  if (wait === 'the commit is looked up') {
    const real = GitChangeDetector.prototype.getHeadCommit;
    vi.spyOn(GitChangeDetector.prototype, 'getHeadCommit').mockImplementation(function (
      this: GitChangeDetector
    ) {
      return seen
        ? real.call(this)
        : (once().then(() => real.call(this)) as unknown as string | null);
    });
  } else if (wait === 'the saved index is loaded') {
    const real = EmbeddingIndex.deserializeBinary;
    vi.spyOn(EmbeddingIndex, 'deserializeBinary').mockImplementation((...args) => {
      const index = real.apply(EmbeddingIndex, args);
      return once().then(() => index) as unknown as EmbeddingIndex;
    });
  } else {
    const real = fs.promises.realpath;
    vi.spyOn(fs.promises, 'realpath').mockImplementation((async (file: string) => {
      await once();
      return real(file);
    }) as unknown as typeof fs.promises.realpath);
  }
  return () => seen;
};

// Ann's files land while Bob's question waits. The project is in memory or still on disk.
it.each([
  ['on disk', 'the commit is looked up', everyQuestion.slice(0, 7)],
  // Kept elsewhere, git is asked for the commit even when the project is in memory.
  ['in memory', 'the commit is looked up', everyQuestion.slice(0, 7)],
  ['on disk', 'a file is opened', everyQuestion.slice(0, 1)],
  ['in memory', 'a file is opened', everyQuestion.slice(0, 1)],
])(
  'does not show files that arrive meanwhile: project %s, %s',
  async (from, wait, questions) => {
    project(wait === 'the commit is looked up' ? path.join(base, 'git') : undefined);
    await read(owner);
    for (const [, name, args] of questions) {
      vi.restoreAllMocks();
      if (from === 'on disk') resetCodebaseToolStateForTests();
      else await read(owner);
      const landed = during(wait, () => send(ann));
      const query = 'where is the shop door opened in the morning?';
      const asked = name === 'holo_semantic_search' ? { ...args, query } : args;
      const reply = await tool(bob, name, asked);
      expect(landed(), `${name} waits here`).toBe(true);
      expect(reveals(reply, asked), name).toBe(false);
      if (asked !== args) expect(JSON.stringify(reply.results), name).toContain('openShopDoor');
    }
  },
  120_000
);

it('shows no line of a project file for a sent-in file of the same name', async () => {
  fs.writeFileSync(path.join(repo, 'gravy.ts'), 'export const familyGravyPrivateNote = 1;\n');
  await send(ann);
  const query = 'where is the family gravy recipe mixed?';
  const reply = await search(ann, query);
  expect(JSON.stringify(reply)).not.toContain('familyGravyPrivateNote');
  expect(JSON.stringify(reply.results)).toContain('gravy.ts');
}, 60_000);

it('keeps the files that arrive while a saved index is loaded for somebody else', async () => {
  project();
  await read(owner);
  resetCodebaseToolStateForTests();
  const landed = during('the saved index is loaded', () => send(ann));
  expect(reveals(await search(bob), { query: 'family gravy recipe' })).toBe(false);
  expect(landed()).toBe(true);
  expect(JSON.stringify((await search(ann)).results)).toContain(SECRET);
}, 60_000);

it('searches the project for another caller right after files were sent in', async () => {
  project();
  await read(owner);
  await send(ann);
  expect(JSON.stringify((await search(bob, 'open the shop door')).results)).toContain('openShop');
}, 60_000);

it('searches the project again once its own sender asked about the project', async () => {
  project();
  await read(owner);
  await send(owner);
  expect((await tool(owner, 'holo_query_codebase', { query: 'stats' })).error).toBeUndefined();
  expect(JSON.stringify((await search(owner, 'open the shop door')).results)).toContain('openShop');
}, 60_000);

it('lists functions of the project asked about, not of files that arrive meanwhile', async () => {
  project();
  await read(owner);
  // The same file name, so that a list made from the wrong files would show up.
  const theirs = [{ path: 'shop.ts', content: `export function ${SECRET}() {\n  return 1;\n}\n` }];
  const landed = during('a file is opened', () => send(ann, { sourceFiles: theirs }));
  // Part of a name: search looks in the files for it before it reads the functions.
  const reply = await search(bob, 'where is ShopDoor opened in the morning?');
  expect(landed()).toBe(true);
  expect(JSON.stringify(reply.functions)).toContain('openShopDoor');
  expect(JSON.stringify(reply)).not.toContain(SECRET);
}, 60_000);

it('answers from the project asked about when another one is read meanwhile', async () => {
  project();
  await read(owner);
  const other = path.join(base, 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'pan.ts'), 'export function fryEggs() {}\n');
  const landed = during('a file is opened', () =>
    tool(owner, 'holo_absorb_repo', { rootDir: other, outputFormat: 'graph' })
  );
  const reply = await search(bob, 'where is ShopDoor opened in the morning?');
  expect(landed()).toBe(true);
  expect(JSON.stringify(reply.results)).toContain('openShopDoor');
}, 60_000);
