/**
 * Shows the lines of a file that answer a question.
 *
 * Code is indexed by its symbols, not its full text: the text of a large project
 * would not fit in a saved graph. So the lines are read from the file when a
 * question finds it. They are masked like every other read, and they are the
 * lines as they stand now, not as they stood when the project was absorbed.
 */
import * as fs from 'fs';
import * as path from 'path';
import { isTooBig, readText } from './documents';
import { scoreLines } from './HybridRetrieval';
import { maskSecrets } from './secret-guard';
import type { TextChunk } from './types';

/** The scanner's own limit: a bigger file was never indexed. */
const MAX_BYTES = 1024 * 1024;
const MAX_LINE_CHARS = 160;
/** What a match one line away counts; two lines away, that share of it again. */
const NEIGHBOUR_SHARE = 0.7;

/** Up to `max` blocks of lines, best first; empty when nothing matches or the file cannot be read. */
export async function matchingLines(
  rootDir: string,
  file: string,
  query: string,
  max = 4
): Promise<TextChunk[]> {
  const lines = await readProjectLines(rootDir, file);
  return bestBlocks(lines, scoreLines(query, lines, file), max);
}

interface KeptFile {
  /** Changes whenever the file is written, even when its size and date are put back. */
  stamp: string;
  lines: string[];
  chars: number;
}

/** Files read for earlier questions, least recently used first; only masked text is kept. */
const kept = new Map<string, KeptFile>();
let keptChars = 0;
/** About one large project's worth of files that questions really open. */
const MAX_KEPT_CHARS = 8 * 1024 * 1024;

/**
 * The file's lines with keys masked; none when it is gone, too big, or outside the project.
 * An unchanged file gives the same array again, so callers can keep what they made of it.
 */
export async function readProjectLines(rootDir: string, file: string): Promise<readonly string[]> {
  try {
    const root = await realRoot(rootDir);
    const target = await fs.promises.realpath(path.resolve(root, file));
    if (!target.startsWith(root + path.sep)) return [];
    const { size, mtimeNs, ctimeNs, ino } = await fs.promises.stat(target, { bigint: true });
    if (isTooBig(target, Number(size), MAX_BYTES)) return [];
    const stamp = `${size} ${mtimeNs} ${ctimeNs} ${ino}`;
    const before = kept.get(target);
    if (before?.stamp === stamp) {
      kept.delete(target);
      kept.set(target, before);
      return before.lines;
    }
    const { content } = maskSecrets(await readText(target));
    const lines = content.split(/\r?\n/);
    keep(target, { stamp, lines, chars: content.length });
    return lines;
  } catch {
    return [];
  }
}

const askedNow = new Map<string, Promise<string>>();
/** The files of one question are read at the same time, so they share one look at the folder. */
function realRoot(rootDir: string): Promise<string> {
  let root = askedNow.get(rootDir);
  if (!root) {
    root = fs.promises.realpath(rootDir).finally(() => askedNow.delete(rootDir));
    askedNow.set(rootDir, root);
  }
  return root;
}

function keep(target: string, file: KeptFile): void {
  keptChars += file.chars - (kept.get(target)?.chars ?? 0);
  kept.delete(target);
  kept.set(target, file);
  for (const [oldest, { chars }] of kept) {
    if (keptChars <= MAX_KEPT_CHARS) return;
    kept.delete(oldest);
    keptChars -= chars;
  }
}

/**
 * An answer often stands a line away from the words that lead to it, so a line also
 * counts what its neighbours match, and is shown with the line before and after.
 */
function bestBlocks(lines: readonly string[], scores: number[], max: number): TextChunk[] {
  const near = (i: number, away: number): number =>
    NEIGHBOUR_SHARE ** away * Math.max(scores[i - away] ?? 0, scores[i + away] ?? 0);
  const ranked = lines
    .map((line, i) => ({
      i,
      value: /[a-z0-9]/i.test(line) ? scores[i] + near(i, 1) + near(i, 2) : 0,
    }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value || a.i - b.i);
  const shown = new Set<number>();
  const blocks: TextChunk[] = [];
  for (const { i } of ranked) {
    if (blocks.length >= max) break;
    if (shown.has(i)) continue;
    const fits = (at: number): boolean =>
      !shown.has(at) && Boolean(lines[at]?.trim()) && lines[at].trim().length <= MAX_LINE_CHARS;
    const from = fits(i) && fits(i - 1) ? i - 1 : i;
    const to = fits(i) && fits(i + 1) ? i + 1 : i;
    for (let at = from; at <= to; at++) shown.add(at);
    const text = lines.slice(from, to + 1).map((line) => line.trim().slice(0, MAX_LINE_CHARS));
    blocks.push({ line: from + 1, text: text.join('\n') });
  }
  return blocks;
}
