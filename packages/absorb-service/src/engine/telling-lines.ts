/**
 * Cuts files into the pieces a question is compared with: passages of lines, and single
 * lines that tell something by themselves.
 */
import * as path from 'path';
import type { TextChunk } from './types';

export interface Place extends TextChunk {
  file: string;
  /** How well it fits the question: closeness in meaning plus shared words. */
  value: number;
}

export const BLOCK_LINES = 16;
/** Blocks overlap, so an answer is not cut in half. */
const BLOCK_STEP = 12;
const MAX_BLOCK_CHARS = 1200;
export const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php|cs|kt|swift)$/;

export const isTest = (file: string): boolean =>
  /(^|[/_.-])(tests?|spec|__tests__)([/_.-]|$)/i.test(file);

/** A name next to a plain value: `POOL_SIZE = 10`, `"MAX_PARTS": 1_000`, `set('etag', 'weak')`. */
const SETTING =
  /[\w$\])'"][^=!<>]*?(?:[=:,]|\?\?|\|\||\breturn)\s*(?:[-+]?\d|["'`]|true\b|false\b|none\b|null\b|[[({]\s*["'`\d]|timedelta\b)/i;
const SCOPE =
  /^\s{0,4}(?:(?:export|default|async|public|private|static)\s+)*(?:def|class|function|const|interface)\s+(\w+)/;
const DEFINES =
  /^\s*(?:(?:export|default|async|public|private|protected|static|abstract|pub|final)\s+)*(?:def|class|function\*?|func|fn|interface|type|struct|enum|trait|const|let|var)\s+([a-z_$][\w$]*)/i;
const SETS_CONSTANT = /^([A-Z][A-Z\d_]{3,})\s*[:=]/;
/** The name a line of code defines, if it does. */
export function definedName(file: string, line: string): string | undefined {
  if (!CODE_FILE.test(file)) return undefined;
  return (DEFINES.exec(line) ?? SETS_CONSTANT.exec(line))?.[1];
}

/** What happens when something is wrong; the condition stands above it and the message below. */
const TROUBLE = /\b(?:raise|throw|warnings\.warn|console\.(?:warn|error))\b/;
const TROUBLE_ABOVE = 2;
const TROUBLE_BELOW = 3;
const MAX_SAID_CHARS = 400;
const COMMENT = /^\s*(?:#|\/\/|\*|\/\*)/;

interface TellingLine extends TextChunk {
  file: string;
  /** The line in everyday words, with where it stands: what a search compares. */
  says: string;
}

/** Lines that give a name a plain value or raise an error, tests left out. On their own they are findable; inside a block they drown. */
export function tellingLines(file: string, lines: readonly string[]): TellingLine[] {
  if (!CODE_FILE.test(file) || isTest(file)) return [];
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

/** Passages of a file; each starts before the last one ends. */
export function cutBlocks(
  file: string,
  lines: readonly string[]
): Array<TextChunk & { file: string }> {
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
