/**
 * Splits text that no parser covers (notes, settings, scripts) into passages, so
 * search can find what a file says and not only what it is called.
 *
 * Give it masked text only: passages are stored in the graph and shown in replies.
 *
 * When the splitting changes, bump GRAPH_EXTRACTOR_VERSION so saved graphs are rebuilt.
 */
import type { TextChunk } from './types';

const CHUNK_CHARS = 800;
const EXCERPT_CHARS = 300;
const EXCERPT_LINES = 6;
/** Written by people: read to the end (the scanner already skips texts over 5 MB). */
const MAX_CHUNKS = 10_000;
/** Mostly generated: enough for any settings file, without data dumps filling the index. */
const MAX_DATA_CHUNKS = 60;
const DATA_FILE = /\.(?:jsonl?|ndjson|csv|tsv|snap|log|xml|html?)$/i;

export function chunkText(
  content: string,
  filePath: string
): { textChunks?: TextChunk[]; textCutShort?: true } {
  if (content.includes('\0')) return {};
  const limit = DATA_FILE.test(filePath) ? MAX_DATA_CHUNKS : MAX_CHUNKS;
  const chunks: TextChunk[] = [];
  let lines: string[] = [];
  let size = 0;
  let start = 1;

  const flush = (nextLine: number): void => {
    while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length > 0) chunks.push({ line: start, text: lines.join('\n') });
    lines = [];
    size = 0;
    start = nextLine;
  };

  const all = content.split(/\r?\n/);
  for (let i = 0; i < all.length && chunks.length <= limit; i++) {
    const line = all[i].trimEnd();
    const here = i + 1;
    const startsSection = /^#{1,6}\s/.test(line) || !line;
    if (size + line.length > CHUNK_CHARS || (startsSection && size > CHUNK_CHARS / 2)) flush(here);
    if (lines.length === 0) {
      if (!line) continue;
      start = here;
    }
    if (line.length > CHUNK_CHARS) {
      // One very long line (minified data): every piece keeps that line's number.
      for (let at = 0; at < line.length && chunks.length <= limit; at += CHUNK_CHARS) {
        const text = line.slice(at, at + CHUNK_CHARS);
        if (text.trim()) chunks.push({ line: here, text });
      }
      continue;
    }
    lines.push(line);
    size += line.length + 1;
  }
  flush(all.length + 1);

  if (chunks.length === 0) return {};
  return chunks.length > limit
    ? { textChunks: chunks.slice(0, limit), textCutShort: true }
    : { textChunks: chunks };
}

/** Whether a text file with this many passages may go on past them. */
export function mayBeCutShort(filePath: string, chunks: number): boolean {
  return chunks >= (DATA_FILE.test(filePath) ? MAX_DATA_CHUNKS : MAX_CHUNKS);
}

/** The few lines of a passage that best match the question, with their line number. */
export function excerpt(chunk: TextChunk, score: (text: string) => number): TextChunk {
  const lines = chunk.text.split('\n');
  let best = { line: chunk.line, text: '', value: -1 };
  lines.forEach((first, i) => {
    if (!first.trim()) return;
    let text = first;
    for (let j = i + 1; j < lines.length && j - i < EXCERPT_LINES; j++) {
      if (text.length + lines[j].length >= EXCERPT_CHARS) break;
      text += `\n${lines[j]}`;
    }
    const value = score(text);
    if (value > best.value) best = { line: chunk.line + i, text: text.trimEnd(), value };
  });
  if (best.text.length <= EXCERPT_CHARS) return { line: best.line, text: best.text };

  // One long line: show the part that matches.
  let part = '';
  let top = -1;
  for (let at = 0; at < best.text.length; at += EXCERPT_CHARS / 2) {
    const piece = best.text.slice(at, at + EXCERPT_CHARS);
    const value = score(piece);
    if (value > top) [top, part] = [value, piece];
  }
  return { line: best.line, text: part };
}
