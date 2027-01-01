/**
 * Optional: a small language model that knows "login" and "session lifetime" are related.
 *
 * Off until someone turns it on with `holoscript holoabsorb meaning on` (see meaning-switch), or
 * ABSORB_LANGUAGE_MODEL names a folder on this machine that holds one (config.json, tokenizer.json,
 * tokenizer_config.json, onnx/model.onnx). A search never downloads anything, and nothing leaves
 * the machine. Words choose a short list of places and
 * the model only orders those, so absorbing a project costs nothing extra. Lines that
 * give a setting its value or raise an error are compared one by one: in a block they drown.
 *
 * In a folder of documents the house search stays in charge: it cuts the sections and asks this
 * model how close its best ones are, to order them and to tell "not here" from "in other words".
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readProjectLines } from './code-lines';
import { scoreBlocks, scoreLines } from './HybridRetrieval';
import { BLOCK_LINES, cutBlocks, tellingLines, type Place } from './telling-lines';

type Embed = (texts: string[]) => Promise<Float32Array[]>;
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

let loaded: { folder: string; embed: Promise<Embed> } | undefined;

/** Where `meaning on` keeps its model, and the small file that says it is on. */
export function houseModel(): { folder: string; onFile: string } {
  const home = process.env.HOLOSCRIPT_CACHE_DIR?.trim() || path.join(os.homedir(), '.holoscript');
  return {
    folder: path.join(home, 'models', 'multilingual-e5-small'),
    onFile: path.join(home, 'meaning-on.json'),
  };
}

/** Looked up for every question, so turning it on or off needs no restart. */
export function languageModelFolder(): string | undefined {
  const named = process.env.ABSORB_LANGUAGE_MODEL?.trim();
  if (named !== undefined) return /^(?:off)?$/i.test(named) ? undefined : named;
  const { folder, onFile } = houseModel();
  return fs.existsSync(onFile) ? folder : undefined;
}

/** For a person or an AI that asks how things stand. Names no folder: a caller may be far away. */
export function meaningState(): string {
  if (languageModelFolder()) return 'on';
  return process.env.ABSORB_LANGUAGE_MODEL !== undefined
    ? 'off: ABSORB_LANGUAGE_MODEL is set to keep it off'
    : 'off: answers in other words than the question are often missed. On the machine that runs HoloAbsorb, `holoscript holoabsorb meaning on` turns it on; it downloads 135 MB once, so ask the person first';
}

/** The places in these files that best fit the question, best first. Throws when the model cannot be used. */
export async function placesByMeaning(
  folder: string,
  rootDir: string,
  files: string[],
  query: string,
  max: number
): Promise<Place[]> {
  const embed = await modelIn(folder);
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
  const telling = files.flatMap((file, i) => tellingLines(file, read[i])).slice(0, MAX_TELLING);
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

function modelIn(folder: string): Promise<Embed> {
  if (loaded?.folder !== folder) loaded = { folder, embed: loadModel(folder) };
  return loaded.embed.catch((err: unknown) => {
    // Try again next time: the person may have put the model right.
    loaded = undefined;
    throw err;
  });
}

/** What a model says about sections: how close each one is, and how close is close. */
export interface Closeness {
  values: number[];
  /**
   * Below `here` the question is not answered, from `sure` on it is, and from `certain` on even
   * when the folder lacks words of it. Each model has its own scale.
   */
  bars?: { here: number; sure: number; certain: number };
}

/**
 * Measured with multilingual-e5-small on 225 questions about nine folders of documents, with a
 * tenth of the word signs added (see house-search). Other models only help to order sections.
 */
const E5_BARS = { here: 0.82, sure: 0.88, certain: 0.9 };

/** How close each section is in meaning to the question. Throws when the model cannot be used. */
export async function closeness(
  folder: string,
  query: string,
  sections: { file: string; text: string }[]
): Promise<Closeness> {
  const embed = await modelIn(folder);
  // These models were taught with a word in front that tells a question from a text.
  const isE5 = /(?:^|[-_/\\])e5(?:$|[-_/\\])/i.test(path.resolve(folder));
  const texts = sections.map(({ file, text }) => {
    const name = file.replace(/\.\w+$/, '').replace(/[\\/]/g, ' ');
    return `${isE5 ? 'passage: ' : ''}${name}\n${text}`;
  });
  const [asked] = await embed([`${isE5 ? 'query: ' : ''}${query}`]);
  const values = (await remembered(folder, embed, texts)).map((one) => dot(asked, one));
  return { values, ...(isE5 && { bars: E5_BARS }) };
}

/** Whether a place already shows this line. */
function holds(place: Place, one: Place): boolean {
  const end = place.line + place.text.split('\n').length;
  return place.file === one.file && place.line <= one.line && one.line < end;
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
