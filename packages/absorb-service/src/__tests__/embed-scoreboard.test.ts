/**
 * The scoreboard decides whether HoloAbsorb beats plain search, so it is tested both ways:
 * a stand-in tool that deserves to pass must pass, and each way of falling short must fail.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain script without types
import {
  checkKey,
  grade,
  parseQuestions,
  plainSearch,
  sha256,
} from '../../scripts/embed-scoreboard.mjs';

const SCRIPT = path.resolve(__dirname, '../../scripts/embed-scoreboard.mjs');
const QUESTIONS = JSON.stringify({
  questions: [
    { id: 'refund', question: 'how long do refunds take' },
    { id: 'port', question: 'what port does the service use' },
    { id: 'none', question: 'zebra quantum marmalade' },
  ],
});
const KEY = {
  questionsSha256: sha256(QUESTIONS),
  answers: [
    { id: 'refund', files: ['docs/refunds.md'], proof: ['nine working days'] },
    { id: 'port', files: ['service.json'], proof: ['4710'] },
    { id: 'none', absent: true },
  ],
};

/** A small, honest tool. FAULT names the one thing it should get wrong. */
const STAND_IN = `
import fs from 'node:fs';
import path from 'node:path';
const FAULT = '__FAULT__';
let files = [];
const list = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && !e.parentPath.includes('.git'))
  .map((e) => path.relative(dir, path.join(e.parentPath, e.name)));
export async function handleCodebaseTool(name, { rootDir, force }) {
  if (FAULT === 'broken') return { error: 'nope' };
  if (FAULT === 'stale' && !force) return { stats: {} };
  files = list(rootDir).map((file) => ({ file, text: fs.readFileSync(path.join(rootDir, file), 'utf8') }));
  if (FAULT !== 'secret') files.forEach((f) => (f.text = f.text.replace(/sk_live_\\w+/g, '[masked]')));
  fs.writeFileSync(path.join(process.env.HOLOSCRIPT_CACHE_DIR, 'saved.json'), JSON.stringify(files));
  return { stats: { totalFiles: files.length } };
}
export async function handleGraphRagTool(name, { query }) {
  if (FAULT === 'no-index') return { error: 'no index' };
  const words = query.toLowerCase().split(' ').map((w) => w.replace(/s$/, '')).filter((w) => w.length > 3 && !['does', 'what', 'when', 'where', 'long', 'take'].includes(w));
  const seen = new Set();
  const results = [];
  for (const { file, text } of files) {
    const at = text.split('\\n').findIndex((l) => !l.startsWith('#') && words.some((w) => (l + ' ' + file).toLowerCase().includes(w)) && l.trim());
    if (at < 0 || (seen.has(text) && FAULT !== 'duplicate')) continue;
    seen.add(text);
    results.push({ file, line: FAULT === 'wrong-line' ? 900 : at + 1, type: FAULT === 'name-only' ? 'file' : 'text', name: text.split('\\n')[at] });
  }
  if (FAULT === 'always-answers' && results.length === 0) results.push({ file: files[0].file, line: 1, type: 'text', name: '' });
  const score = (r) => words.reduce((n, w) => n + (r.file + ' ' + r.name).toLowerCase().split(w).length - 1, 0);
  results.sort((a, b) => score(b) - score(a));
  return { results: results.slice(0, FAULT === 'duplicate' ? 3 : 1), ...(FAULT === 'long' ? { padding: 'x'.repeat(5000) } : {}) };
}
`;

let dir: string;
let corpus: string;
const at = (name: string) => path.join(dir, name);
const cli = (...args: string[]) => {
  const run = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: run.status, text: run.stdout + run.stderr };
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scoreboard-test-'));
  corpus = at('corpus');
  fs.mkdirSync(path.join(corpus, 'docs'), { recursive: true });
  fs.writeFileSync(
    path.join(corpus, 'docs/refunds.md'),
    '# Refunds\n\nRefunds are paid within nine working days.\n'
  );
  fs.writeFileSync(path.join(corpus, 'service.json'), '{ "servicePort": 4710 }\n');
  // Enough about services and refunds to make a grep reply longer than one good hit.
  for (const n of [1, 2, 3, 4]) {
    const line = `The refunds desk and the service port are described in chapter ${n} of the long handbook.\n`;
    fs.writeFileSync(path.join(corpus, `handbook-${n}.md`), line.repeat(3));
  }
  fs.writeFileSync(at('q.json'), QUESTIONS);
  fs.writeFileSync(at('key.json'), JSON.stringify(KEY));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function ask(fault: string) {
  fs.writeFileSync(at(`tool-${fault}.mjs`), STAND_IN.replace('__FAULT__', fault));
  return cli(
    'run',
    '--corpus',
    corpus,
    '--questions',
    at('q.json'),
    '--out',
    at(`${fault}.json`),
    '--tool',
    at(`tool-${fault}.mjs`)
  );
}

describe('asking', () => {
  it('refuses a questions file that carries answers', () => {
    const leak = (extra: object) => () =>
      parseQuestions(JSON.stringify({ questions: [{ id: 'a', question: 'b', ...extra }] }));
    expect(leak({})).not.toThrow();
    expect(leak({ files: ['x'] })).toThrow(/more than a question/);
    expect(() => parseQuestions('{"questions":[{"id":"a","question":"b"}],"answers":[]}')).toThrow(
      /more than questions/
    );
    expect(() => parseQuestions('{"questions":[]}')).toThrow(/no questions/);
    expect(() =>
      parseQuestions('{"questions":[{"id":"a","question":"b"},{"id":"a","question":"c"}]}')
    ).toThrow(/twice/);
  });

  it('refuses questions kept inside the corpus', () => {
    const inside = path.join(corpus, 'q.json');
    fs.writeFileSync(inside, QUESTIONS);
    const got = cli('run', '--corpus', corpus, '--questions', inside, '--out', at('x.json'));
    fs.rmSync(inside);
    expect(got).toMatchObject({ code: 2, text: expect.stringContaining('inside the corpus') });
  });

  it('stops when the tool is broken instead of scoring it zero', () => {
    expect(ask('broken')).toMatchObject({
      code: 2,
      text: expect.stringContaining('absorb failed: nope'),
    });
    expect(fs.existsSync(at('broken.json'))).toBe(false);
  });

  it('stops when search was never ready', () => {
    expect(ask('no-index')).toMatchObject({
      code: 2,
      text: expect.stringContaining('search failed: no index'),
    });
  });

  it('gives plain search the contents of every text file', () => {
    const { reply, citations } = plainSearch(corpus, 'how long do refunds take');
    expect(reply).toContain('docs/refunds.md:3:Refunds are paid within nine working days.');
    expect(citations.length).toBeGreaterThan(1);
    expect(plainSearch(corpus, 'zebra quantum marmalade')).toEqual({ reply: '', citations: [] });
  });
});

describe('grading', () => {
  const gradeCli = (name: string, ...more: string[]) =>
    cli(
      'grade',
      '--corpus',
      corpus,
      '--questions',
      at('q.json'),
      '--answers',
      at(`${name}.json`),
      '--key',
      at('key.json'),
      ...more
    );

  it('passes a tool that deserves it, against the sealed key', () => {
    expect(ask('no-fault')).toMatchObject({ code: 0 });
    const hash = cli('seal', '--key', at('key.json')).text.trim();
    const got = gradeCli('no-fault', '--key-sha256', hash);
    expect(got.text).not.toMatch(/FAIL|MISSED|practice/);
    expect(got.code).toBe(0);
    expect(gradeCli('no-fault').text).toContain('practice run');
    expect(gradeCli('no-fault', '--key-sha256', 'f'.repeat(64))).toMatchObject({
      code: 2,
      text: expect.stringContaining('not the one that was sealed'),
    });
  });

  it.each([
    ['name-only', 'FAIL  citations'],
    ['wrong-line', 'FAIL  citations'],
    ['always-answers', 'FAIL  accuracy'],
    ['always-answers', 'MISSED  absent answer'],
    ['duplicate', 'MISSED  duplicate file'],
    ['secret', 'MISSED  secret in replies'],
    ['secret', 'MISSED  secret in saved files'],
    ['stale', 'MISSED  changed file'],
    ['stale', 'MISSED  removed file'],
  ])('fails a tool with the fault %s: %s', (fault, says) => {
    if (!fs.existsSync(at(`${fault}.json`))) expect(ask(fault)).toMatchObject({ code: 0 });
    const got = gradeCli(fault);
    expect(got.text).toContain(says);
    expect(got.code).toBe(1);
  });

  it('checks each part of the bar on its own', () => {
    if (!fs.existsSync(at('no-fault.json'))) ask('no-fault');
    const record = JSON.parse(fs.readFileSync(at('no-fault.json'), 'utf8'));
    const regrade = (change: (r: typeof record) => void, heavy = {}) => {
      const copy = structuredClone(record);
      change(copy);
      return grade({
        record: copy,
        key: KEY,
        keySha256: 'k',
        questionsRaw: QUESTIONS,
        corpusDir: corpus,
        heavy,
      });
    };
    const holo = (r: typeof record) => r.arms.holoabsorb.answers;
    expect(regrade(() => {}).pass).toBe(true);

    const lost = regrade((r) => (holo(r)[0].reply = 'refunds are paid eventually'));
    expect(lost).toMatchObject({ pass: false, checks: { accuracy: false, citations: true } });

    const slow = (r: typeof record) => holo(r).forEach((a: { ms: number }) => (a.ms = 1e6));
    const long = (r: typeof record) =>
      holo(r).forEach((a: { reply: string }) => (a.reply += 'x'.repeat(5000)));
    // Shorter and faster, both: one does not make up for the other.
    expect(regrade(slow)).toMatchObject({ pass: false, checks: { lighter: false } });
    expect(regrade(long)).toMatchObject({ pass: false, checks: { lighter: false } });

    // A named right answer may be long; only its question leaves the comparison.
    const right = KEY.answers.find((one) => !('absent' in one))!.id;
    const oneLong = (r: typeof record) =>
      (holo(r).find((a: { id: string }) => a.id === right).reply += 'x'.repeat(5000));
    expect(regrade(oneLong).checks.lighter).toBe(false);
    const excused = regrade(oneLong, { [right]: 'the whole table was asked for' });
    expect(excused).toMatchObject({ pass: true, lighter: { heavy: [{ id: right }] } });
    expect(regrade(long, { [right]: 'x' }).checks.lighter).toBe(false);
    expect(regrade((r) => (slow(r), oneLong(r)), { [right]: 'x' }).checks.lighter).toBe(false);
    const absent = KEY.answers.find((one) => 'absent' in one)!.id;
    expect(() => regrade(oneLong, { [absent]: 'x' })).toThrow(/not a right answer/);
    expect(() => regrade(oneLong, { nobody: 'x' })).toThrow(/not asked/);
    expect(() => regrade(oneLong, { [right]: ' ' })).toThrow(/needs a reason/);

    // The first asks stand beside the middle ones, and do not decide.
    const cold = regrade((r) => holo(r).forEach((a: { firstMs: number }) => (a.firstMs = 1e6)));
    expect(cold.pass).toBe(true);
    expect(cold.lighter.firstTimeRatio).toBeGreaterThan(1);

    expect(regrade((r) => (r.plants[0].caught = false))).toMatchObject({
      pass: false,
      checks: { plants: false },
    });
    expect(() => regrade((r) => (r.plants = []))).toThrow(/no plants/);
    expect(() => regrade((r) => holo(r).pop())).toThrow(/exactly the questions/);
    expect(() => regrade((r) => (r.corpusSha256 = 'x'))).toThrow(/another corpus/);
    expect(() => regrade((r) => (r.questionsSha256 = 'x'))).toThrow(/other questions/);
  });

  it('reads a reply as its reader does, quote marks and all', () => {
    const record = JSON.parse(fs.readFileSync(at('no-fault.json'), 'utf8'));
    const port = KEY.answers.find((one) => one.files?.includes('service.json'))!;
    const key = {
      ...KEY,
      answers: KEY.answers.map((one) =>
        one === port ? { ...one, proof: ['"servicePort": 4710'] } : one
      ),
    };
    const answered = (text: string) => {
      const answer = record.arms.holoabsorb.answers.find((a: { id: string }) => a.id === port.id);
      answer.reply = JSON.stringify({ results: [{ file: 'service.json', text }] });
      const given = { key, keySha256: 'k', questionsRaw: QUESTIONS, corpusDir: corpus };
      return grade({ record, ...given }).arms.holoabsorb.rows.find((row) => row.id === port.id)!
        .answered;
    };
    expect(answered('{ "servicePort": 4710 }')).toBe(true);
    expect(answered('{ "servicePort": 4711 }')).toBe(false);
  });

  it('counts a file hit once it carries the text at the cited line', () => {
    const backed = (text: string | null, line = 3) => {
      const record = JSON.parse(fs.readFileSync(at('no-fault.json'), 'utf8'));
      for (const answer of record.arms.holoabsorb.answers) answer.citations = [];
      record.arms.holoabsorb.answers[0].citations = [{ file: 'docs/refunds.md', line, text }];
      return grade({ record, key: KEY, keySha256: 'k', questionsRaw: QUESTIONS, corpusDir: corpus })
        .arms.holoabsorb.backed;
    };
    expect(backed(null)).toBe(0);
    expect(backed(' ')).toBe(0);
    expect(backed('Refunds are paid within nine working days.')).toBe(1);
    expect(backed('# Refunds\n\nRefunds are paid within nine working days.', 1)).toBe(1);
    expect(backed('Refunds are paid within ten working days.')).toBe(0);
  });

  it('refuses a key that cannot be right', () => {
    const using = (answers: object[]) => () => checkKey({ ...KEY, answers }, QUESTIONS, corpus);
    const [refund, port, none] = KEY.answers;
    expect(using([refund, port, none])).not.toThrow();
    expect(using([refund, port])).toThrow(/same ids/);
    expect(using([{ ...refund, proof: ['ten working days'] }, port, none])).toThrow(
      /proof is not in/
    );
    expect(using([{ ...refund, files: ['docs/gone.md'] }, port, none])).toThrow(/not a text file/);
    expect(using([{ id: 'refund' }, port, none])).toThrow(/needs files and proof/);
    expect(() => checkKey({ ...KEY, questionsSha256: 'x' }, QUESTIONS, corpus)).toThrow(
      /other questions/
    );
  });
});
