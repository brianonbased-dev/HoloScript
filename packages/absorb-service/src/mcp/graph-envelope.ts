import { createHash } from 'crypto';
import * as fs from 'fs';
import { readFileParts } from './file-parts';

const GRAPH_FIELD = Buffer.from(',"graphJson":"');
const COMMA = 0x2c;

export interface GraphEnvelopeRead {
  envelope: Record<string, unknown>;
  sha256: string;
  bytes: number;
}

/**
 * Read a graph cache file. One JavaScript string holds at most 512 MiB, and a
 * large project's file comes close, so the graph text, which the cache writer
 * puts last, is unescaped in slices instead of parsing the file as one string.
 */
export function readGraphEnvelope(
  filePath: string,
  sliceBytes = 16 * 1024 * 1024
): GraphEnvelopeRead {
  const raw = Buffer.allocUnsafeSlow(fs.statSync(filePath).size);
  const hash = createHash('sha256');
  let bytes = 0;
  for (const part of readFileParts(filePath)) {
    hash.update(part);
    bytes += part.copy(raw, bytes);
  }
  return {
    envelope: parseInSlices(raw, sliceBytes) ?? JSON.parse(raw.toString('utf-8')),
    sha256: hash.digest('hex'),
    bytes,
  };
}

/** Null when the graph text is not the last field, as in files written another way. */
function parseInSlices(raw: Buffer, sliceBytes: number): Record<string, unknown> | null {
  const field = raw.indexOf(GRAPH_FIELD);
  const end = raw.length - 2;
  if (field < 0 || raw.toString('utf-8', end) !== '"}') return null;
  const slices: string[] = [];
  let start = field + GRAPH_FIELD.length;
  try {
    while (start < end) {
      let cut = end;
      if (end - start > sliceBytes) {
        // A comma is never part of an escape or of a longer character.
        cut = raw.lastIndexOf(COMMA, start + sliceBytes) + 1;
        if (cut <= start) return null;
      }
      slices.push(JSON.parse(`"${raw.toString('utf-8', start, cut)}"`));
      start = cut;
    }
    const metadata = JSON.parse(`${raw.toString('utf-8', 0, field)}}`);
    return { ...metadata, graphJson: slices.join('') };
  } catch {
    return null;
  }
}
