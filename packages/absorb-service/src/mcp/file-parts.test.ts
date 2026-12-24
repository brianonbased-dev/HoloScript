import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { atomicWritePartsSync, readFileParts } from './file-parts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holo-file-parts-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('writes and reads a file in parts', () => {
  const file = path.join(dir, 'new/file.bin');
  const whole = Buffer.from('abcdefghij');
  const written = atomicWritePartsSync(file, [whole.subarray(0, 7), whole.subarray(7)]);
  expect(written).toEqual({
    sha256: createHash('sha256').update(whole).digest('hex'),
    bytes: 10,
    mtimeMs: fs.statSync(file).mtimeMs,
  });
  const parts = [...readFileParts(file, 4)].map((part) => part.length);
  expect(parts).toEqual([4, 4, 2]);
  let text = '';
  for (const part of readFileParts(file, 4)) text += part.toString();
  expect(text).toBe('abcdefghij');
});

it('keeps the old file and leaves no litter when writing fails', () => {
  const file = path.join(dir, 'file.bin');
  fs.writeFileSync(file, 'old');
  const failing = function* () {
    yield Buffer.from('new');
    throw new Error('stop');
  };
  expect(() => atomicWritePartsSync(file, failing())).toThrow('stop');
  expect(fs.readFileSync(file, 'utf-8')).toBe('old');
  expect(fs.readdirSync(dir)).toEqual(['file.bin']);
});
