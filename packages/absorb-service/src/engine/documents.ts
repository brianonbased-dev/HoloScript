/**
 * Reads the text of Word and PDF files, so a question can be answered from them too.
 *
 * Written here instead of borrowed: the local door carries no document library. It reads the
 * text people typed. A scan is a picture of text and gives none, and neither does a locked file;
 * both count as unread, and replies say so (see `isDocument`).
 */
import * as fs from 'fs';
import * as zlib from 'zlib';

/** Pictures make these big, so they get more room than a text file; their text does not. */
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
/** Long laws and manuals run past a million characters; a code file that big is made by a machine. */
const MAX_PROSE = 5 * 1024 * 1024;
const PROSE = /\.(?:md|mdx|markdown|txt|text|rst|adoc|org)$/i;
/** From here up a limit is the usual one; a lower one was asked for and holds for every text. */
const USUAL_LIMIT = 1024 * 1024;
/** What one packed part may unfold to: a small file can be made to fill the memory. */
const MAX_PART_BYTES = 64 * 1024 * 1024;
const READ_HERE = /\.(?:docx|docm|pdf)$/i;
/** Holds words, though not as plain text. */
const DOCUMENT = /\.(?:docx|docm|pdf|doc|odt|xlsx?|ods|pptx?|odp|epub)$/i;

/** Whether a file is a document: when it gave no text, nobody knows what it says. */
export function isDocument(file: string): boolean {
  return DOCUMENT.test(file);
}

/**
 * The scanner's size limit, with more room for long texts and for files that are mostly pictures. Give it the size on
 * disk, or the length of the text read: never its size as UTF-8. That can be three times the size
 * on disk, and a file that is chosen to be read and then dropped makes the project look unread.
 */
export function isTooBig(file: string, size: number, limit: number): boolean {
  const room = READ_HERE.test(file)
    ? MAX_DOCUMENT_BYTES
    : PROSE.test(file) && limit >= USUAL_LIMIT
      ? MAX_PROSE
      : 0;
  return size > Math.max(limit, room);
}

/** A file's text. A document that cannot be read gives none. */
export async function readText(file: string): Promise<string> {
  if (!READ_HERE.test(file)) {
    const text = await fs.promises.readFile(file, 'utf-8');
    return isDocument(file) && text.includes('\0') ? '' : text;
  }
  const bytes = await fs.promises.readFile(file);
  try {
    const text = /\.pdf$/i.test(file) ? pdfText(bytes) : wordText(bytes);
    return text.slice(0, MAX_PROSE);
  } catch {
    return '';
  }
}

// ── Word: a zip of XML ───────────────────────────────────────────────────────

function zipPart(zip: Buffer, name: string): string {
  const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0) return '';
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const nameSize = zip.readUInt16LE(at + 28);
    if (zip.toString('utf-8', at + 46, at + 46 + nameSize) === name) {
      const head = zip.readUInt32LE(at + 42);
      const from = head + 30 + zip.readUInt16LE(head + 26) + zip.readUInt16LE(head + 28);
      const packed = zip.subarray(from, from + zip.readUInt32LE(at + 20));
      return zip.readUInt16LE(at + 10) === 0
        ? packed.toString('utf-8')
        : zlib.inflateRawSync(packed, { maxOutputLength: MAX_PART_BYTES }).toString('utf-8');
    }
    at += 46 + nameSize + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return '';
}

const XML_NAMES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function plain(xml: string): string {
  return xml.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    name ? (XML_NAMES[name] ?? all) : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))
  );
}

/** Headings are marked as in markdown, so a section can be told from the next. */
const heading = (level: number): string => `${'#'.repeat(Math.min(level, 6))} `;

const HEADING_ID = /^Heading([1-6])$/;

/** Which styles are headings, and how deep: their ids differ by language, their level does not. */
function headingStyles(zip: Buffer): Map<string, number> {
  const levels = new Map([['Title', 1]]);
  for (const [, id, style] of zipPart(zip, 'word/styles.xml').matchAll(
    /<w:style\s[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g
  )) {
    const level = /<w:outlineLvl w:val="([0-5])"/.exec(style)?.[1];
    if (level) levels.set(id, Number(level) + 1);
  }
  return levels;
}

/** One line per paragraph, and one per table row, so a price stays beside what it is for. */
function wordText(zip: Buffer): string {
  const styles = headingStyles(zip);
  const parts = ['document', 'footnotes', 'endnotes'].map((one) => zipPart(zip, `word/${one}.xml`));
  return parts
    .map((xml) => {
      let text = '';
      let cells = 0;
      const tag =
        /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<(\/?)w:(p|tc|tr|tab|br|cr)(?:\s[^>]*)?>|<w:pStyle w:val="([^"]+)"/g;
      for (const [, words, closes, name, style] of xml.matchAll(tag)) {
        if (words !== undefined) text += plain(words);
        else if (style !== undefined) {
          const level = cells > 0 ? undefined : (styles.get(style) ?? HEADING_ID.exec(style)?.[1]);
          if (level) text += heading(Number(level));
        } else if (name === 'tc') {
          cells += closes ? -1 : 1;
          if (closes) text = `${text.trimEnd()} | `;
        } else if (name === 'tr') text = closes ? `${text.replace(/[\s|]+$/, '')}\n` : text;
        else if (name === 'p') text += closes ? (cells > 0 ? ' ' : '\n') : '';
        else text += name === 'tab' ? '\t' : cells > 0 ? ' ' : '\n';
      }
      return text.trim();
    })
    .filter(Boolean)
    .join('\n\n');
}

// ── PDF: numbered objects, whose packed streams say where to draw which glyphs ───────────────

interface Ref {
  ref: number;
}
interface Name {
  name: string;
}
type Dict = Map<string, Value>;
type Value = number | string | Name | Ref | Dict | Value[] | null;
interface PdfObject {
  value: Value;
  /** Still packed. */
  stream?: Buffer;
}
/** Turns the bytes of a drawn string into text. */
type Font = (bytes: string) => string;

const isDict = (value: Value | undefined): value is Dict => value instanceof Map;
const isRef = (value: Value | undefined): value is Ref =>
  typeof value === 'object' && value !== null && 'ref' in value;
const nameOf = (value: Value | undefined): string =>
  typeof value === 'object' && value !== null && 'name' in value ? value.name : '';

const SPACE = /[\0\t\n\f\r ]/;
const WORD_END = /[\0\t\n\f\r ()<>[\]{}/%]/;
const ESCAPED: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

/** Reads values off a stretch of PDF, and in a page's drawing the operators between them. */
class Reader {
  constructor(
    readonly text: string,
    public at = 0
  ) {}

  /** The next value, or `{ op }` for a bare word; undefined at the end. */
  next(): Value | { op: string } | undefined {
    const { text } = this;
    for (;;) {
      while (this.at < text.length && SPACE.test(text[this.at])) this.at++;
      if (text[this.at] !== '%') break;
      while (this.at < text.length && !/[\r\n]/.test(text[this.at])) this.at++;
    }
    if (this.at >= text.length) return undefined;
    const first = text[this.at];
    if (first === '(') return this.string();
    if (first === '/') {
      this.at++;
      const name = this.word().replace(/#([\da-f]{2})/gi, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
      );
      return { name };
    }
    if (text.startsWith('<<', this.at)) return this.dict();
    if (first === '<') {
      const end = text.indexOf('>', this.at);
      const hex = text.slice(this.at + 1, end < 0 ? undefined : end).replace(/[^\da-f]/gi, '');
      this.at = end < 0 ? text.length : end + 1;
      return (hex.length % 2 ? `${hex}0` : hex).replace(/../g, (two) =>
        String.fromCharCode(parseInt(two, 16))
      );
    }
    if (first === '[') {
      this.at++;
      const list: Value[] = [];
      for (;;) {
        const one = this.next();
        if (one === undefined || isOp(one)) {
          if (one === undefined || one.op === ']') return list;
        } else list.push(one);
      }
    }
    if (WORD_END.test(first)) {
      this.at += text.startsWith('>>', this.at) ? 2 : 1;
      return { op: first };
    }
    const ref = /^(\d+)\s+\d+\s+R(?![^\0\t\n\f\r ()<>[\]{}/%])/.exec(
      text.slice(this.at, this.at + 24)
    );
    if (ref) {
      this.at += ref[0].length;
      return { ref: Number(ref[1]) };
    }
    const word = this.word();
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(word)) return Number(word);
    return word === 'null' ? null : { op: word };
  }

  private word(): string {
    const from = this.at;
    while (this.at < this.text.length && !WORD_END.test(this.text[this.at])) this.at++;
    return this.text.slice(from, this.at);
  }

  private dict(): Dict {
    this.at += 2;
    const dict: Dict = new Map();
    for (;;) {
      const key = this.next();
      if (key === undefined || (isOp(key) && key.op === '>')) return dict;
      const value = this.next();
      if (value === undefined || (isOp(value) && value.op === '>')) return dict;
      if (!isOp(key) && nameOf(key)) dict.set(nameOf(key), isOp(value) ? value.op : value);
    }
  }

  private string(): string {
    let out = '';
    let depth = 0;
    for (; this.at < this.text.length; this.at++) {
      const one = this.text[this.at];
      if (one === '\\') {
        const octal = /^[0-7]{1,3}/.exec(this.text.slice(this.at + 1, this.at + 4));
        const next = this.text[this.at + 1];
        if (octal) out += String.fromCharCode(parseInt(octal[0], 8) & 255);
        else if (next === '\r' && this.text[this.at + 2] === '\n') this.at++;
        else if (next !== '\n' && next !== '\r') out += ESCAPED[next] ?? next;
        this.at += octal ? octal[0].length : 1;
      } else if (one === '(' && depth++ === 0) continue;
      else if (one === ')' && --depth === 0) {
        this.at++;
        break;
      } else out += one;
    }
    return out;
  }
}

function isOp(value: Value | { op: string } | undefined): value is { op: string } {
  return typeof value === 'object' && value !== null && 'op' in value;
}

class Pdf {
  private readonly objects = new Map<number, PdfObject>();
  readonly locked: boolean;

  constructor(private readonly bytes: Buffer) {
    const text = bytes.toString('latin1');
    this.locked = /\/Encrypt\s+\d+\s+\d+\s+R/.test(text);
    if (this.locked) return;
    // Found by looking, not by the file's own table, which is often broken. A later copy wins.
    for (const found of text.matchAll(/(?:^|[\s>])(\d+)\s+\d+\s+obj\b/g)) {
      const reader = new Reader(text, found.index + found[0].length);
      const value = reader.next();
      if (value === undefined || isOp(value)) continue;
      const start = /^\s*stream(?:\r\n|\n|\r)/.exec(text.slice(reader.at, reader.at + 40));
      const from = reader.at + (start?.[0].length ?? 0);
      this.objects.set(Number(found[1]), {
        value,
        ...(start && isDict(value) && { stream: this.packed(text, value, from) }),
      });
    }
    for (const { value, stream } of [...this.objects.values()]) {
      if (!stream || !isDict(value) || nameOf(value.get('Type')) !== 'ObjStm') continue;
      const inside = this.unpack({ value, stream });
      const first = Number(this.get(value.get('First')));
      const numbers = inside.slice(0, first).trim().split(/\s+/).map(Number);
      for (let i = 0; i + 1 < numbers.length; i += 2) {
        const one = new Reader(inside, first + numbers[i + 1]).next();
        if (one !== undefined && !isOp(one)) this.objects.set(numbers[i], { value: one });
      }
    }
  }

  private packed(text: string, dict: Dict, from: number): Buffer {
    const size = dict.get('Length');
    const told = typeof size === 'number' ? from + size : -1;
    const fits = told >= from && /^\s*endstream/.test(text.slice(told, told + 20));
    const end = fits ? told : text.indexOf('endstream', from);
    return this.bytes.subarray(from, end < 0 ? undefined : end);
  }

  get(value: Value | undefined): Value | undefined {
    for (let hops = 0; isRef(value) && hops < 10; hops++)
      value = this.objects.get(value.ref)?.value;
    return value;
  }

  dict(value: Value | undefined): Dict {
    const found = this.get(value);
    return isDict(found) ? found : new Map();
  }

  list(value: Value | undefined): Value[] {
    const found = this.get(value);
    return Array.isArray(found) ? found : found === undefined || found === null ? [] : [found];
  }

  /** A stream's own content; empty when it is packed in a way not read here, as pictures are. */
  stream(value: Value | undefined): string {
    const found = isRef(value) ? this.objects.get(value.ref) : undefined;
    return found?.stream ? this.unpack(found) : '';
  }

  private unpack({ value, stream }: PdfObject): string {
    if (!stream || !isDict(value)) return '';
    let data = stream;
    for (const filter of this.list(value.get('Filter')).map(nameOf)) {
      if (filter === 'FlateDecode' || filter === 'Fl') {
        // Sync flush: a stream cut short still gives what it holds.
        const finishFlush = zlib.constants.Z_SYNC_FLUSH;
        data = zlib.inflateSync(data, { finishFlush, maxOutputLength: MAX_PART_BYTES });
      } else if (filter === 'ASCII85Decode' || filter === 'A85') data = ascii85(data);
      else return '';
    }
    return data.toString('latin1');
  }

  pages(): Dict[] {
    const all = [...this.objects.values()].map(({ value }) => value).filter(isDict);
    const top = all.filter((one) => nameOf(one.get('Type')) === 'Catalog').pop();
    const pages: Dict[] = [];
    const seen = new Set<Dict>();
    const visit = (page: Dict, from: Dict): void => {
      if (seen.has(page)) return;
      seen.add(page);
      const own: Dict = new Map(page);
      if (!own.has('Resources') && from.has('Resources'))
        own.set('Resources', from.get('Resources') ?? null);
      const kids = this.list(page.get('Kids'));
      if (kids.length === 0 && page.has('Contents')) pages.push(own);
      for (const kid of kids) visit(this.dict(kid), own);
    };
    if (top) visit(this.dict(top.get('Pages')), new Map());
    return pages;
  }
}

function ascii85(data: Buffer): Buffer {
  const out: number[] = [];
  let group: number[] = [];
  const flush = (): void => {
    const size = group.length;
    if (size < 2) return;
    while (group.length < 5) group.push(84);
    const number = group.reduce((sum, digit) => sum * 85 + digit, 0);
    for (let i = 0; i < size - 1; i++) out.push(Math.floor(number / 256 ** (3 - i)) & 255);
    group = [];
  };
  for (const byte of data) {
    if (byte === 126) break;
    if (byte === 122 && group.length === 0) out.push(0, 0, 0, 0);
    else if (byte >= 33 && byte <= 117 && group.push(byte - 33) === 5) flush();
  }
  flush();
  return Buffer.from(out);
}

const utf16 = (bytes: string): string => {
  let text = '';
  for (let i = 0; i + 1 < bytes.length; i += 2)
    text += String.fromCharCode(bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1));
  return text;
};
const numberOf = (bytes: string): number =>
  [...bytes].reduce((sum, one) => sum * 256 + one.charCodeAt(0), 0);

/** The file's own table from glyph numbers to letters. */
function unicodeTable(cmap: string): { map: Map<string, string>; sizes: number[] } {
  const map = new Map<string, string>();
  const sizes = new Set<number>();
  const reader = new Reader(cmap);
  let held: Value[] = [];
  const key = (code: number, size: number): string => `${size} ${code}`;
  for (let one = reader.next(); one !== undefined; one = reader.next()) {
    if (!isOp(one)) {
      held.push(one);
      continue;
    }
    if (one.op === 'endcodespacerange')
      for (const code of held) if (typeof code === 'string') sizes.add(code.length);
    if (one.op === 'endbfchar')
      for (let i = 0; i + 1 < held.length; i += 2) {
        const [code, to] = [held[i], held[i + 1]];
        if (typeof code === 'string' && typeof to === 'string')
          map.set(key(numberOf(code), code.length), utf16(to));
      }
    if (one.op === 'endbfrange')
      for (let i = 0; i + 2 < held.length; i += 3) {
        const [from, to, first] = [held[i], held[i + 1], held[i + 2]];
        if (typeof from !== 'string' || typeof to !== 'string') continue;
        const start = numberOf(from);
        for (let n = 0; n <= Math.min(numberOf(to) - start, 65535); n++) {
          const text = Array.isArray(first) ? first[n] : first;
          if (typeof text !== 'string') continue;
          const base = utf16(text);
          const last = base.charCodeAt(base.length - 1) + (Array.isArray(first) ? 0 : n);
          map.set(
            key(start + n, from.length),
            base.slice(0, -1) + String.fromCharCode(Number.isNaN(last) ? 0 : last)
          );
        }
      }
    held = [];
  }
  return { map, sizes: [...sizes].sort() };
}

/** The glyph names of letters that are not their own name. */
const GLYPHS: Record<string, string> = {
  ...{ space: ' ', period: '.', comma: ',', colon: ':', semicolon: ';', hyphen: '-', minus: '-' },
  ...{ endash: '–', emdash: '—', quoteright: '’', quoteleft: '‘', quotedblleft: '“' },
  ...{ quotedblright: '”', quotesingle: "'", quotedbl: '"', parenleft: '(', parenright: ')' },
  ...{ bracketleft: '[', bracketright: ']', braceleft: '{', braceright: '}', slash: '/' },
  ...{ backslash: '\\', bar: '|', underscore: '_', asterisk: '*', plus: '+', equal: '=' },
  ...{ less: '<', greater: '>', question: '?', exclam: '!', numbersign: '#', dollar: '$' },
  ...{ percent: '%', ampersand: '&', at: '@', asciitilde: '~', asciicircum: '^', grave: '`' },
  ...{ zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7' },
  ...{ eight: '8', nine: '9', ff: 'ff', fi: 'fi', fl: 'fl', ffi: 'ffi', ffl: 'ffl' },
  ...{ bullet: '•', Euro: '€', sterling: '£', degree: '°', section: '§', eacute: 'é' },
};

function fontOf(pdf: Pdf, font: Dict): Font {
  const { map, sizes } = unicodeTable(pdf.stream(font.get('ToUnicode')));
  const wide = nameOf(font.get('Subtype')) === 'Type0';
  const names = new Map<number, string>();
  let code = 0;
  for (const one of pdf.list(pdf.dict(font.get('Encoding')).get('Differences'))) {
    if (typeof one === 'number') code = one;
    else names.set(code++, nameOf(one));
  }
  const usual = new TextDecoder('windows-1252');
  const letter = (n: number): string => {
    const name = names.get(n);
    if (name === undefined) return usual.decode(Uint8Array.of(n));
    const hex = /^(?:uni|u)([\dA-F]{4,6})$/.exec(name);
    if (hex) return String.fromCodePoint(parseInt(hex[1], 16));
    return GLYPHS[name] ?? (name.length === 1 ? name : '');
  };
  return (bytes) => {
    let text = '';
    for (let at = 0; at < bytes.length;) {
      const size = wide ? 2 : 1;
      const fits = [...(sizes.length > 0 ? sizes : []), size].find((n) =>
        map.has(`${n} ${numberOf(bytes.slice(at, at + n))}`)
      );
      const step = fits ?? size;
      const number = numberOf(bytes.slice(at, at + step));
      // A numbered glyph with no table is a shape nobody named: better nothing than a wrong letter.
      text += map.get(`${step} ${number}`) ?? (wide ? '' : letter(number));
      at += step;
    }
    return text;
  };
}

/** A gap this wide, in thousandths of the letter size, is a space nobody typed. */
const WORD_GAP = 150;
const MAX_NESTING = 5;

function drawnText(
  pdf: Pdf,
  code: string,
  resources: Dict,
  fonts: Map<Dict, Font>,
  depth = 0
): string {
  const reader = new Reader(code);
  const own = pdf.dict(resources.get('Font'));
  let font: Font = (bytes) => bytes;
  let held: Value[] = [];
  let text = '';
  let [size, scale, y, leading, seen] = [1, 1, 0, 0, Number.NaN];
  let moved = false;
  const show = (bytes: string): void => {
    const letters = font(bytes);
    if (!letters) return;
    // Raised and lowered letters stay on their line.
    if (!(Math.abs(y - seen) <= 0.5 * Math.abs(size * scale)))
      text = `${text.trimEnd()}\n${SIZE}${Math.abs(size * scale).toFixed(1)}${SIZE}`;
    else if (moved && !/\s$/.test(text) && !/^\s/.test(letters)) text += ' ';
    [seen, moved] = [y, false];
    text += letters;
  };
  const move = (down: number): void => {
    y += down * scale;
    moved = true;
  };
  const number = (from: number): number => {
    const one = held[held.length + from];
    return typeof one === 'number' ? one : 0;
  };
  for (let one = reader.next(); one !== undefined; one = reader.next()) {
    if (!isOp(one)) {
      held.push(one);
      continue;
    }
    const last = held[held.length - 1];
    switch (one.op) {
      case 'BT':
        [scale, y, moved] = [1, 0, true];
        break;
      case 'Tf': {
        const named = pdf.dict(own.get(nameOf(held[held.length - 2])));
        const known = fonts.get(named) ?? fontOf(pdf, named);
        fonts.set(named, known);
        [font, size] = [known, number(-1) || 1];
        break;
      }
      case 'TL':
        leading = number(-1);
        break;
      case 'Tm':
        [scale, y, moved] = [number(-3) || number(-5) || 1, number(-1), true];
        break;
      case 'TD':
        leading = -number(-1);
        move(number(-1));
        break;
      case 'Td':
        move(number(-1));
        break;
      case 'T*':
        move(-leading);
        break;
      case "'":
      case '"':
        move(-leading);
        if (typeof last === 'string') show(last);
        break;
      case 'Tj':
        if (typeof last === 'string') show(last);
        break;
      case 'TJ':
        for (const part of Array.isArray(last) ? last : []) {
          if (typeof part === 'string') show(part);
          else if (typeof part === 'number' && part < -WORD_GAP) moved = true;
        }
        break;
      case 'Do': {
        const form = pdf.dict(resources.get('XObject')).get(nameOf(last));
        const inner = pdf.dict(form);
        if (nameOf(inner.get('Subtype')) !== 'Form' || depth >= MAX_NESTING) break;
        const its = inner.has('Resources') ? pdf.dict(inner.get('Resources')) : resources;
        text += `\n${drawnText(pdf, pdf.stream(form), its, fonts, depth + 1)}\n`;
        break;
      }
      case 'ID': {
        // A small picture drawn in place: its bytes are not drawing.
        const end = /[\s]EI(?=[\s]|$)/g;
        end.lastIndex = reader.at;
        reader.at = end.exec(code) ? end.lastIndex : code.length;
      }
    }
    held = [];
  }
  return text;
}

/** Stands around the size of a line's first letter until the headings are known. */
const SIZE = '\x01';
const SIZED = new RegExp(`^${SIZE}([\\d.]+)${SIZE}\\s*(.*)$`);
/** Letters this much larger than most, in a line this short, make a heading. */
const LARGER = 1.12;
const HEADING_CHARS = 120;

function markHeadings(text: string): string {
  const lines = text.split('\n').map((line) => SIZED.exec(line) ?? ['', '', line]);
  const letters = new Map<number, number>();
  for (const [, size, words] of lines)
    if (size) letters.set(Number(size), (letters.get(Number(size)) ?? 0) + words.length);
  const [usual = 0] = [...letters].sort((a, b) => b[1] - a[1])[0] ?? [];
  const isHeading = (size: string, words: string): boolean =>
    Number(size) > usual * LARGER && words.length < HEADING_CHARS && /\p{L}/u.test(words);
  const sizes = [
    ...new Set(lines.filter(([, size, words]) => isHeading(size, words)).map(([, size]) => size)),
  ].sort((a, b) => Number(b) - Number(a));
  return lines
    .map(([, size, words]) =>
      isHeading(size, words) ? heading(sizes.indexOf(size) + 1) + words : words
    )
    .join('\n');
}

/** Each page's lines, a blank line between pages. */
function pdfText(bytes: Buffer): string {
  const pdf = new Pdf(bytes);
  if (pdf.locked) return '';
  const fonts = new Map<Dict, Font>();
  let text = '';
  for (const page of pdf.pages()) {
    const code = pdf.list(page.get('Contents')).map((one) => pdf.stream(one));
    // Contents that is one stream resolves to its dictionary, so ask for the stream itself.
    const drawing = code.some(Boolean) ? code.join('\n') : pdf.stream(page.get('Contents'));
    const drawn = drawnText(pdf, drawing, pdf.dict(page.get('Resources')), fonts);
    const lines = drawn.split('\n').map((line) => line.replace(/[^\S\n]+/g, ' ').trim());
    const filled = lines.filter((line) => line && SIZED.exec(line)?.[2] !== '');
    text += `${filled.join('\n')}\n\n`;
    if (text.length > MAX_PROSE) break;
  }
  return markHeadings(text.trim());
}
