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
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php|cs|kt|swift)$/;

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

/** Written for people to read, in paragraphs, which can be one very long line each. */
const PROSE = /(?:\.(?:md|mdx|markdown|txt|text|rst|adoc|org|docx?|pdf|rtf|odt)|(?:^|\/)[A-Z]+)$/;
/** Share of the files found that may be code before the question is taken to be about code. */
const SOME_CODE = 0.25;
/** Whether a question landed in a folder of documents; a manual beside code is read as code is. */
export function areTexts(files: string[]): boolean {
  const code = files.filter((file) => CODE_FILE.test(file)).length;
  const texts = files.filter((file) => PROSE.test(file)).length;
  return texts > 0 && code <= texts * SOME_CODE;
}

const HEADING = /^(#{1,6})\s+(\S.*)/;
/** A longer section is cut where a paragraph ends, or else where a line does. */
const SECTION_CHARS = 1200;

/** Sections of a text, whole and without overlap, each with the headings it stands under. */
function cutSections(
  file: string,
  lines: readonly string[]
): Array<TextChunk & { file: string; under: string }> {
  const found: Array<TextChunk & { file: string; under: string }> = [];
  let above: Array<{ level: number; title: string }> = [];
  let inCode = false;
  let from = 0;
  let size = 0;
  /** Where the last paragraph of this piece ended. */
  let pause = 0;
  const end = (to: number): void => {
    let [first, last] = [from, to];
    while (first < last && !lines[first].trim()) first++;
    while (last > first && !lines[last - 1].trim()) last--;
    const under = above.map(({ title }) => title).join(' ');
    if (last > first)
      found.push({ file, line: first + 1, text: lines.slice(first, last).join('\n'), under });
    from = to;
  };
  lines.forEach((line, i) => {
    if (/^\s*(?:```|~~~)/.test(line)) inCode = !inCode;
    const heading = inCode ? null : HEADING.exec(line);
    if (heading) {
      // A heading with nothing under it yet stays with the one that follows.
      if (lines.slice(from, i).some((one) => one.trim() && !HEADING.test(one))) {
        end(i);
        size = 0;
      }
      const [, { length: level }, title] = heading;
      above = [...above.filter((one) => one.level < level), { level, title }];
    } else if (size > 0 && size + line.length > SECTION_CHARS) {
      const at = pause > from ? pause : i;
      end(at);
      size = lines.slice(at, i).join('').length;
    }
    // A heading is not left behind without its text.
    if (!line.trim() && !HEADING.test(lines[i - 1] ?? '')) pause = i;
    size += line.length;
  });
  end(lines.length);
  return found;
}

/** Passages of a file; those of code each start before the last one ends. */
export function cutBlocks(
  file: string,
  lines: readonly string[],
  asText = false
): Array<TextChunk & { file: string; under?: string }> {
  if (asText && PROSE.test(file)) return cutSections(file, lines);
  const blocks: Array<TextChunk & { file: string }> = [];
  for (let at = 0; at < lines.length; at += BLOCK_STEP) {
    const whole = lines.slice(at, at + BLOCK_LINES).join('\n');
    const text = whole.slice(0, MAX_BLOCK_CHARS);
    if (text.trim()) blocks.push({ file, line: at + 1, text });
    // Long lines do not fit in a block: what it cuts off, and the next one does not hold, follows.
    const own = lines.slice(at, at + BLOCK_STEP).join('\n');
    for (let from = MAX_BLOCK_CHARS; from < own.length; from += MAX_BLOCK_CHARS) {
      const rest = own.slice(from, from + MAX_BLOCK_CHARS);
      const line = at + own.slice(0, from).split('\n').length;
      if (rest.trim()) blocks.push({ file, line, text: rest });
    }
  }
  return blocks;
}
