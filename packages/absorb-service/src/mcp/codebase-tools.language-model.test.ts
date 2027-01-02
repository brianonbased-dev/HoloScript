/**
 * The optional language model: off unless a folder is named, never fetched, only
 * shown masked text, and the search carries on by words when it cannot be used.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

/** A stand-in model that knows one thing: signing in and session lifetime are one subject. */
const model = vi.hoisted(() => ({
  read: [] as string[],
  options: [] as Array<Record<string, unknown>>,
  env: { localModelPath: '' },
}));
vi.mock('@huggingface/transformers', () => ({
  env: model.env,
  pipeline: async (_task: string, _name: string, options: Record<string, unknown>) => {
    model.options.push(options);
    return async (texts: string[]) => {
      model.read.push(...texts);
      const data = texts.flatMap((text) => {
        if (/signed in|lifetime|session days|must sign out/i.test(text)) return [1, 0];
        // Somewhat close: this much of what is asked.
        if (/doorman/i.test(text)) return [0.86, 0.51];
        return /porter/i.test(text) ? [0.75, 0.66] : [0, 1];
      });
      return { dims: [texts.length, 2], data: Float32Array.from(data) };
    };
  },
}));

interface Reply {
  languageModel?: string;
  hint?: string;
  results: Array<{
    file: string;
    line: number;
    text?: string;
    moreLines?: Record<string, string>;
  }>;
}
const secret = 'sk' + '-ant-' + 'qz7k'.repeat(10);
const question = 'how long do people stay signed in';
const saved = { ...process.env };
const made: string[] = [];
const tmp = (name: string): string => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};
const ask = async (query: string, more = {}): Promise<Reply> => {
  const reply = await handleGraphRagTool('holo_semantic_search', {
    query,
    useCachedAbsorbIndex: true,
    ...more,
  });
  expect(JSON.stringify(reply)).not.toContain(secret);
  return reply as Reply;
};

beforeEach(async () => {
  model.read.length = 0;
  model.options.length = 0;
  const repo = tmp('holoabsorb-model-repo-');
  const write = (file: string, text: string) => fs.writeFileSync(path.join(repo, file), text);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  git('init', '-q');
  git('config', 'user.email', 'test@example.test');
  git('config', 'user.name', 'Test');
  const filler = Array.from({ length: 30 }, (_, i) => `// people stay ${i}`).join('\n');
  write('walks.ts', `// how long people stay on a walk\nexport function walk() {}\n${filler}\n`);
  write(
    'cookies.ts',
    `const key = '${secret}';\n// people\nexport const LIFETIME = 31 * 24 * 3600;\nexport const cookie = LIFETIME;\n`
  );
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  resetCodebaseToolStateForTests();
  delete process.env.ABSORB_LANGUAGE_MODEL;
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-model-cache-'),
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
});
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
  Object.assign(process.env, saved);
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const modelFolder = (): string => {
  const folder = tmp('holoabsorb-model-files-');
  fs.mkdirSync(path.join(folder, 'onnx'));
  fs.writeFileSync(path.join(folder, 'onnx', 'model_quantized.onnx'), '');
  return folder;
};

it('stays off until a folder is named', async () => {
  const reply = await ask(question);
  expect(reply.results[0].file).toBe('walks.ts');
  expect(reply.languageModel).toBeUndefined();
  expect(model.options).toEqual([]);
});

it('finds the answer by meaning, from local files only and with keys masked', async () => {
  const folder = modelFolder();
  process.env.ABSORB_LANGUAGE_MODEL = folder;
  const { results } = await ask(question);
  expect(results[0]).toMatchObject({
    file: 'cookies.ts',
    text: expect.stringContaining('LIFETIME = 31 * 24 * 3600'),
  });
  expect(model.options).toEqual([{ local_files_only: true, dtype: 'q8' }]);
  expect(model.env.localModelPath).toBe(path.dirname(folder));
  expect(model.read.join('\n')).toContain('REDACTED');
  expect(model.read.join('\n')).not.toContain(secret);
});

it('leaves names and symbol filters to the plain search, and unrelated questions empty', async () => {
  process.env.ABSORB_LANGUAGE_MODEL = modelFolder();
  expect((await ask('LIFETIME')).results[0].file).toBe('cookies.ts');
  await ask('how long people stay', { type: 'function' });
  expect(model.read).toEqual([]);
  expect((await ask('signed in to a violin orchestra')).results.map(({ file }) => file)).toEqual([
    'cookies.ts',
  ]);
});

it('says so and searches by words when the model cannot be used, then tries again', async () => {
  const plain = await ask(question);
  const folder = tmp('holoabsorb-model-empty-');
  process.env.ABSORB_LANGUAGE_MODEL = folder;
  const reply = await ask(question);
  expect(reply.languageModel).toContain('no onnx/model.onnx');
  expect(reply.results).toEqual(plain.results);
  fs.mkdirSync(path.join(folder, 'onnx'));
  fs.writeFileSync(path.join(folder, 'onnx', 'model.onnx'), '');
  expect((await ask(question)).results[0].file).toBe('cookies.ts');
  expect(model.options).toEqual([{ local_files_only: true, dtype: 'fp32' }]);
});

it('finds a setting that drowns among others, by its name in plain words', async () => {
  const repo = process.env.HOLOSCRIPT_WORKSPACE_ROOT as string;
  const write = (file: string, lines: string[]) =>
    fs.writeFileSync(path.join(repo, file), `${lines.join('\n')}\n`);
  const others = (name: string) =>
    Array.from({ length: 20 }, (_, i) => `export const ${name}_${i} = ${i};`);
  const answer = ['// counted from midnight', 'export const SESSION_DAYS = 31;'];
  write('limits.ts', [...others('OPTION'), ...answer, ...others('EXTRA')]);
  write('limits.test.ts', [...others('CASE'), 'const SESSION_DAYS = 99;']);
  write('notes.py', ['"""', 'SESSION_DAYS = 98', '"""', 'VALUE = 1']);
  write(
    'many.ts',
    Array.from({ length: 9 }, (_, i) => `const sessionDays_${i} = ${i};`)
  );
  execFileSync('git', ['add', '.'], { cwd: repo });
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
  process.env.ABSORB_LANGUAGE_MODEL = modelFolder();
  const shown = async (): Promise<string[]> =>
    (await ask(question)).results.flatMap(({ file, line, text, moreLines }) =>
      [[line, text], ...Object.entries(moreLines ?? {})].map(
        ([at, part]) => `${file}:${at}:${part}`
      )
    );
  const first = await shown();
  expect(first).toContain(`limits.ts:21:${answer.join('\n')}`);
  expect(first.filter((part) => /session_?days/i.test(part))).toHaveLength(8);
  expect(first.join('\n')).not.toMatch(/SESSION_DAYS = 9/);
  const setting = 'limits option 3: export const option 3 = 3;';
  expect(model.read).toContain(setting);
  expect(model.read).not.toContain('notes : session days = 98');
  model.read.length = 0;
  // The same question again reads the passages, but no setting twice.
  expect(await shown()).toEqual(first);
  expect(model.read).toContain(question);
  expect(model.read).not.toContain(setting);
});

it('finds what happens when something is wrong, with the condition above the error', async () => {
  const repo = process.env.HOLOSCRIPT_WORKSPACE_ROOT as string;
  const filler = Array.from({ length: 20 }, (_, i) => `  step(${i} + count);`);
  const answer = ['if (days > 7)', 'throw new Error(', "'You mustSignOut first'", ');'];
  const body = [...filler, ...answer, ...filler];
  fs.writeFileSync(
    path.join(repo, 'door.ts'),
    `export function enter(days) {\n${body.join('\n')}\n}\n`
  );
  execFileSync('git', ['add', '.'], { cwd: repo });
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
  process.env.ABSORB_LANGUAGE_MODEL = modelFolder();
  const door = (await ask(question)).results.find(({ file }) => file === 'door.ts');
  expect(door?.line).toBe(21);
  expect(door?.text).toContain(answer.join('\n'));
});

it('leaves it to the house whether a project with plenty of text speaks of this at all', async () => {
  const repo = process.env.HOLOSCRIPT_WORKSPACE_ROOT as string;
  const lines = Array.from({ length: 4000 }, (_, i) => `people number ${i} walk`);
  fs.writeFileSync(path.join(repo, 'crowd.md'), `${lines.join('\n')}\n`);
  execFileSync('git', ['add', '.'], { cwd: repo });
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
  process.env.ABSORB_LANGUAGE_MODEL = modelFolder();
  const unrelated = 'people signed in to a violin orchestra symphony';
  expect((await ask(unrelated)).results).toEqual([]);
  expect(model.read).toEqual([]);
  expect((await ask(unrelated, { includeWeak: true })).results.length).toBeGreaterThan(0);
  expect(model.read).toContain(unrelated);
  // Asked for weak results, the model may answer even without one shared word.
  const other = 'signed in to a violin orchestra';
  expect((await ask(other)).results).toEqual([]);
  expect(model.read).not.toContain(other);
  expect((await ask(other, { includeWeak: true })).results[0].file).toBe('cookies.ts');
  expect(model.read).toContain(other);
});

it('orders the sections of documents by meaning, and never overrules that it is not here', async () => {
  const repo = tmp('holoabsorb-model-texts-');
  const walks = Array.from(
    { length: 12 },
    (_, i) =>
      `## Walk ${i}\n\nPeople stay on walk ${i} as long as they like. ${'Bring water. '.repeat(40)}`
  );
  fs.writeFileSync(path.join(repo, 'walks.md'), walks.join('\n\n'));
  const answer = 'Every visit has a lifetime of 31 days, then people begin again.';
  fs.writeFileSync(path.join(repo, 'door.md'), `# The door\n\n${answer}\n`);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  process.env.HOLOSCRIPT_WORKSPACE_ROOT = repo;
  resetCodebaseToolStateForTests();
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
  expect((await ask(question)).results[0].file).toBe('walks.md');

  // Kept apart by name: this kind was taught with a word in front of each text.
  const folder = path.join(tmp('holoabsorb-model-kind-'), 'small-e5');
  fs.cpSync(modelFolder(), folder, { recursive: true });
  process.env.ABSORB_LANGUAGE_MODEL = folder;
  const { results, languageModel } = await ask(question);
  expect(languageModel).toBeUndefined();
  expect(results[0]).toMatchObject({ file: 'door.md', text: expect.stringContaining(answer) });
  expect(model.read).toContain(`query: ${question}`);
  expect(model.read).toContain(`passage: door\n# The door\n\n${answer}`);
  expect(JSON.stringify(results).length).toBeLessThan(5000);

  const held = await ask('signed in to a violin orchestra');
  expect(held.results).toEqual([]);

  // No model there: the same answer as without one, and the reply says so.
  process.env.ABSORB_LANGUAGE_MODEL = tmp('holoabsorb-model-none-');
  const without = await ask(question);
  expect(without.results[0].file).toBe('walks.md');
  expect(without.languageModel).toContain('no onnx/model.onnx');
});

it('tells "in other words" from "not here" in documents, by a model whose scale is known', async () => {
  const repo = tmp('holoabsorb-model-scale-');
  const write = (file: string, text: string) => fs.writeFileSync(path.join(repo, file), text);
  const walks = Array.from({ length: 240 }, (_, i) => `## Walk ${i}\n\nWalk ${i} goes uphill.`);
  write('walks.md', walks.join('\n\n'));
  write('door.md', '# The door\n\nA visit has a lifetime of 31 days for a guest.\n');
  execFileSync('git', ['init', '-q'], { cwd: repo });
  process.env.HOLOSCRIPT_WORKSPACE_ROOT = repo;
  resetCodebaseToolStateForTests();
  const read = () =>
    handleCodebaseTool('holo_absorb_repo', { rootDir: repo, force: true, outputFormat: 'graph' });
  await read();
  const guest = 'when is a guest no longer signed in on the website';
  expect((await ask(guest)).results).toEqual([]);

  // Any model orders the sections, but how close is close is only known for this kind.
  const other = modelFolder();
  process.env.ABSORB_LANGUAGE_MODEL = other;
  expect((await ask(guest)).results).toEqual([]);
  const folder = path.join(tmp('holoabsorb-model-kind-'), 'small-e5');
  fs.cpSync(other, folder, { recursive: true });
  process.env.ABSORB_LANGUAGE_MODEL = folder;
  const sure = await ask(guest);
  expect(sure.results[0].file).toBe('door.md');
  expect(sure.hint ?? '').not.toContain('may not answer');
  expect((await ask('what is the lifetime of a guest visit')).hint ?? '').toBe('');

  // Every word is there, but nothing is close to what is asked.
  const uphill = 'which walk goes uphill for people signed in';
  expect((await ask(uphill)).results).toEqual([]);
  expect((await ask(uphill, { includeWeak: true })).results.length).toBeGreaterThan(0);

  // Somewhat close: shown, with a warning.
  write('door.md', '# The door\n\nThe doorman greets a guest.\n');
  await read();
  const unsure = await ask(guest);
  expect(unsure.results[0].file).toBe('door.md');
  expect(unsure.hint).toContain('may not answer');
  // No word is missing here, so only the model can tell.
  write('door.md', '# The door\n\nThe porter greets a guest on the days of a session.\n');
  await read();
  expect((await ask('the session days of a guest')).hint).toContain('may not answer');
});
