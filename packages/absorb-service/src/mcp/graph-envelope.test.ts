import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readGraphEnvelope } from './graph-envelope';

let file: string;
beforeEach(() => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'holo-envelope-')), 'graph-cache.json');
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

const graphJson = JSON.stringify({
  files: ['a\\b"c', 'naïve 日本 😀', 'tab\tnew\nline', '\ud83d', ',"graphJson":"'].map((text) => ({
    text,
    line: 1,
  })),
});
const metadata = { version: 2, stats: { note: ',"graphJson":"' } };

it('reads the graph text in slices, whatever the slice cuts through', () => {
  const text = JSON.stringify({ ...metadata, graphJson });
  fs.writeFileSync(file, text);
  const parse = vi.spyOn(JSON, 'parse');
  for (let slice = 40; slice < 80; slice++) {
    const read = readGraphEnvelope(file, slice);
    expect(read.envelope).toEqual({ ...metadata, graphJson });
    expect(read.sha256).toBe(createHash('sha256').update(text).digest('hex'));
    expect(read.bytes).toBe(Buffer.byteLength(text));
  }
  // Never the whole file as one string.
  expect(Math.max(...parse.mock.calls.map(([json]) => json.length))).toBeLessThan(90);
});

it('still reads a file whose graph text is not the last field', () => {
  fs.writeFileSync(file, JSON.stringify({ version: 2, graphJson, gitCommitHash: 'abc' }));
  expect(readGraphEnvelope(file, 40).envelope).toEqual({
    version: 2,
    graphJson,
    gitCommitHash: 'abc',
  });
});

it('refuses a file that was cut short', () => {
  const text = JSON.stringify({ ...metadata, graphJson });
  fs.writeFileSync(file, text.slice(0, -10));
  expect(() => readGraphEnvelope(file, 40)).toThrow();
});
