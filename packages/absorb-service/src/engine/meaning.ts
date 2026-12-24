/**
 * Optional: a small language model that knows "login" and "session lifetime" are related.
 *
 * Off unless ABSORB_LANGUAGE_MODEL names a folder on this machine that holds one
 * (config.json, tokenizer.json, tokenizer_config.json, onnx/model.onnx). It is never
 * downloaded, and nothing leaves the machine. Words choose a short list of places and
 * the model only orders those, so absorbing a project costs nothing extra.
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
/** The best place is shown whole; later ones only in part, to keep replies short. */
const LATER_LINES = 8;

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
  return short
    .map(({ file, line, text, words: shared }, i) => ({
      file,
      line,
      text,
      value: dot(asked, found[i]) + WORD_SHARE * shared,
    }))
    .filter(({ value }) => value >= MIN_VALUE)
    .sort((a, b) => b.value - a.value)
    .slice(0, max)
    .map((place, rank) => bestPart(query, place, rank === 0 ? BLOCK_LINES : LATER_LINES));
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
