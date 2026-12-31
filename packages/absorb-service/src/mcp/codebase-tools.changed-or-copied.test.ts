/**
 * End to end, as an agent sees it: copies of a file take one place in the results,
 * and a project that changed since it was read is refused with the files that changed.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { describeGraphUnavailable } from './graph-rag-prerequisite';
import { runAsCaller } from './upload-owner';
import { handleGraphRagTool } from './graph-rag-tools';

type Reply = {
  error?: string;
  hint?: string;
  verdict?: string;
  localProblem?: string;
  graphUnavailableReceipt?: { reason: string };
  results: Array<{ file: string; alsoIn?: string[]; alsoInOmitted?: number }>;
};

const saved = { ...process.env };
let base = '';
let repo = '';
const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
const commit = (): void => {
  git('add', '.');
  git('-c', 'user.email=t@example.test', '-c', 'user.name=T', 'commit', '-q', '-m', 'x');
};
const absorb = () =>
  handleCodebaseTool('holo_absorb_repo', { rootDir: repo, outputFormat: 'graph' });
const search = async (query: string, more = {}): Promise<Reply> =>
  (await handleGraphRagTool('holo_semantic_search', { query, ...more })) as Reply;
const files = ({ results }: Reply) => results.map(({ file, alsoIn }) => [file, alsoIn ?? []]);

const RETRY = `/** Waits before the next delivery attempt. */
export function waitBeforeRetry(attempt: number) {
  // the delay doubles on every failed delivery, up to one minute
  return Math.min(60000, 100 * 2 ** attempt);
}
`;
const QUESTION = 'how long is the delay after a failed delivery';

beforeEach(() => {
  resetCodebaseToolStateForTests();
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-changed-')));
  repo = path.join(base, 'repo');
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: path.join(base, 'cache'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  write('src/retry.ts', RETRY);
  write('src/invoice.ts', '/** Prints the winter invoice. */\nexport function printInvoice() {}\n');
  for (let i = 0; i < 8; i++)
    write(`src/shelf${i}.ts`, `/** Shelf ${i}. */\nexport function shelf${i}() {}\n`);
  git('init', '-q');
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(base, { recursive: true, force: true });
});

it('shows copied code once and names the copies, but not code that only looks alike', async () => {
  write('old/one/retry.ts', RETRY);
  write('old/two/retry.ts', RETRY);
  // The same words, and so the same to the word search, but another program.
  write('near/retry.ts', RETRY.replace('100 * 2 ** attempt', '2 * 100 ** attempt'));
  commit();
  await absorb();
  const copies = ['old/one/retry.ts', 'old/two/retry.ts'];
  for (const query of [QUESTION, 'waitBeforeRetry']) {
    for (const more of [{}, { includeWeak: true }, { language: 'typescript' }]) {
      const found = files(await search(query, more)).filter(([file]) => /retry/.test(`${file}`));
      expect(found).toHaveLength(2);
      expect(found).toContainEqual(['src/retry.ts', copies]);
      expect(found).toContainEqual(['near/retry.ts', []]);
    }
  }
});

it('leaves room for other files when a project holds many copies', async () => {
  for (let i = 0; i < 45; i++) write(`old/v${i}/retry.ts`, RETRY);
  write(
    'src/mail.ts',
    '/** Sends a letter. */\nexport function send() {\n  // delivery starts after a delay\n}\n'
  );
  commit();
  await absorb();
  const { results } = await search(QUESTION);
  expect(results.map(({ file }) => file)).toContain('src/mail.ts');
  const [first] = results.filter(({ file }) => file.endsWith('retry.ts'));
  expect(first).toMatchObject({ file: 'src/retry.ts', alsoInOmitted: 40 });
});

const CHANGES: Array<[string, () => void, string]> = [
  ['edited', () => write('src/retry.ts', RETRY.replace('100', '200')), '1 edited (src/retry.ts)'],
  ['deleted', () => fs.rmSync(path.join(repo, 'src/retry.ts')), '1 gone (src/retry.ts)'],
  ['added', () => write('src/cake.ts', 'export const cake = 1;\n'), '1 not read yet (src/cake.ts)'],
  [
    'renamed',
    () => git('mv', 'src/retry.ts', 'src/wait.ts'),
    '1 gone (src/retry.ts); 1 not read yet (src/wait.ts)',
  ],
  [
    'edited and committed',
    () => {
      write('src/retry.ts', `// new\n${RETRY}`);
      commit();
    },
    '1 edited (src/retry.ts)',
  ],
];

it.each(CHANGES)(
  'names a file that was %s, in every tool, until read again',
  async (_, change, said) => {
    commit();
    await absorb();
    expect((await search('print the winter invoice')).results[0].file).toBe('src/invoice.ts');
    change();
    const tool = (name: string, args: Record<string, unknown>) =>
      handleCodebaseTool(name, args) as Promise<Reply>;
    // The question is about a file that did not change: it is refused all the same. Asked
    // first in a session or later, from memory or from disk, the reason must not differ.
    for (let round = 0; round < 2; round++) {
      const replies = [
        await search('print the winter invoice'),
        (await handleGraphRagTool('holo_ask_codebase', { question: 'who prints it' })) as Reply,
        await tool('holo_query_codebase', { queryType: 'find', symbolName: 'printInvoice' }),
        await tool('holo_impact_analysis', { changedFiles: ['src/invoice.ts'] }),
        await tool('holo_detect_drift', { rootDir: repo }),
      ];
      for (const reply of replies) {
        expect(reply.error).toContain('no longer matches the project');
        expect(reply.error).toContain(said);
        expect(reply.results).toBeUndefined();
        expect(reply.graphUnavailableReceipt?.reason).toMatch(/^cache_(stale|incomplete)$/);
      }
      resetCodebaseToolStateForTests();
    }
    await absorb();
    expect((await search('print the winter invoice')).results[0].file).toBe('src/invoice.ts');
  }
);

it.each([{}, { rootDir: true }])('never names files that a caller sent in (%o)', async (where) => {
  commit();
  await handleCodebaseTool('holo_absorb_repo', {
    sourceFiles: [{ path: 'private/plan.ts', content: 'export function secretPlan() {}\n' }],
    outputFormat: 'graph',
    ...('rootDir' in where && { rootDir: repo }),
  });
  // The first round has the files in memory, the second has not. Their sender may see them.
  const somebodyElse = { principal: 'somebody else', mayNameFolders: false };
  for (let round = 0; round < 2; round++) {
    const replies = await runAsCaller(somebodyElse, async () => [
      (await handleCodebaseTool('holo_query_codebase', {
        queryType: 'find',
        symbolName: 'secretPlan',
      })) as Reply,
      await search('what is the secret plan'),
    ]);
    for (const reply of replies) {
      expect(reply.error).toContain('holo_absorb_repo');
      expect(reply.error).not.toMatch(/plan\.ts|gone|no longer matches/);
    }
    resetCodebaseToolStateForTests();
  }
});

it('says why a name was not looked up, instead of that it is not there', async () => {
  // Other repositories are asked too; none is reached from here.
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  commit();
  await absorb();
  const find = async (symbolName: string): Promise<Reply> =>
    (await handleCodebaseTool('holo_resolve_symbol', { symbolName })) as Reply;
  expect(await find('noSuchName')).not.toHaveProperty('localProblem');
  write('src/retry.ts', RETRY.replace('100', '200'));
  const reply = await find('printInvoice');
  expect(reply.localProblem).toContain('1 edited (src/retry.ts)');
  expect(reply.hint).toContain('was not searched');
});

it('says each reason in its own words, and names only some of many files', () => {
  const say = describeGraphUnavailable;
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  const changes = [
    { what: 'edited', count: 30, files: names },
    { what: 'gone', count: 0, files: [] },
  ];
  expect(say({ reason: 'cache_stale' }, changes)).toContain(
    ': 30 edited (a, b, c, d, e and 25 more). '
  );
  const reasons = [
    say({ reason: 'cache_stale', staleByMs: 1 }),
    say({ reason: 'cache_stale' }),
    say({ reason: 'cache_incomplete' }),
    say({ reason: 'cache_root_mismatch', requestedPath: '/x' }),
    say(),
  ];
  expect(new Set(reasons).size).toBe(5);
  for (const reason of reasons) expect(reason).toContain('holo_absorb_repo');
  expect(reasons[4]).toContain('No codebase graph loaded');
});

it('says which name of the question the project never uses, and shows the rest on request', async () => {
  commit();
  await absorb();
  const question = 'what delay does wait_before_delivery use after a failed attempt';
  const reply = await search(question);
  expect(reply.results).toEqual([]);
  expect(reply.hint).toContain('No indexed file uses the name wait_before_delivery');
  expect((await search(question, { includeWeak: true })).results[0].file).toBe('src/retry.ts');
  const known = await search('what delay does wait_before_retry use after a failed attempt');
  expect(known.results[0].file).toBe('src/retry.ts');
});

it('tells "not here" from "not found" when nothing is shown', async () => {
  write('src/queue.ts', "import { Client } from 'aiozebra';\nexport const client = Client;\n");
  commit();
  await absorb();
  const no = await search('How does it send items to Kafka?');
  expect(no).toMatchObject({ results: [], verdict: 'not here' });
  expect(no.hint).toContain('uses the name Kafka (files over 1 MB');
  // Everyday words are no names: the project may say it another way.
  const miss = await search('how does it send items to kafka');
  expect(miss).toMatchObject({ results: [], verdict: 'not found' });
  expect(miss.hint).toContain('not a no');
  expect(miss.hint).toContain('items or kafka (files over 1 MB');
  // A capital that only starts the sentence, or a tool any project may use, is no name.
  for (const question of ['Bicycles go where in summer?', 'does this work on Github or not'])
    expect((await search(question)).verdict, question).toBe('not found');
  // Part of another word is not "nowhere".
  const part = await search('How are Zebra stripes painted at night?');
  expect(part.verdict).toBe('not found');
  expect(part.hint).not.toContain('Zebra');
});

it('never says "not here" of a name that stands inside a longer one', async () => {
  write('src/bridge.ts', 'export function useKafkaBridge() { return 1; }\n');
  write('src/handler.ts', 'export class PulsarStreamHandler {}\n');
  write('src/glued.ts', 'export const aiorabbit_bridge = 1;\nexport const mynatsqueue = 2;\n');
  commit();
  await absorb();
  const asked = {
    KafkaBridge: 'use',
    PulsarStream: 'Handler',
    kafka_bridge: 'use',
    rabbit_bridge: 'aio',
    NatsQueue: 'my',
  };
  for (const name of Object.keys(asked)) {
    const reply = await search(`How does ${name} retry at night?`);
    expect(reply.verdict, name).not.toBe('not here');
    expect(reply.hint ?? '', name).not.toContain('No indexed file uses the name');
  }
  // All its words are here, but never side by side: that is another name.
  const no = await search('How does KafkaHandler retry at night?');
  expect(no).toMatchObject({ results: [], verdict: 'not here' });
});

it('adds the missing name to results that may be about something else', async () => {
  commit();
  await absorb();
  const plain = await search(QUESTION);
  expect(plain.results.length).toBeGreaterThan(0);
  expect(plain).not.toHaveProperty('verdict');
  expect(plain.hint ?? '').not.toContain('name');
  const named = await search(`${QUESTION.replace(/\?$/, '')} in Kafka?`);
  expect(named.results[0].file).toBe('src/retry.ts');
  expect(named.hint).toContain('uses the name Kafka');
});

it('notices a new commit however git keeps its branches', async () => {
  commit();
  await absorb();
  const answers = async () => (await search(QUESTION)).error === undefined;
  expect(await answers()).toBe(true);
  git('pack-refs', '--all');
  expect(await answers()).toBe(true);

  // Committed, so the working tree is clean and only the commit tells.
  write('src/late.ts', 'export function late() {}\n');
  commit();
  expect(await answers()).toBe(false);
  await absorb();
  expect(await answers()).toBe(true);
  git('checkout', '-q', 'HEAD~1');
  expect(await answers()).toBe(false);
});
