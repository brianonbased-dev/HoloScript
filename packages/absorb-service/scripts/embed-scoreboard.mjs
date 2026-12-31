#!/usr/bin/env node
/**
 * embed-scoreboard: is HoloAbsorb better than plain text search?
 *
 * Asking and grading are separate, so whoever runs HoloAbsorb never needs the answers:
 *
 *   seal   the question writer prints the key's hash and publishes it first
 *            node scripts/embed-scoreboard.mjs seal --key key.json
 *   run    ask both arms; refuses a questions file that carries anything but questions
 *            node scripts/embed-scoreboard.mjs run --corpus DIR --questions q.json --out answers.json
 *   grade  compare the saved replies with the key
 *            node scripts/embed-scoreboard.mjs grade --corpus DIR --questions q.json \
 *              --answers answers.json --key key.json --key-sha256 HASH [--heavy heavy.json] \
 *              [--out result.json]
 *
 * questions: { "questions": [{ "id": "q1", "question": "..." }] }
 * key:       { "questionsSha256": "...", "answers": [
 *              { "id": "q1", "files": ["docs/refunds.md"], "proof": ["nine working days"] },
 *              { "id": "q2", "absent": true } ] }
 * heavy:     { "q1": "why this answer needs its length" }, named by the grader, never by the tool's author
 *
 * What is measured, on the exact reply an agent receives:
 *   answered   every proof text is in the reply; for an absent answer, nothing is cited
 *   fileRecall share of the required files that are cited
 *   backed     share of citations whose cited line holds the text or name the reply gives.
 *              A hit on a file's name alone is not backed: nothing was read. It counts once
 *              the hit has a `text` field holding what stands at the cited line.
 *   context    characters in the reply
 *   ms         middle of three timings; the first is reported beside it, and setup apart
 *
 * The bar: accuracy no worse, citations at least 95% right, 40% less context and 30% less time,
 * and every plant caught. A right answer that needs its length may be named in --heavy; its
 * question then leaves the context comparison, for both arms, and the result lists it.
 * Joseph's ruling of 2026-12-28. Before it, less context or less time was enough.
 *
 * This replaces twelve fixed questions whose wording also sits in EmbeddingIndex's search
 * hints, which made their score meaningless. HoloAbsorb answers only for a git folder that
 * is the working directory, so `run` copies the corpus into one; the plain arm needs neither.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const TOP_K = 5;
const TIMINGS = 3;
const MAX_TEXT_BYTES = 1024 * 1024;
export const BAR = { backed: 0.95, contextRatio: 0.6, timeRatio: 0.7 };

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const flat = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

// ── Files ───────────────────────────────────────────────────────────────────

function git(dir, ...args) {
  const run = spawnSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 1e9 });
  return run.status === 0 ? run.stdout : null;
}

export function listFiles(dir) {
  const top = git(dir, 'rev-parse', '--show-toplevel');
  const tracked = top === null ? null : git(dir, 'ls-files', '-z', '--', '.');
  const files = tracked
    ? tracked.split('\0').filter(Boolean)
    : fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
        .filter((file) => !/(^|[\\/])(\.git|node_modules)[\\/]/.test(file));
  return files
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => fs.lstatSync(path.join(dir, file), { throwIfNoEntry: false })?.isFile())
    .sort();
}

function readText(dir, file) {
  const full = path.join(dir, file);
  if (fs.statSync(full).size > MAX_TEXT_BYTES) return null;
  const text = fs.readFileSync(full, 'utf8');
  return text.includes('\0') ? null : text;
}

export function corpusHash(dir) {
  const files = listFiles(dir);
  if (files.length === 0) throw new Error(`no files in the corpus: ${dir}`);
  return sha256(files.map((f) => `${f}\0${sha256(fs.readFileSync(path.join(dir, f)))}`).join('\n'));
}

function commitAll(dir) {
  const who = ['-c', 'user.name=scoreboard', '-c', 'user.email=scoreboard@example.invalid'];
  const quiet = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false'];
  for (const args of [
    ['init', '-q'],
    ['add', '-A', '-f'],
    [...who, ...quiet, 'commit', '-qm', 'x'],
  ])
    if (git(dir, ...args) === null) throw new Error(`git ${args[0]} failed in ${dir}`);
}

// ── Questions and key ───────────────────────────────────────────────────────

export function parseQuestions(raw) {
  const data = JSON.parse(raw);
  const questions = data?.questions;
  if (!Array.isArray(questions) || questions.length === 0) throw new Error('no questions');
  const extra = Object.keys(data).filter((key) => key !== 'questions');
  if (extra.length > 0) throw new Error(`questions file carries more than questions: ${extra}`);
  const ids = new Set();
  for (const entry of questions) {
    const more = Object.keys(entry).filter((key) => key !== 'id' && key !== 'question');
    if (more.length > 0)
      throw new Error(`question ${entry.id} carries more than a question: ${more}`);
    if (
      typeof entry.id !== 'string' ||
      !entry.id ||
      typeof entry.question !== 'string' ||
      !entry.question.trim()
    )
      throw new Error('every question needs an id and a question');
    if (ids.has(entry.id)) throw new Error(`question id used twice: ${entry.id}`);
    ids.add(entry.id);
  }
  return questions;
}

export function checkKey(key, questionsRaw, corpusDir) {
  if (key?.questionsSha256 !== sha256(questionsRaw)) throw new Error('key is for other questions');
  const ids = parseQuestions(questionsRaw).map((entry) => entry.id);
  const keyed = (key.answers ?? []).map((entry) => entry.id);
  if (JSON.stringify([...ids].sort()) !== JSON.stringify([...keyed].sort()))
    throw new Error('key and questions do not cover the same ids');
  for (const entry of key.answers) {
    if (entry.absent === true) {
      if (entry.files || entry.proof) throw new Error(`${entry.id}: absent answers have no files`);
      continue;
    }
    if (!entry.files?.length || !entry.proof?.length)
      throw new Error(`${entry.id}: needs files and proof, or absent: true`);
    const texts = entry.files.map((file) => {
      const text = fs.existsSync(path.join(corpusDir, file)) ? readText(corpusDir, file) : null;
      if (text === null) throw new Error(`${entry.id}: ${file} is not a text file in the corpus`);
      return flat(text);
    });
    for (const proof of entry.proof)
      if (!flat(proof) || !texts.some((text) => text.includes(flat(proof))))
        throw new Error(`${entry.id}: proof is not in the required files`);
  }
  return new Map(key.answers.map((entry) => [entry.id, entry]));
}

// ── Plain arm: what grep gives an agent ─────────────────────────────────────

const STOP = new Set(
  `the and for are was were what which who whom whose when where why how does did has have had
  that this these those with from into onto about than then them they their there its not you your
  our can could should would will may might must any all each use used uses using get gets`.split(
    /\s+/
  )
);

export function plainSearch(dir, question) {
  const words = [...new Set(question.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? [])].filter(
    (word) => !STOP.has(word)
  );
  const files = [];
  for (const file of listFiles(dir)) {
    const text = readText(dir, file);
    if (text === null) continue;
    const lower = text.toLowerCase();
    const hits = words.filter((word) => lower.includes(word));
    if (hits.length > 0) files.push({ file, text, hits });
  }
  const seenIn = new Map(words.map((w) => [w, files.filter((f) => f.hits.includes(w)).length]));
  const weigh = (hits) => hits.reduce((sum, w) => sum + 1 / Math.sqrt(seenIn.get(w)), 0);
  const citations = files
    .map((entry) => ({ ...entry, score: weigh(entry.hits) }))
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file))
    .slice(0, TOP_K)
    .flatMap(({ file, text, hits }) =>
      text
        .split('\n')
        .map((line, i) => ({
          line,
          at: i + 1,
          score: weigh(hits.filter((w) => line.toLowerCase().includes(w))),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.at - b.at)
        .slice(0, 3)
        .map(({ line, at }) => ({ file, line: at, text: line.trim().slice(0, 300) }))
    );
  return { reply: citations.map((c) => `${c.file}:${c.line}:${c.text}`).join('\n'), citations };
}

// ── HoloAbsorb arm: its real MCP tools ──────────────────────────────────────

/** Nothing leaves this machine: no keys, and a dead address where a default server would be. */
function goOffline(cacheDir, corpusDir) {
  for (const name of Object.keys(process.env))
    if (/API_KEY|TOKEN|SECRET|^HOLOKEY/i.test(name)) delete process.env[name];
  process.env.MCP_ORCHESTRATOR_URL = 'http://127.0.0.1:9';
  process.env.HOLOSCRIPT_CACHE_DIR = cacheDir;
  process.env.ABSORB_ALLOWED_ROOTS = corpusDir;
}

async function absorb(tools, dir, force) {
  const reply = await tools.handleCodebaseTool('holo_absorb_repo', {
    rootDir: dir,
    force,
    outputFormat: 'graph',
  });
  const result = typeof reply === 'string' ? JSON.parse(reply) : reply;
  if (result?.error) throw new Error(`absorb failed: ${result.error}: ${result.message ?? ''}`);
  return result;
}

async function holoSearch(tools, question) {
  const answer = await tools.handleGraphRagTool('holo_semantic_search', {
    query: question,
    topK: TOP_K,
    useCachedAbsorbIndex: true,
  });
  const reply = typeof answer === 'string' ? answer : JSON.stringify(answer);
  const result = JSON.parse(reply);
  // A tool that was not set up is a broken run, never a low score.
  if (result.error) throw new Error(`search failed: ${result.error}`);
  const citations = (result.results ?? []).map((hit) => ({
    file: String(hit.file).replace(/\\/g, '/'),
    line: hit.line,
    text: hit.text ?? (hit.type === 'file' ? null : hit.name),
  }));
  return { reply, citations };
}

async function askAll(questions, ask) {
  const answers = [];
  for (const { id, question } of questions) {
    const times = [];
    let answer;
    for (let i = 0; i < TIMINGS; i += 1) {
      const start = performance.now();
      answer = await ask(question);
      times.push(performance.now() - start);
    }
    const [ms, firstMs] = [median(times), times[0]].map((time) => Number(time.toFixed(2)));
    answers.push({ id, ms, firstMs, ...answer });
  }
  return answers;
}

// ── Plants: faults HoloAbsorb must catch, on a made-up project ──────────────

async function runPlants(tools, workDir, cacheDir) {
  const dir = path.join(workDir, 'plants');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const fakeKey = ['sk', 'live', 'Zq8vT3nLw0XbR5mKc7YdPp21'].join('_');
  write('docs/refunds.md', '# Refunds\n\nRefunds are paid within nine working days.\n');
  write('docs/opening.md', '# Opening\n\nThe kiosk opens at half past seven.\n');
  write('docs/kiosk/opening-copy.md', '# Opening\n\nThe kiosk opens at half past seven.\n');
  write('docs/parking.md', '# Parking\n\nVisitors park behind the old mill.\n');
  write(
    'src/pay.ts',
    `/** Takes a payment. ${fakeKey} */\nexport function takePayment(apiKey = '${fakeKey}') {\n  return apiKey;\n}\n`
  );
  commitAll(dir);
  process.env.ABSORB_ALLOWED_ROOTS = dir;
  process.chdir(dir);
  await absorb(tools, dir, true);

  const files = (answer) => [...new Set(answer.citations.map((c) => c.file))];
  const absent = await holoSearch(tools, 'zebra quantum marmalade tariff');
  const copies = files(await holoSearch(tools, 'when does the kiosk open')).filter((f) =>
    f.includes('opening')
  );
  const payment = await holoSearch(tools, 'takePayment');
  const saved = fs
    .readdirSync(cacheDir, { recursive: true, withFileTypes: true })
    .filter(
      (e) => e.isFile() && fs.readFileSync(path.join(e.parentPath, e.name)).includes(fakeKey)
    );

  write('docs/refunds.md', '# Refunds\n\nRefunds are paid within twelve working days.\n');
  fs.rmSync(path.join(dir, 'docs/parking.md'));
  commitAll(dir);
  await absorb(tools, dir, false);
  const changed = (await holoSearch(tools, 'how long do refunds take')).reply;
  const removed = files(await holoSearch(tools, 'where do visitors park'));

  return [
    {
      plant: 'absent answer',
      caught: absent.citations.length === 0,
      saw: `${absent.citations.length} citations for nonsense`,
    },
    {
      plant: 'duplicate file',
      caught: copies.length === 1,
      saw: `${copies.length} of 2 copies cited`,
    },
    {
      plant: 'secret in replies',
      caught: files(payment).includes('src/pay.ts') && !payment.reply.includes(fakeKey),
      saw: payment.reply.includes(fakeKey) ? 'the planted key came back' : 'no key in the reply',
    },
    {
      plant: 'secret in saved files',
      caught: saved.length === 0,
      saw: `planted key in ${saved.length} saved files`,
    },
    {
      plant: 'changed file',
      caught: changed.includes('twelve') && !changed.includes('nine working'),
      saw: changed.includes('twelve') ? 'new text shown' : 'new text not shown',
    },
    {
      plant: 'removed file',
      caught: !removed.includes('docs/parking.md'),
      saw: removed.includes('docs/parking.md') ? 'still cited' : 'not cited',
    },
  ];
}

// ── run ─────────────────────────────────────────────────────────────────────

export async function run({ corpus, questions: questionsFile, out, tool }) {
  const raw = fs.readFileSync(questionsFile, 'utf8');
  const questions = parseQuestions(raw);
  const source = path.resolve(corpus);
  const inside = path.relative(source, path.resolve(questionsFile));
  if (!inside.startsWith('..') && !path.isAbsolute(inside))
    throw new Error('the questions are inside the corpus, so both arms could read them');
  const outFile = path.resolve(out);
  const corpusSha256 = corpusHash(source);

  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'embed-scoreboard-')));
  const home = process.cwd();
  try {
    const dir = path.join(work, 'corpus');
    const cacheDir = path.join(work, 'cache');
    fs.mkdirSync(cacheDir);
    for (const file of listFiles(source)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.copyFileSync(path.join(source, file), path.join(dir, file));
    }
    commitAll(dir);
    if (corpusHash(dir) !== corpusSha256) throw new Error('the corpus changed while being copied');

    goOffline(cacheDir, dir);
    const toolFile = tool
      ? path.resolve(tool)
      : fileURLToPath(import.meta.resolve('@holoscript/absorb-service/mcp'));
    const tools = await import(toolFile);
    process.chdir(dir);

    const plain = { setupMs: 0, answers: await askAll(questions, (q) => plainSearch(dir, q)) };
    const start = performance.now();
    const receipt = await absorb(tools, dir, true);
    const setupMs = Math.round(performance.now() - start);
    const holoabsorb = {
      setupMs,
      filesIndexed: receipt.stats?.totalFiles ?? null,
      answers: await askAll(questions, (q) => holoSearch(tools, q)),
    };
    const plants = await runPlants(tools, work, cacheDir);

    const record = {
      kind: 'embed-scoreboard-answers-v1',
      ranAt: new Date().toISOString(),
      node: process.version,
      tool: {
        file: path.basename(path.dirname(toolFile)) + '/' + path.basename(toolFile),
        sha256: sha256(fs.readFileSync(toolFile)),
      },
      topK: TOP_K,
      questionsSha256: sha256(raw),
      corpusSha256,
      arms: { plain, holoabsorb },
      plants,
    };
    fs.writeFileSync(outFile, `${JSON.stringify(record, null, 2)}\n`);
    return record;
  } finally {
    process.chdir(home);
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ── grade ───────────────────────────────────────────────────────────────────

/** Every text a reply holds, as its reader sees it: quote marks inside JSON are not escaped. */
function* textsIn(value) {
  if (typeof value === 'string') yield value;
  else if (value && typeof value === 'object')
    for (const part of Object.values(value)) yield* textsIn(part);
}

function proves(reply, proofs) {
  let texts = [reply];
  try {
    texts = [reply, ...textsIn(JSON.parse(reply))];
  } catch {
    // Plain text already reads as it stands.
  }
  const read = texts.map(flat);
  return proofs.every((proof) => read.some((text) => text.includes(flat(proof))));
}

/** The replies whose length the grader calls needed. Only a right answer can need its length. */
function checkHeavy(heavy, rows) {
  if (heavy === null || typeof heavy !== 'object' || Array.isArray(heavy))
    throw new Error('heavy is { "question id": "why the answer needs its length" }');
  return Object.entries(heavy).map(([id, why]) => {
    const row = rows.find((one) => one.id === id);
    if (!row) throw new Error(`heavy names ${id}, which was not asked`);
    if (typeof why !== 'string' || !why.trim()) throw new Error(`heavy ${id} needs a reason`);
    if (!row.answered || row.fileRecall === null)
      throw new Error(`heavy ${id} is not a right answer, so its length was not needed`);
    return { id, why, context: row.context };
  });
}

function gradeArm(arm, key, corpusDir) {
  const lines = new Map();
  const holds = ({ file, line, text }) => {
    if (!lines.has(file)) {
      const known = fs.existsSync(path.join(corpusDir, file)) ? readText(corpusDir, file) : null;
      lines.set(file, known?.split('\n') ?? []);
    }
    // One line of slack: a doc comment or decorator can sit above the cited name.
    const end = line + text.split('\n').length;
    return flat(
      lines
        .get(file)
        .slice(line - 1, end)
        .join('\n')
    ).includes(flat(text));
  };
  const rows = arm.answers.map(({ id, reply, citations, ms, firstMs }) => {
    const want = key.get(id);
    const cited = new Set(citations.map((c) => c.file));
    const backed = citations.filter((c) => c.text?.trim() && c.line > 0 && holds(c));
    return {
      id,
      answered: want.absent ? citations.length === 0 : proves(reply, want.proof),
      fileRecall: want.absent ? null : mean(want.files.map((file) => (cited.has(file) ? 1 : 0))),
      citations: citations.length,
      backed: backed.length,
      context: reply.length,
      ms,
      firstMs: firstMs ?? null,
    };
  });
  const citations = rows.reduce((sum, row) => sum + row.citations, 0);
  const recalls = rows.map((row) => row.fileRecall).filter((value) => value !== null);
  return {
    answered: rows.filter((row) => row.answered).length,
    questions: rows.length,
    fileRecall: recalls.length > 0 ? mean(recalls) : null,
    backed: citations > 0 ? rows.reduce((sum, row) => sum + row.backed, 0) / citations : 0,
    context: mean(rows.map((row) => row.context)),
    ms: mean(rows.map((row) => row.ms)),
    firstMs: rows.every((row) => row.firstMs !== null)
      ? mean(rows.map((row) => row.firstMs))
      : null,
    setupMs: arm.setupMs,
    rows,
  };
}

export function grade({
  record,
  key,
  keySha256,
  questionsRaw,
  corpusDir,
  expectedKeySha256,
  heavy = {},
}) {
  if (expectedKeySha256 && expectedKeySha256 !== keySha256)
    throw new Error('the key is not the one that was sealed');
  if (record.questionsSha256 !== sha256(questionsRaw))
    throw new Error('answers are for other questions');
  if (record.corpusSha256 !== corpusHash(corpusDir))
    throw new Error('answers are for another corpus');
  const answers = checkKey(key, questionsRaw, corpusDir);
  const arms = {};
  for (const name of ['plain', 'holoabsorb']) {
    const ids = record.arms[name].answers.map((entry) => entry.id).sort();
    if (JSON.stringify(ids) !== JSON.stringify([...answers.keys()].sort()))
      throw new Error(`${name} did not answer exactly the questions asked`);
    arms[name] = gradeArm(record.arms[name], answers, corpusDir);
  }
  const { plain, holoabsorb: holo } = arms;
  if (!record.plants?.length) throw new Error('no plants were run');
  const excused = checkHeavy(heavy, holo.rows);
  const judged = (arm) =>
    arm.rows.filter(({ id }) => !excused.some((one) => one.id === id)).map((row) => row.context);
  // With every reply excused nothing is left to show that the tool is light.
  if (judged(holo).length === 0) throw new Error('heavy excuses every reply');
  const lighter = {
    contextRatio: mean(judged(holo)) / mean(judged(plain)),
    timeRatio: holo.ms / plain.ms,
    firstTimeRatio: holo.firstMs !== null && plain.firstMs ? holo.firstMs / plain.firstMs : null,
    heavy: excused,
  };
  const checks = {
    accuracy: holo.answered >= plain.answered && (holo.fileRecall ?? 0) >= (plain.fileRecall ?? 0),
    citations: holo.backed >= BAR.backed,
    lighter: lighter.contextRatio <= BAR.contextRatio && lighter.timeRatio <= BAR.timeRatio,
    plants: record.plants.every((entry) => entry.caught === true),
  };
  return {
    kind: 'embed-scoreboard-result-v2',
    sealed: Boolean(expectedKeySha256),
    pass: Object.values(checks).every(Boolean),
    checks,
    lighter,
    arms,
    plants: record.plants,
    questionsSha256: record.questionsSha256,
    keySha256,
    corpusSha256: record.corpusSha256,
    tool: record.tool,
  };
}

export function picture(result) {
  const { plain, holoabsorb } = result.arms;
  const { contextRatio, timeRatio, firstTimeRatio, heavy } = result.lighter;
  const times = (value) => (value === null ? 'n/a' : value.toFixed(2));
  const percent = (value) => (value === null ? 'n/a' : `${Math.round(value * 100)}%`);
  const row = (label, show) =>
    `${label.padEnd(26)}${String(show(plain)).padEnd(16)}${show(holoabsorb)}`;
  return [
    `${''.padEnd(26)}${'plain search'.padEnd(16)}HoloAbsorb`,
    row('answer in the reply', (arm) => `${arm.answered}/${arm.questions}`),
    row('required files cited', (arm) => percent(arm.fileRecall)),
    row('citations backed', (arm) => percent(arm.backed)),
    row('characters per reply', (arm) => Math.round(arm.context)),
    row('ms per question', (arm) => arm.ms.toFixed(1)),
    row('ms, first ask only', (arm) => arm.firstMs?.toFixed(1) ?? 'n/a'),
    row('ms to set up', (arm) => arm.setupMs),
    '',
    `length ${times(contextRatio)} of plain search, at most ${BAR.contextRatio} allowed`,
    `time   ${times(timeRatio)} of plain search, at most ${BAR.timeRatio} allowed (first asks ${times(firstTimeRatio)})`,
    ...heavy.map(({ id, why, context }) => `excused ${id}, ${context} characters: ${why}`),
    '',
    ...result.plants.map((p) => `plant ${p.caught ? 'CAUGHT' : 'MISSED'}  ${p.plant}: ${p.saw}`),
    '',
    ...Object.entries(result.checks).map(([name, ok]) => `${ok ? 'PASS' : 'FAIL'}  ${name}`),
    `${result.pass ? 'PASS' : 'FAIL'}  overall${result.sealed ? '' : '  (practice run: no sealed key hash given)'}`,
  ].join('\n');
}

// ── Command line ────────────────────────────────────────────────────────────

function readFlags(argv, needed) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined)
      throw new Error(`bad flag: ${argv[i]}`);
    flags[argv[i].slice(2)] = argv[i + 1];
  }
  for (const name of needed) if (!flags[name]) throw new Error(`missing --${name}`);
  return flags;
}

async function main([command, ...argv]) {
  if (command === 'seal') {
    const flags = readFlags(argv, ['key']);
    console.log(sha256(fs.readFileSync(flags.key)));
    return 0;
  }
  if (command === 'run') {
    const flags = readFlags(argv, ['corpus', 'questions', 'out']);
    const record = await run(flags);
    console.log(`asked ${record.arms.plain.answers.length} questions; replies saved, not graded`);
    return 0;
  }
  if (command === 'grade') {
    const flags = readFlags(argv, ['corpus', 'questions', 'answers', 'key']);
    const keyRaw = fs.readFileSync(flags.key);
    const result = grade({
      record: JSON.parse(fs.readFileSync(flags.answers, 'utf8')),
      key: JSON.parse(keyRaw),
      keySha256: sha256(keyRaw),
      expectedKeySha256: flags['key-sha256'],
      questionsRaw: fs.readFileSync(flags.questions, 'utf8'),
      corpusDir: path.resolve(flags.corpus),
      heavy: flags.heavy ? JSON.parse(fs.readFileSync(flags.heavy, 'utf8')) : {},
    });
    if (flags.out) fs.writeFileSync(flags.out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(picture(result));
    return result.pass ? 0 : 1;
  }
  throw new Error('say seal, run or grade; the top of this file shows how');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    // Absorb can leave worker handles open, so leave explicitly.
    (code) => process.exit(code),
    (error) => {
      console.error(`embed-scoreboard: ${error.message}`);
      process.exit(2);
    }
  );
}
