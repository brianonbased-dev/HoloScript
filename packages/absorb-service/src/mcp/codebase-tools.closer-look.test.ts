/** End to end: a second look inside the files a reply named finds lines the first one left out. */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { closerLook } from '../engine/house-search';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

interface Reply {
  verdict?: string;
  hint?: string;
  results: Array<{ file: string; line: number; text: string; moreLines?: Record<string, string> }>;
}
const saved = { ...process.env };
let base = '';
let repo = '';
const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const ask = async (query: string, more = {}): Promise<Reply> =>
  (await handleGraphRagTool('holo_semantic_search', { query, ...more })) as Reply;
/** Every line a reply shows, as `file:line`. */
const shown = ({ results }: Reply): string[] =>
  results.flatMap(({ file, line, text, moreLines = {} }) =>
    [[line, text] as const, ...Object.entries(moreLines)].flatMap(([at, block]) =>
      block.split('\n').map((_, i) => `${file}:${Number(at) + i}`)
    )
  );

const QUESTION = 'how long does the courier wait between delivery attempts';
/** Many lines that speak of the question, and one that settles it without its words. */
const courier = (name: string): string =>
  `/** The ${name} courier: delivery attempts and how long to wait between them. */\n` +
  Array.from(
    { length: 14 },
    (_, i) =>
      `// ${name} note ${i}: the courier may wait between delivery attempts, see the long rule ${i}\n` +
      `export const ${name}Rule${i} = ${i * 7 + 100};\n`
  ).join('');

beforeEach(async () => {
  resetCodebaseToolStateForTests();
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-closer-')));
  repo = path.join(base, 'repo');
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: path.join(base, 'cache'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  for (const name of ['red', 'blue', 'green', 'grey', 'pink', 'gold'])
    write(`src/${name}.ts`, courier(name));
  for (let i = 0; i < 8; i++) write(`src/shelf${i}.ts`, `export function shelf${i}() {}\n`);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  await handleCodebaseTool('holo_absorb_repo', { rootDir: repo, outputFormat: 'graph' });
});
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(base, { recursive: true, force: true });
});

it('shows other lines of the same files, each line as it stands', async () => {
  const first = await ask(QUESTION);
  const closer = await ask(QUESTION, { closer: true });
  const files = first.results.map(({ file }) => file);
  expect(files.length).toBeGreaterThan(1);
  expect(closer.results.map(({ file }) => file)).toEqual(files.slice(0, 4));
  expect(shown(closer).filter((line) => shown(first).includes(line))).toEqual([]);
  expect(shown(closer).length).toBeGreaterThan(shown(first).length);
  expect(closer).not.toHaveProperty('verdict');
  for (const { file, line, text } of closer.results) {
    const at = fs.readFileSync(path.join(repo, file), 'utf-8').split('\n')[line - 1];
    expect(at).toContain(text.split('\n')[0]);
  }
});

it('gives every file its own room, and no more', async () => {
  const { results } = await ask(QUESTION, { closer: true });
  for (const one of results) {
    const size = JSON.stringify(one).length;
    expect(size).toBeGreaterThan(300);
    expect(size).toBeLessThan(900);
  }
});

it('stops after the best four files, at about 600 characters each', async () => {
  const files = ['red', 'blue', 'green', 'grey', 'pink', 'gold'].map((name) => `src/${name}.ts`);
  const places = await closerLook(repo, files, QUESTION);
  expect([...new Set(places.map(({ file }) => file))]).toEqual(files.slice(0, 4));
  for (const file of files.slice(0, 4)) {
    const text = places.filter((place) => place.file === file).map((place) => place.text);
    expect(text.join('\n').length).toBeGreaterThan(400);
    expect(text.join('\n').length).toBeLessThan(650);
  }
});

it('looks into what was held back, and still says it is no answer', async () => {
  const query = 'how do Kafka brokers settle pension taxes for a courier';
  const first = await ask(query);
  expect(first).toMatchObject({ results: [], verdict: 'not here' });
  const closer = await ask(query, { closer: true });
  expect(closer.verdict).toBe('not here');
  expect(closer.hint).toContain('Kafka');
  // Nothing was shown before, so nothing is left out: the best line is here.
  const weak = await ask(query, { includeWeak: true });
  expect(weak.results.length).toBeGreaterThan(0);
  expect(shown(closer)).toContain(shown(weak)[0]);
});
