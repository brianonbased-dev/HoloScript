/**
 * Optional: a small language model that knows "login" and "session lifetime" are related.
 *
 * Off unless ABSORB_LANGUAGE_MODEL names a folder on this machine that holds one
 * (config.json, tokenizer.json, tokenizer_config.json, onnx/model.onnx). It is never
 * downloaded, and nothing leaves the machine. Words choose a short list of places and
 * the model only orders those, so absorbing a project costs nothing extra. Lines that
 * give a setting its value or raise an error are compared one by one: in a block they drown.
 */
import * as fs from 'fs';
import * as path from 'path';
import { readProjectLines } from './code-lines';
import { scoreBlocks, scoreLines } from './HybridRetrieval';
import type { TextChunk } from './types';

type Embed = (texts: string[]) => Promise<Float32Array[]>;
export interface Place extends TextChunk {
  file: string;
  /** How well it fits the question: closeness in meaning plus shared words. */
  value: number;
}

const BLOCK_LINES = 16;
/** Blocks overlap, so an answer is not cut in half. */
const BLOCK_STEP = 12;
const MAX_BLOCK_CHARS = 1200;
const SHORT_LIST = 30;
const WORD_SHARE = 0.5;
/** Below this, a place has too little to do with the question to be an answer. */
const MIN_VALUE = 0.4;
/** Telling lines looked at per question, and how many of them a reply may add. */
const MAX_TELLING = 400;
const TELLING_SHOWN = 8;
const TELLING_WORD_SHARE = 0.3;
/** The best place is shown whole; later ones only in part, to keep replies short. */
const LATER_LINES = 8;

const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php|cs|kt|swift)$/;

let loaded: { folder: string; embed: Promise<Embed> } | undefined;

export function languageModelFolder(): string | undefined {
  return process.env.ABSORB_LANGUAGE_MODEL?.trim() || undefined;
}

/** The places in these files that best fit the question, best first. Throws when the model cannot be used. */
export async function placesByMeaning(
  folder: string,
  rootDir: string,
  files: string[],
  query: string,
  max: number
): Promise<Place[]> {
  if (loaded?.folder !== folder) loaded = { folder, embed: loadModel(folder) };
  const embed = await loaded.embed.catch((err: unknown) => {
    // Try again next time: the person may have put the model right.
    loaded = undefined;
    throw err;
  });
  const read = await Promise.all(files.map((file) => readProjectLines(rootDir, file)));
  const blocks = files.flatMap((file, i) => cutBlocks(file, read[i]));
  const words = scoreBlocks(
    query,
    blocks.map(({ file, text }) => `${file} ${text}`)
  );
  const short = blocks
    .map((block, i) => ({ ...block, words: words[i] }))
    .sort((a, b) => b.words - a.words)
    .slice(0, SHORT_LIST);
  if (short.length === 0) return [];
  const [asked, ...found] = await embed([
    query,
    ...short.map(({ file, text }) => `${file}\n${text}`),
  ]);
  const places = short
    .map(({ file, line, text, words: shared }, i) => ({
      file,
      line,
      text,
      value: dot(asked, found[i]) + WORD_SHARE * shared,
    }))
    .filter(({ value }) => value >= MIN_VALUE)
    .sort((x, y) => y.value - x.value)
    .slice(0, max)
    .map((place, rank) => bestPart(query, place, rank === 0 ? BLOCK_LINES : LATER_LINES));
  const telling = files
    .flatMap((file, i) => (isTest(file) ? [] : tellingLines(file, read[i])))
    .slice(0, MAX_TELLING);
  const says = telling.map((one) => one.says);
  const meanings = await remembered(folder, embed, says);
  const sharedWords = scoreBlocks(query, says);
  const chosen = telling
    .map(({ file, line, text }, i) => ({
      file,
      line,
      text,
      value: dot(asked, meanings[i]) + TELLING_WORD_SHARE * sharedWords[i],
    }))
    .filter(({ value }) => value >= MIN_VALUE)
    .sort((x, y) => y.value - x.value)
    .filter((one) => !places.some((place) => holds(place, one)))
    .slice(0, TELLING_SHOWN);
  return [...places, ...chosen].sort((x, y) => y.value - x.value);
}

/** Whether a place already shows this line. */
function holds(place: Place, one: Place): boolean {
  const end = place.line + place.text.split('\n').length;
  return place.file === one.file && place.line <= one.line && one.line < end;
}

const isTest = (file: string): boolean => /(^|[/_.-])(tests?|spec|__tests__)([/_.-]|$)/i.test(file);

/** A name next to a plain value: `POOL_SIZE = 10`, `"MAX_PARTS": 1_000`, `set('etag', 'weak')`. */
const SETTING =
  /[\w$\])'"][^=!<>]*?(?:[=:,]|\?\?|\|\||\breturn)\s*(?:[-+]?\d|["'`]|true\b|false\b|none\b|null\b|[[({]\s*["'`\d]|timedelta\b)/i;
const SCOPE =
  /^\s{0,4}(?:(?:export|default|async|public|private|static)\s+)*(?:def|class|function|const|interface)\s+(\w+)/;
/** What happens when something is wrong; the condition stands above it and the message below. */
const TROUBLE = /\b(?:raise|throw|warnings\.warn|console\.(?:warn|error))\b/;
const TROUBLE_ABOVE = 2;
const TROUBLE_BELOW = 3;
const MAX_SAID_CHARS = 400;
const COMMENT = /^\s*(?:#|\/\/|\*|\/\*)/;

interface TellingLine extends TextChunk {
  file: string;
  /** The line in everyday words, with where it stands: what the model compares. */
  says: string;
}

/** Lines that give a name a plain value or raise an error. On their own they are findable; inside a block they drown. */
function tellingLines(file: string, lines: string[]): TellingLine[] {
  if (!CODE_FILE.test(file)) return [];
  const found: TellingLine[] = [];
  const stem = path.basename(file).replace(/\.\w+$/, '');
  let scope = '';
  let inDoc = false;
  lines.forEach((line, i) => {
    const quotes = line.match(/"""|\'\'\'/g)?.length ?? 0;
    const doc = inDoc || quotes > 0;
    if (quotes % 2 === 1) inDoc = !inDoc;
    scope = SCOPE.exec(line)?.[1] ?? scope;
    if (doc || line.length > 200 || COMMENT.test(line) || /^\s*(?:import|from)\b/.test(line))
      return;
    if (TROUBLE.test(line)) {
      const from = Math.max(0, i - TROUBLE_ABOVE);
      const part = lines.slice(from, i + TROUBLE_BELOW + 1).map((one) => one.trim());
      const says = part.filter(Boolean).join(' ').slice(0, MAX_SAID_CHARS);
      const text = part.join('\n');
      found.push({ file, line: from + 1, text, says: plainWords(`${stem} ${scope}: ${says}`) });
      return;
    }
    if (!SETTING.test(line)) return;
    const above = COMMENT.test(lines[i - 1] ?? '') ? lines[i - 1] : '';
    const text = [above, line]
      .filter(Boolean)
      .map((part) => part.trim())
      .join('\n');
    found.push({
      file,
      line: above ? i : i + 1,
      text,
      says: plainWords(`${stem} ${scope}: ${text}`),
    });
  });
  return found;
}

/** "ITER_CHUNK_SIZE" and "iterChunkSize" read as "iter chunk size". */
function plainWords(text: string): string {
  return text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Telling lines repeat from question to question, so their meanings are kept for a while. */
const kept = new Map<string, Float32Array>();
const MAX_KEPT = 20_000;
const BATCH = 32;

async function remembered(folder: string, embed: Embed, texts: string[]): Promise<Float32Array[]> {
  const key = (text: string): string => `${folder}\n${text}`;
  if (kept.size + texts.length > MAX_KEPT) kept.clear();
  // Held here too, because another question may clear the shared store meanwhile.
  const mine = new Map(texts.map((text) => [text, kept.get(key(text))]));
  // Texts of like length go together: the model pads each batch to its longest.
  const missing = [...mine.keys()]
    .filter((text) => !mine.get(text))
    .sort((a, b) => a.length - b.length);
  for (let at = 0; at < missing.length; at += BATCH) {
    const part = missing.slice(at, at + BATCH);
    const values = await embed(part);
    part.forEach((text, i) => {
      mine.set(text, values[i]);
      kept.set(key(text), values[i]);
    });
  }
  return texts.map((text) => mine.get(text) as Float32Array);
}

/** The run of lines within a place that matches the question best. */
function bestPart(query: string, place: Place, size: number): Place {
  const lines = place.text.split('\n');
  const scores = scoreLines(query, lines, place.file);
  const sum = (at: number): number => scores.slice(at, at + size).reduce((a, b) => a + b, 0);
  let best = 0;
  for (let at = 1; at + size <= lines.length; at++) if (sum(at) > sum(best)) best = at;
  const shown = lines.slice(best, best + size).map((line) => line.trim());
  return { ...place, line: place.line + best, text: shown.join('\n') };
}

function cutBlocks(file: string, lines: string[]): Array<TextChunk & { file: string }> {
  const blocks: Array<TextChunk & { file: string }> = [];
  for (let at = 0; at < lines.length; at += BLOCK_STEP) {
    const text = lines
      .slice(at, at + BLOCK_LINES)
      .join('\n')
      .slice(0, MAX_BLOCK_CHARS);
    if (text.trim()) blocks.push({ file, line: at + 1, text });
  }
  return blocks;
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

async function loadModel(folder: string): Promise<Embed> {
  const full = path.resolve(folder);
  const small = fs.existsSync(path.join(full, 'onnx', 'model_quantized.onnx'));
  if (!small && !fs.existsSync(path.join(full, 'onnx', 'model.onnx')))
    throw new Error('the folder holds no onnx/model.onnx');
  const { env, pipeline } = await import('@huggingface/transformers');
  env.localModelPath = path.dirname(full);
  const run = await pipeline('feature-extraction', path.basename(full), {
    local_files_only: true,
    dtype: small ? 'q8' : 'fp32',
  });
  return async (texts) => {
    const output = await run(texts, { pooling: 'mean', normalize: true });
    const [count, size] = output.dims;
    const data = output.data as Float32Array;
    return Array.from({ length: count }, (_, i) => data.slice(i * size, (i + 1) * size));
  };
}
