/**
 * Shows the lines of a code file that answer a question.
 *
 * Code is indexed by its symbols, not its full text: the text of a large project
 * would not fit in a saved graph. So the lines are read from the file when a
 * question finds it. They are masked like every other read, and they are the
 * lines as they stand now, not as they stood when the project was absorbed.
 */
import * as fs from 'fs';
import * as path from 'path';
import { scoreLines } from './HybridRetrieval';
import { maskSecrets } from './secret-guard';
import type { TextChunk } from './types';

/** The scanner's own limit: a bigger file was never indexed. */
const MAX_BYTES = 1024 * 1024;
const MAX_LINES = 3;
const MAX_LINE_CHARS = 160;

/** Best line first; empty when nothing matches, or the file is gone, too big, or outside the project. */
export async function matchingLines(
  rootDir: string,
  file: string,
  query: string,
  name: string
): Promise<TextChunk[]> {
  try {
    const root = await fs.promises.realpath(rootDir);
    const target = await fs.promises.realpath(path.resolve(root, file));
    if (!target.startsWith(root + path.sep)) return [];
    if ((await fs.promises.stat(target)).size > MAX_BYTES) return [];
    const { content } = maskSecrets(await fs.promises.readFile(target, 'utf-8'));
    const lines = content.split(/\r?\n/);
    const scores = scoreLines(query, lines, `${file} ${name}`);
    return scores
      .map((value, i) => ({ value, i }))
      .filter(({ value }) => value > 0)
      .sort((a, b) => b.value - a.value || a.i - b.i)
      .slice(0, MAX_LINES)
      .map(({ i }) => ({ line: i + 1, text: lines[i].trim().slice(0, MAX_LINE_CHARS) }));
  } catch {
    return [];
  }
}
