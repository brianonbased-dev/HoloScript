/** The files are built here, packed as real programs pack them, so no sample files are kept. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { isDocument, isTooBig, readText } from '../documents';

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holo-documents-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const read = (name: string, bytes: Buffer | string): Promise<string> => {
  fs.writeFileSync(path.join(dir, name), bytes);
  return readText(path.join(dir, name));
};

/** The reader finds parts by the list at the end. */
function zipOf(parts: Record<string, string>): Buffer {
  const [files, list]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(parts)) {
    const packed = zlib.deflateRawSync(text);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    files.push(head, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, ...list, end]);
}

const packed = (id: number, text: string, more = ''): Buffer => {
  const data = zlib.deflateSync(text);
  return Buffer.concat([
    Buffer.from(`${id} 0 obj\n<< ${more} /Filter /FlateDecode /Length ${data.length} >>\nstream\n`),
    data,
    Buffer.from('\nendstream\nendobj\n'),
  ]);
};
const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const pdf = (drawing: string, font = FONT, ...more: Buffer[]): Buffer =>
  Buffer.concat([
    Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
        '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n' +
        `3 0 obj\n<< /Type /Page /Contents 4 0 R >>\nendobj\n5 0 obj\n${font}\nendobj\n`
    ),
    packed(4, drawing),
    ...more,
  ]);

it('reads a Word file by paragraph, and a table by row', async () => {
  const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const cell = (...texts: string[]) => `<w:tc>${texts.map(p).join('')}</w:tc>`;
  const body =
    p('Rent &amp; pets') +
    '<w:p><w:r><w:t>A late </w:t></w:r><w:r><w:t>fee &#8212; 45</w:t></w:r></w:p>' +
    `<w:tbl><w:tr>${cell('Water')}${cell('Landlord', 'pays')}</w:tr><w:tr>${cell('Heat')}${cell('Tenant')}</w:tr></w:tbl>`;
  expect(await read('a.docx', zipOf({ 'word/document.xml': `<w:body>${body}</w:body>` }))).toBe(
    'Rent & pets\nA late fee — 45\nWater | Landlord pays\nHeat | Tenant'
  );
});

it('reads a PDF line by line, with the spaces a reader sees', async () => {
  const drawing =
    'BT /F1 12 Tf 72 700 Td (Late \\(fee\\)) Tj 0 -14 Td [(is) -300 (45 do) 20 (llars)] TJ ET ' +
    'BT /F1 12 Tf 1 0 0 1 72 600 Tm (Heating) Tj 1 0 0 1 300 600 Tm (Tenant) Tj ET';
  expect(await read('a.pdf', pdf(drawing))).toBe('Late (fee)\nis 45 dollars\nHeating Tenant');
});

it('reads a PDF whose letters are numbered and whose parts are packed together', async () => {
  const table =
    '1 begincodespacerange <0000> <FFFF> endcodespacerange ' +
    '1 beginbfchar <0003> <0020> endbfchar 1 beginbfrange <0010> <0012> <0061> endbfrange';
  const font = '<< /Type /Font /Subtype /Type0 /ToUnicode 6 0 R >>';
  const drawing = 'BT /F1 12 Tf 72 700 Td <00100011000300120099> Tj ET';
  // 0099 is in no table: it is left out, never guessed.
  expect(await read('b.pdf', pdf(drawing, font, packed(6, table)))).toBe('ab c');

  const inside = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] >>'];
  const page = `<< /Type /Page /Contents 4 0 R /Resources << /Font << /F1 ${FONT} >> >> >>`;
  const heads = `1 0 2 ${inside[0].length + 1} 3 ${inside.join(' ').length + 1} `;
  const together = packed(
    9,
    heads + [...inside, page].join(' '),
    `/Type /ObjStm /N 3 /First ${heads.length}`
  );
  const bytes = Buffer.concat([
    Buffer.from('%PDF-1.5\n'),
    together,
    packed(4, 'BT /F1 9 Tf (Inside) Tj ET'),
  ]);
  expect(await read('c.pdf', bytes)).toBe('Inside');
});

it('gives no text, and no error, for a scan, a locked file, a broken one or another kind', async () => {
  expect(await read('scan.pdf', pdf('q 600 0 0 800 0 0 cm /Im0 Do Q'))).toBe('');
  const locked = Buffer.concat([
    pdf('BT /F1 12 Tf (gibberish) Tj ET'),
    Buffer.from('trailer\n<< /Root 1 0 R /Encrypt 7 0 R >>'),
  ]);
  expect(await read('locked.pdf', locked)).toBe('');
  expect(await read('broken.docx', 'PK\x05\x06')).toBe('');
  expect(await read('empty.pdf', '')).toBe('');
  expect(await read('sheet.xlsx', zipOf({ 'xl/a.xml': 'x'.repeat(99) }))).toBe('');
  expect(await read('plain.txt', 'as it is')).toBe('as it is');
});

it('gives long texts more room than code, and documents more still, and does not unfold a trap', async () => {
  const mb = 1024 * 1024;
  expect(isTooBig('a.ts', 2 * mb, mb)).toBe(true);
  expect(isTooBig('a.json', 2 * mb, mb)).toBe(true);
  expect(isTooBig('a.md', 2 * mb, mb)).toBe(false);
  expect(isTooBig('a.TXT', 6 * mb, mb)).toBe(true);
  // A limit someone set lower is meant for every text.
  expect(isTooBig('a.md', 100, 64)).toBe(true);
  expect(isTooBig('a.pdf', 2 * mb, mb)).toBe(false);
  expect(isTooBig('a.PDF', 21 * mb, mb)).toBe(true);
  expect(isDocument('a.md')).toBe(false);
  expect(
    await read(
      'trap.docx',
      zipOf({ 'word/document.xml': `<w:p><w:t>Bait</w:t></w:p>${' '.repeat(65 * mb)}` })
    )
  ).toBe('');
});

it('marks headings in Word, whatever the language of their style, and in a PDF by their size', async () => {
  const p = (text: string, style = '') =>
    `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const word = zipOf({
    'word/document.xml': p('Lease', 'Title') + p('Haustiere', 'berschrift2') + p('Cats', 'Normal'),
    'word/styles.xml':
      '<w:style w:type="paragraph" w:styleId="berschrift2"><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>',
  });
  expect(await read('h.docx', word)).toBe('# Lease\n## Haustiere\nCats');

  const line = (size: number, y: number, text: string) =>
    `BT /F1 ${size} Tf 1 0 0 1 72 ${y} Tm (${text}) Tj ET `;
  const drawing =
    line(20, 700, 'Lease') +
    line(14, 660, 'Pets') +
    line(10, 640, 'Cats are fine.') +
    line(10, 620, 'Dogs need a yes first.');
  expect(await read('h.pdf', pdf(drawing))).toBe(
    '# Lease\n## Pets\nCats are fine.\nDogs need a yes first.'
  );
});
