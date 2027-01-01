/**
 * Turns search by meaning on and off, for a person who never sets a variable.
 *
 * This is the only place that fetches the language model, and only when someone asks for it. The
 * local door does not reach this file. What is fetched is fixed: one version, and a file whose
 * content differs by one letter is thrown away. `from` takes the same files from a folder instead,
 * such as a stick, so no company's server is needed.
 */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { closeness, houseModel } from './meaning';

/** multilingual-e5-small by Microsoft (MIT licence), made small for an ordinary computer by Xenova. */
const SOURCE =
  'https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/';

export interface ModelFile {
  name: string;
  bytes: number;
  sha256: string;
}

const FILES: ModelFile[] = [
  {
    name: 'config.json',
    bytes: 658,
    sha256: 'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1',
  },
  {
    name: 'tokenizer_config.json',
    bytes: 443,
    sha256: 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
  },
  {
    name: 'special_tokens_map.json',
    bytes: 167,
    sha256: 'd05497f1da52c5e09554c0cd874037a083e1dc1b9cfd48034d1c717f1afc07a7',
  },
  {
    name: 'tokenizer.json',
    bytes: 17_082_730,
    sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
  },
  {
    name: 'onnx/model_quantized.onnx',
    bytes: 118_308_185,
    sha256: 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
  },
];

/** A connection that gives nothing for this long is dead. */
const SILENT_MS = 60_000;

export interface TurnOnOptions {
  /** A folder that already holds the files, instead of the download. */
  from?: string;
  /** Told how many of all bytes are in place. */
  onProgress?: (bytes: number, all: number) => void;
  /** For tests: other files than the real ones, and how long a silent connection may last. */
  files?: ModelFile[];
  source?: string;
  silentMs?: number;
}

/**
 * Brings the model if it is not there yet, tries it, and only then turns it on. Whatever goes wrong,
 * it stays as it was. Files that are in place are kept, so a second try goes on where this one ended.
 */
export async function turnMeaningOn(
  options: TurnOnOptions = {}
): Promise<{ folder: string; fetched: number }> {
  const { folder, onFile } = houseModel();
  const files = options.files ?? FILES;
  const all = files.reduce((sum, file) => sum + file.bytes, 0);
  const missing: ModelFile[] = [];
  for (const file of files)
    if (!(await isRight(path.join(folder, file.name), file))) missing.push(file);
  const fetched = missing.reduce((sum, file) => sum + file.bytes, 0);
  fs.mkdirSync(folder, { recursive: true });
  const disk = fs.statfsSync(folder);
  if (disk.bavail * disk.bsize < fetched * 1.1)
    throw new Error(
      `there is too little room on the disk: ${megabytes(fetched)} MB are needed in ${folder}`
    );
  let inPlace = all - fetched;
  for (const file of missing) {
    const target = path.join(folder, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const before = inPlace;
    const parts = options.from
      ? fs.createReadStream(path.join(options.from, file.name))
      : download((options.source ?? SOURCE) + file.name, options.silentMs ?? SILENT_MS);
    await put(target, file, parts, (bytes) => options.onProgress?.(before + bytes, all));
    inPlace += file.bytes;
  }
  await tryIt(folder);
  const note = `${onFile}.${process.pid}`;
  fs.writeFileSync(note, `${JSON.stringify({ model: path.basename(folder) })}\n`);
  fs.renameSync(note, onFile);
  return { folder, fetched };
}

/** The model stays on the disk, so turning it on again is quick. */
export function turnMeaningOff(): { folder: string; keptBytes: number } {
  const { folder, onFile } = houseModel();
  fs.rmSync(onFile, { force: true });
  const sizes = FILES.map(({ name }) =>
    fs.statSync(path.join(folder, name), { throwIfNoEntry: false })
  );
  return { folder, keptBytes: sizes.reduce((sum, file) => sum + (file?.size ?? 0), 0) };
}

const megabytes = (bytes: number): number => Math.ceil(bytes / 1e6);

async function isRight(target: string, file: ModelFile): Promise<boolean> {
  if (fs.statSync(target, { throwIfNoEntry: false })?.size !== file.bytes) return false;
  const hash = createHash('sha256');
  for await (const part of fs.createReadStream(target)) hash.update(part as Buffer);
  return hash.digest('hex') === file.sha256;
}

/** Written under another name until every byte is right, so a broken-off file is never taken for a whole one. */
async function put(
  target: string,
  file: ModelFile,
  parts: AsyncIterable<Uint8Array>,
  onBytes: (bytes: number) => void
): Promise<void> {
  const part = `${target}.part-${process.pid}`;
  const hash = createHash('sha256');
  const out = await fs.promises.open(part, 'w');
  let bytes = 0;
  try {
    try {
      for await (const piece of parts) {
        bytes += piece.length;
        if (bytes > file.bytes) break;
        hash.update(piece);
        await out.writeFile(piece);
        onBytes(bytes);
      }
    } finally {
      await out.close();
    }
    if (hash.digest('hex') !== file.sha256)
      throw new Error(`${file.name} is not the file that was expected, so it was thrown away`);
    fs.renameSync(part, target);
  } catch (err) {
    fs.rmSync(part, { force: true });
    throw err;
  }
}

async function* download(address: string, silentMs: number): AsyncGenerator<Uint8Array> {
  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const wait = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(new Error('the connection went silent')), silentMs);
  };
  try {
    wait();
    const reply = await fetch(address, { signal: stop.signal });
    if (!reply.ok || !reply.body) throw new Error(`the server answered ${reply.status}`);
    const reader = reply.body.getReader();
    for (let read; !(read = await reader.read()).done;) {
      wait();
      yield read.value;
    }
  } catch (err) {
    const cause = (err as { cause?: { message?: string } }).cause?.message;
    throw new Error(
      `the download failed (${cause ?? (err instanceof Error ? err.message : String(err))})`
    );
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/** A model that is there may still not run here, or run and give nonsense. */
async function tryIt(folder: string): Promise<void> {
  let values: number[];
  try {
    ({ values } = await closeness(folder, 'How much holiday do I get?', [
      { file: 'leave.md', text: 'Everyone has 25 days of paid leave a year.' },
      { file: 'office.md', text: 'The printer is on the second floor, next to the stairs.' },
    ]));
  } catch (err) {
    throw new Error(
      `the model is there but does not run on this machine (${err instanceof Error ? err.message : String(err)})`
    );
  }
  if (!(values[0] > values[1])) throw new Error('the model runs but gives wrong results here');
}
