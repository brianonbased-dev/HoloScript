import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodebaseGraph } from '../CodebaseGraph';
import { CodebaseScanner } from '../CodebaseScanner';
import { EmbeddingIndex } from '../EmbeddingIndex';
import { HoloEmbedProvider } from '../providers/HoloEmbedProvider';
import type { HybridSearchOptions } from '../SearchIndex';
import { chunkText, excerpt } from '../text-chunks';

const lineOf = (content: string, chunk: { line: number; text: string }) =>
  content
    .split('\n')
    .slice(chunk.line - 1)
    .join('\n')
    .startsWith(chunk.text);

describe('chunkText', () => {
  it('keeps every word and the right line numbers', () => {
    const content = Array.from({ length: 300 }, (_, i) =>
      i % 25 === 0 ? `## Part ${i}` : i % 7 === 0 ? '' : `word${i} is on this line`
    ).join('\n');
    const { textChunks = [], textCutShort } = chunkText(content, 'notes.md');
    expect(textCutShort).toBeUndefined();
    expect(textChunks.length).toBeGreaterThan(5);
    for (const chunk of textChunks) {
      expect(lineOf(content, chunk)).toBe(true);
      expect(chunk.text.length).toBeLessThanOrEqual(801);
    }
    const kept = textChunks.map((chunk) => chunk.text).join('\n');
    for (const word of content.match(/word\d+/g) ?? []) expect(kept).toContain(word);
  });

  it('splits one very long line and keeps its number', () => {
    const { textChunks = [] } = chunkText(`first\n${'abcdefghi '.repeat(300)}`, 'a.txt');
    expect(textChunks.slice(1).every((chunk) => chunk.line === 2)).toBe(true);
    expect(
      textChunks
        .slice(1)
        .map((chunk) => chunk.text)
        .join('').length
    ).toBeGreaterThan(2990);
  });

  it('says so when a data dump is cut short, and never cuts notes of that size', () => {
    const long = 'some words on a line\n'.repeat(5000);
    expect(chunkText(long, 'dump.jsonl').textCutShort).toBe(true);
    expect(chunkText(long, 'ledger.md').textCutShort).toBeUndefined();
    expect(chunkText(long, 'ledger.md').textChunks?.at(-1)?.line).toBeGreaterThan(4950);
    // A law of two megabytes is read to its last paragraph.
    const law = '## Section\n\n' + 'some words on a line\n'.repeat(25);
    const all = chunkText(law.repeat(4000) + '\n## The last one', 'law.md');
    expect(all.textCutShort).toBeUndefined();
    expect(all.textChunks?.at(-1)?.text).toContain('The last one');
  });

  it('gives nothing for empty and binary files', () => {
    expect(chunkText('\n \n', 'a.md')).toEqual({});
    expect(chunkText('PK\0\x01', 'a.dat')).toEqual({});
  });
});

describe('excerpt', () => {
  const has = (word: string) => (text: string) => (text.includes(word) ? 1 : 0);

  it('shows the matching lines, not the start of the passage', () => {
    const text = `${'filler line that is fairly long, to fill the space\n'.repeat(9)}the answer\nnext`;
    expect(excerpt({ line: 40, text }, has('answer')).text).toContain('the answer');
    expect(lineOf(`${'x\n'.repeat(39)}${text}`, excerpt({ line: 40, text }, has('answer')))).toBe(
      true
    );
  });

  it('crosses the blank line under a heading', () => {
    const score = has('Refunds');
    expect(excerpt({ line: 1, text: '# Refunds\n\nRefunds take nine days.' }, score)).toEqual({
      line: 1,
      text: '# Refunds\n\nRefunds take nine days.',
    });
  });

  it('shows the matching part of one long line', () => {
    const got = excerpt(
      { line: 7, text: `${'x'.repeat(500)} port 4710 ${'y'.repeat(200)}` },
      has('4710')
    );
    expect(got).toMatchObject({ line: 7, text: expect.stringContaining('4710') });
    expect(got.text.length).toBeLessThanOrEqual(300);
  });
});

describe('searching what text files say', () => {
  let dir: string;
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'text-chunks-'));
    write(
      'docs/a.md',
      `# Kiosk\n\n${'Staff notes about the kiosk building.\n\n'.repeat(40)}The kiosk opens at half past seven.\n`
    );
    write('conf/b.json', '{\n  "region": "north",\n  "listenPort": 4710\n}\n');
    write('run.sh', '#!/bin/sh\n# removes old snapshots after ninety days\nprune --days 90\n');
    write('src/pay.ts', 'export function takePayment(amount: number) {\n  return amount;\n}\n');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  async function build() {
    const { files } = await new CodebaseScanner().scan({ rootDir: dir });
    const graph = new CodebaseGraph();
    for (const file of files) graph.addFile(file);
    graph.buildIndexes();
    return CodebaseGraph.deserialize(graph.serialize());
  }

  it.each([
    ['when does the kiosk open', 'docs/a.md', 'half past seven'],
    ['which port does it listen on', 'conf/b.json', '4710'],
    ['how long until old snapshots are removed', 'run.sh', 'ninety days'],
  ])('%s', async (question, file, answer) => {
    const index = new EmbeddingIndex({ provider: new HoloEmbedProvider(), useWorkers: false });
    await index.buildIndex(await build());
    const reloaded = EmbeddingIndex.deserializeBinary(index.serializeBinary(), {
      provider: new HoloEmbedProvider(),
    });
    for (const used of [index, reloaded]) {
      const [top] = await used.searchHybrid(question, 3);
      expect(top.file).toBe(file);
      expect(top.excerpt?.text).toContain(answer);
      expect(lineOf(fs.readFileSync(path.join(dir, file), 'utf8'), top.excerpt!)).toBe(true);
    }
  });

  it('still finds code by name, without a passage', async () => {
    const index = new EmbeddingIndex({ provider: new HoloEmbedProvider(), useWorkers: false });
    await index.buildIndex(await build());
    const [top] = await index.searchHybrid('takePayment', 3);
    expect(top).toMatchObject({ file: 'src/pay.ts', exactMatch: true });
    expect(top.excerpt).toBeUndefined();
  });

  it('refreshes only the passages that changed', async () => {
    const index = new EmbeddingIndex({ provider: new HoloEmbedProvider(), useWorkers: false });
    await index.buildIndex(await build());
    const before = index.size;
    write('conf/b.json', '{\n  "region": "north",\n  "listenPort": 5822\n}\n');
    const receipt = await index.refreshIndex(await build());
    expect(receipt).toMatchObject({ embeddedSymbols: 1, totalSymbols: before });
    const [top] = await index.searchHybrid('which port does it listen on', 3);
    expect(top.excerpt?.text).toContain('5822');
    expect(top.excerpt?.text).not.toContain('4710');
  });

  it('holds text for unparsed files only, the same way in every scan path', async () => {
    const texts: unknown[] = [];
    for (const useWorkers of [true, false]) {
      const scanner = new CodebaseScanner(undefined, useWorkers);
      const { files } = await scanner.scan({ rootDir: dir });
      const paths = files.map((file) => path.join(dir, file.path));
      for (const found of [files, (await scanner.scanFiles(dir, paths)).files])
        texts.push(Object.fromEntries(found.map((f) => [f.path, f.textChunks]).sort()));
    }
    expect(texts[0]).toMatchObject({ 'run.sh': [{ line: 1 }], 'conf/b.json': [{ line: 1 }] });
    expect(texts[0]).toHaveProperty(['src/pay.ts'], undefined);
    for (const other of texts.slice(1)) expect(other).toEqual(texts[0]);
  });
});

describe('ranking passages', () => {
  /** Vectors are given, so each test sees only what the words add. */
  type Item = [file: string, body: string, near: number];
  async function search(question: string, items: Item[], options?: HybridSearchOptions) {
    // Longest first, so a short body is not found inside a longer one.
    const near = new Map(
      [...items].sort((a, b) => b[1].length - a[1].length).map(([, body, value]) => [body, value])
    );
    const provider = {
      name: 'given',
      getEmbeddings: async (texts: string[]) =>
        texts.map((text) => {
          const value =
            [...near].find(([body]) => text !== question && text.includes(body))?.[1] ?? 1;
          return [value, Math.sqrt(1 - value * value)];
        }),
    };
    const index = new EmbeddingIndex({ provider: provider as never, useWorkers: false });
    await index.addSymbols(
      items.map(([filePath, body], i) => {
        const code = filePath.endsWith('.ts');
        return {
          name: code ? body : filePath,
          type: code ? 'function' : 'file',
          language: code ? 'typescript' : 'plaintext',
          visibility: 'public',
          filePath,
          line: 1 + i * 10,
          column: 0,
          ...(!code && { text: body }),
        } as never;
      })
    );
    return index.searchHybrid(question, 3, options);
  }
  const rank = async (question: string, items: Item[]) =>
    (await search(question, items)).map((hit) => hit.excerpt?.text ?? hit.symbol.name);

  it('lets matching words beat a closer vector', async () => {
    const [first] = await rank('where do visitors park', [
      ['a.md', 'the menu changes weekly', 0.5],
      ['b.md', 'visitors park behind the mill', 0.3],
    ]);
    expect(first).toBe('visitors park behind the mill');
  });

  it('shows the passage of a file whose words match best', async () => {
    const shown = await rank('opening hours for the kiosk', [
      ['a.md', 'kiosk rules and prices', 0.95],
      ['a.md', 'kiosk opening hours: seven to nine', 0.2],
    ]);
    expect(shown[0]).toBe('kiosk opening hours: seven to nine');
  });

  it('puts a passage that answers above code that only shares one word', async () => {
    const [first] = await rank('which rented hardware costs money', [
      ['price.ts', 'costs', 0.4],
      ['pay.md', 'rented hardware costs money', 0.4],
    ]);
    expect(first).toBe('rented hardware costs money');
    const [close] = await rank('which rented hardware costs money today', [
      ['price.ts', 'costs', 0.45],
      ['pay.md', 'rented hardware costs money', 0.35],
    ]);
    expect(close).toBe('rented hardware costs money');
  });

  it('counts a rare word for more than a common one', async () => {
    const common = ['c', 'd', 'e', 'f'].map((n): [string, string, number] => [
      `${n}.md`,
      `the office guide part ${n}`,
      0.3,
    ]);
    const [first] = await rank('office tariff', [...common, ['g.md', 'tariff table', 0.3]]);
    expect(first).toBe('tariff table');
  });

  it('shows a copied passage once and names the other files', async () => {
    const hits = await search('where do visitors park', [
      ['a.md', 'visitors park behind the mill', 0.5],
      ['old/b.md', 'visitors park behind the mill', 0.4],
      ['old/c.md', 'visitors park behind the mill', 0.3],
      ['d.md', 'visitors park somewhere else', 0.2],
    ]);
    expect(hits.map((hit) => [hit.file, hit.alsoIn])).toEqual([
      ['a.md', ['old/b.md', 'old/c.md']],
      ['d.md', undefined],
    ]);
  });

  const items: Item[] = [
    ['notes.md', 'visitors park behind the mill', 0.9],
    ['menu.md', 'the menu changes weekly', 0.9],
    ['src/park.ts', 'parkVisitors', 0.9],
    ['src/tax.ts', 'taxRate', 0.9],
  ];

  it('returns nothing, and says so, when the project does not speak to the question', async () => {
    let weak = 0;
    const onWeak = (count: number) => (weak = count);
    expect(await search('zebra quantum marmalade', items, { onWeak })).toEqual([]);
    expect(weak).toBe(3);
    // One shared word among many unknown ones is not an answer either.
    expect(await search('weekly zebra quantum marmalade tariff', items)).toEqual([]);
    const code: Item = ['src/plan.ts', 'planWeekly', 0.9];
    expect(await search('weekly zebra quantum marmalade tariff', [code, ...items])).toEqual([]);
    const all = await search('zebra quantum marmalade', items, { includeWeak: true, onWeak });
    expect([all.length, weak]).toEqual([3, 0]);
  });

  it('drops only the unrelated results from a question it can answer', async () => {
    const files = (await search('visitors park', items)).map((hit) => hit.file).sort();
    expect(files).toEqual(['notes.md', 'src/park.ts']);
  });

  it('keeps code that shares a small part of the question', async () => {
    const hits = await search('visitors park behind the crumbling watermill tomorrow', [
      ...items.slice(0, 2),
      ['src/mill.ts', 'openVisitors', 0.9],
    ]);
    expect(hits.map((hit) => hit.file).sort()).toEqual(['notes.md', 'src/mill.ts']);
  });

  it('does not judge a long question by its words', async () => {
    const question =
      'explain fully whichever component quietly prepares several nightly summaries before engineers arrive';
    expect(await search(question, items)).toHaveLength(3);
  });

  it('scores the same after the first search has stored vector lengths', async () => {
    const index = new EmbeddingIndex({ provider: new HoloEmbedProvider(), useWorkers: false });
    const symbol = {
      name: 'takePay',
      type: 'function',
      language: 'typescript',
      visibility: 'public',
    };
    await index.addSymbols([{ ...symbol, filePath: 'a.ts', line: 1, column: 0 } as never]);
    const [first] = await index.searchHybrid('takePay', 1);
    const [again] = await index.searchHybrid('takePay', 1);
    const [plain] = await index.search('takePay', 1);
    expect(again).toEqual(first);
    expect(first.vectorScore).toBe(plain.score);
  });
});
