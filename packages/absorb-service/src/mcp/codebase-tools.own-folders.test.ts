/**
 * End to end: a project's own files are read whatever their folder is called, and a
 * folder without git can be searched, but never answers from files that have changed.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

const saved = { ...process.env };
let base: string;
let repo: string;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'holo-own-folders-')));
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
  });
  write('refunds.md', 'Refunds are paid within nine working days.');
  write('pay.ts', 'export function pay() {}');
});
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(base, { recursive: true, force: true });
});

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), `${text}\n`);
};
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@example.test', '-c', 'user.name=T', ...args], {
    cwd: repo,
  });
const commit = () => {
  if (!fs.existsSync(path.join(repo, '.git'))) git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'x');
};
const absorb = async (more = {}) =>
  (await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: false,
    outputFormat: 'graph',
    ...more,
  })) as Record<string, any>;
const ask = async (query: string) =>
  (await handleGraphRagTool('holo_semantic_search', {
    query,
    useCachedAbsorbIndex: true,
  })) as Record<string, any>;
// Replies show a file's lines as they are now, so only an empty reply proves that
// the old index was not used.
const refuses = async (query: string) => {
  const reply = await ask(query);
  return reply.results === undefined && typeof reply.error === 'string';
};
const found = async (query: string) => JSON.stringify((await ask(query)).results ?? []);

it('reads a folder called build when git tracks it, and leaves real output out', async () => {
  write('doc/build/pooling.md', 'The pool keeps seven idle connections open.');
  write('dist/bundle.md', 'The bundle holds twelve purple elephants.');
  commit();
  write('packages/app/build/made.md', 'The output holds twelve purple elephants.');

  expect((await absorb()).graphAuthoritative).toBe(true);
  expect(await found('how many idle connections stay open')).toContain('seven idle');
  expect(await found('how many purple elephants')).not.toContain('twelve');

  // An edit there is noticed, and picked up by the next absorb.
  write('doc/build/pooling.md', 'The pool keeps eleven idle connections open.');
  expect(await refuses('how many idle connections stay open')).toBe(true);
  await absorb();
  expect(await found('how many idle connections stay open')).toContain('eleven idle');
  commit();
  write('doc/build/limits.md', 'The overflow limit is forty borrowed sockets.');
  commit();
  await absorb();
  expect(await found('what is the overflow limit for sockets')).toContain('forty');
}, 60_000);

it('still leaves such a folder out when the caller asks for that', async () => {
  write('build/pooling.md', 'The pool keeps seven idle connections open.');
  commit();
  const reply = await absorb({ exclude: ['build'] });
  expect(reply).toMatchObject({ graphAuthoritative: true, stats: { totalFiles: 2 } });
}, 60_000);

it('answers from a folder without git, until a file in it changes', async () => {
  const reply = await absorb();
  expect(reply).toMatchObject({
    semanticIndexReady: true,
    graphCoverage: { source: 'folder-walk', complete: true },
  });
  expect(await found('how long do refunds take')).toContain('nine working days');

  write('refunds.md', 'Refunds are paid within four working days.');
  expect(await refuses('how long do refunds take')).toBe(true);
  await absorb();
  expect(await found('how long do refunds take')).toContain('four working days');

  write('extra.md', 'Refunds over a hundred need a manager.');
  expect(await refuses('how long do refunds take')).toBe(true);
  await absorb();
  fs.rmSync(path.join(repo, 'extra.md'));
  expect(await refuses('how long do refunds take')).toBe(true);
}, 60_000);

it('answers from a folder without git after a restart, from the saved graph', async () => {
  await absorb();
  resetCodebaseToolStateForTests();
  expect(await found('how long do refunds take')).toContain('nine working days');
  resetCodebaseToolStateForTests();
  expect((await handleCodebaseTool('holo_graph_status', {})) as object).toMatchObject({
    graphAuthoritative: true,
  });
  expect(await found('how long do refunds take')).toContain('nine working days');
  resetCodebaseToolStateForTests();
  write('refunds.md', 'Refunds are paid within four working days.');
  expect((await handleCodebaseTool('holo_graph_status', {})) as object).toMatchObject({
    graphAuthoritative: false,
  });
  expect(await refuses('how long do refunds take')).toBe(true);
}, 60_000);

it('names the folders it did not read when there is no git to ask', async () => {
  write('doc/build/pooling.md', 'The pool keeps seven idle connections open.');
  write('node_modules/x/build/a.md', 'Someone else wrote this.');
  const reply = await absorb();
  expect(reply.graphCoverage.skippedFolders).toEqual(['doc/build']);
  expect(reply.authorityCaveats.join()).toContain('doc/build');

  const all = await absorb({ includeBuildArtifacts: true, force: true });
  expect(all.authorityCaveats).toEqual([]);
  expect(await found('how many idle connections stay open')).toContain('seven idle');
}, 60_000);

it('says so when git is there but does not work', async () => {
  fs.mkdirSync(path.join(repo, '.git'));
  const reply = await absorb();
  expect(reply.semanticIndexReady).toBe(false);
  expect(JSON.stringify(reply)).toContain('could not be listed');
}, 60_000);

it('does not count folders that are never scanned as missing', async () => {
  process.env.ABSORB_PROTECTED_ROOTS = path.join(repo, 'private');
  write('private/keys.md', 'The server keeps its own notes here.');
  expect((await absorb()).graphCoverage).toMatchObject({ complete: true, graphFileCount: 2 });
}, 60_000);

it('does not take uploaded files, or a folder that is gone, for a project', async () => {
  const sourceFiles = [{ path: 'refunds.md', content: 'Refunds are paid within nine days.' }];
  await handleCodebaseTool('holo_absorb_repo', { sourceFiles, outputFormat: 'stats' });
  const reply = (await handleCodebaseTool('holo_query_codebase', { query: 'stats' })) as object;
  expect(reply).toHaveProperty('error');

  resetCodebaseToolStateForTests();
  await absorb();
  fs.rmSync(repo, { recursive: true });
  expect(await refuses('how long do refunds take')).toBe(true);
}, 60_000);

it.each(['untracked', 'staged'])(
  'sees each edit, new file and deletion before the first commit (%s)',
  async (kind) => {
    git('init', '-q');
    if (kind === 'staged') git('add', '-A');
    await absorb();
    expect(await found('how long do refunds take')).toContain('nine working days');

    // One change at a time: a new or deleted file forces a full scan and would hide a missed edit.
    write('refunds.md', 'Refunds are paid within four working days.');
    expect(await refuses('how long do refunds take')).toBe(true);
    await absorb();
    expect(await found('how long do refunds take')).toContain('four working days');
    write('pooling.md', 'The pool keeps seven idle connections open.');
    await absorb();
    expect(await found('how many idle connections stay open')).toContain('seven idle');
    fs.rmSync(path.join(repo, 'pooling.md'));
    expect(await absorb()).toMatchObject({ graphAuthoritative: true, stats: { totalFiles: 2 } });

    // The first commit, and an edit after it, are picked up as usual.
    commit();
    write('refunds.md', 'Refunds are paid within two working days.');
    await absorb();
    expect(await found('how long do refunds take')).toContain('two working days');
  },
  60_000
);
