/** Turning search by meaning on: only whole, right files count, and failing changes nothing. */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { houseModel, languageModelFolder, meaningState } from '../meaning';
import { turnMeaningOff, turnMeaningOn } from '../meaning-switch';

/** Knows that holiday and paid leave are one subject, unless it is told to be a fool or to fail. */
const model = vi.hoisted(() => ({ mood: 'good' as 'good' | 'fool' | 'broken' }));
const subject = () => (model.mood === 'fool' ? /holiday|printer/ : /holiday|paid leave/);
vi.mock('@huggingface/transformers', () => ({
  env: {},
  pipeline: async () => {
    if (model.mood === 'broken') throw new Error('no engine for this computer');
    return async (texts: string[]) => ({
      dims: [texts.length, 2],
      data: Float32Array.from(texts.flatMap((text) => (subject().test(text) ? [1, 0] : [0, 1]))),
    });
  },
}));

const content: Record<string, Buffer> = {
  'config.json': Buffer.from('{}'),
  'onnx/model_quantized.onnx': Buffer.alloc(300_000, 7),
};
const files = Object.entries(content).map(([name, data]) => ({
  name,
  bytes: data.length,
  sha256: createHash('sha256').update(data).digest('hex'),
}));
const saved = { ...process.env };
let home: string;
let source: string;
let server: http.Server;
let asked: string[];
let answer: (name: string, reply: http.ServerResponse) => void;

beforeEach(async () => {
  model.mood = 'good';
  asked = [];
  answer = (name, reply) => reply.end(content[name]);
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-switch-'));
  process.env.HOLOSCRIPT_CACHE_DIR = home;
  delete process.env.ABSORB_LANGUAGE_MODEL;
  server = http.createServer((request, reply) => {
    const name = (request.url as string).slice(1);
    asked.push(name);
    answer(name, reply);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  source = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  process.env = { ...saved };
  fs.rmSync(home, { recursive: true, force: true });
});
/** Every file below the house folder, so that left-over pieces show. */
const held = (): string[] =>
  (fs.readdirSync(home, { recursive: true }) as string[])
    .filter((name) => fs.statSync(path.join(home, name)).isFile())
    .map((name) => name.replaceAll('\\', '/'))
    .sort();
const MODEL = [
  'models/multilingual-e5-small/config.json',
  'models/multilingual-e5-small/onnx/model_quantized.onnx',
];

it('is off until someone turns it on, brings the model once, and can be turned off', async () => {
  expect(languageModelFolder()).toBeUndefined();
  expect(meaningState()).toMatch(/^off: .*meaning on/);
  const steps: number[] = [];
  const first = await turnMeaningOn({ files, source, onProgress: (bytes) => steps.push(bytes) });
  expect(first).toEqual({ folder: houseModel().folder, fetched: 300_002 });
  expect(steps.at(-1)).toBe(300_002);
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  expect(languageModelFolder()).toBe(houseModel().folder);
  expect(meaningState()).toBe('on');
  expect(held()).toEqual(['meaning-on.json', ...MODEL]);

  expect(turnMeaningOff().keptBytes).toBe(300_002);
  expect(languageModelFolder()).toBeUndefined();
  expect(held()).toEqual(MODEL);
  asked = [];
  expect((await turnMeaningOn({ files, source })).fetched).toBe(0);
  expect(asked).toEqual([]);
  expect(meaningState()).toBe('on');
});

it('lets the variable win over the switch, also to keep it off', async () => {
  await turnMeaningOn({ files, source });
  for (const off of ['off', 'OFF', '', ' ']) {
    process.env.ABSORB_LANGUAGE_MODEL = off;
    expect(languageModelFolder()).toBeUndefined();
    expect(meaningState()).toMatch(/^off: ABSORB_LANGUAGE_MODEL/);
  }
  process.env.ABSORB_LANGUAGE_MODEL = '/my/own';
  expect(languageModelFolder()).toBe('/my/own');
});

const BIG = 'onnx/model_quantized.onnx';
it.each<[string, (reply: http.ServerResponse) => void, RegExp]>([
  [
    'other content of the same size',
    (reply) => reply.end(Buffer.alloc(300_000, 8)),
    /not the file/,
  ],
  ['a file that is too short', (reply) => reply.end(Buffer.alloc(299_999, 7)), /not the file/],
  ['a file that is too long', (reply) => reply.end(Buffer.alloc(300_001, 7)), /not the file/],
  [
    'an error page',
    (reply) => {
      reply.statusCode = 503;
      reply.end('sorry');
    },
    /answered 503/,
  ],
  [
    'a connection that breaks off',
    (reply) => {
      reply.writeHead(200, { 'content-length': 300_000 });
      reply.write(Buffer.alloc(1000, 7), () => reply.destroy());
    },
    /download failed/,
  ],
  [
    'a connection that goes silent',
    (reply) => {
      reply.writeHead(200);
      reply.write(Buffer.alloc(1000, 7));
    },
    /went silent/,
  ],
])('stays off after %s, and goes on from there the next time', async (_what, bad, says) => {
  const good = answer;
  answer = (name, reply) => (name === BIG ? bad(reply) : good(name, reply));
  await expect(turnMeaningOn({ files, source, silentMs: 200 })).rejects.toThrow(says);
  expect(languageModelFolder()).toBeUndefined();
  expect(held()).toEqual([MODEL[0]]);
  answer = good;
  asked = [];
  expect((await turnMeaningOn({ files, source })).fetched).toBe(300_000);
  expect(asked).toEqual([BIG]);
});

it('fetches a file again that was damaged on the disk', async () => {
  await turnMeaningOn({ files, source });
  fs.writeFileSync(path.join(home, MODEL[1]), Buffer.alloc(300_000, 9));
  expect((await turnMeaningOn({ files, source })).fetched).toBe(300_000);
});

it('takes the files from a folder without asking any server, and checks them too', async () => {
  const from = path.join(home, 'stick');
  fs.mkdirSync(path.join(from, 'onnx'), { recursive: true });
  for (const [name, data] of Object.entries(content)) fs.writeFileSync(path.join(from, name), data);
  await turnMeaningOn({ files, source, from });
  expect(asked).toEqual([]);
  expect(meaningState()).toBe('on');
  turnMeaningOff();
  fs.rmSync(houseModel().folder, { recursive: true });
  fs.writeFileSync(path.join(from, BIG), Buffer.alloc(300_000, 1));
  await expect(turnMeaningOn({ files, source, from })).rejects.toThrow(/not the file/);
  expect(meaningState()).toMatch(/^off/);
});

it.each([
  ['broken', /does not run on this machine .*no engine for this computer/],
  ['fool', /wrong results/],
] as const)('stays off when the model is %s here', async (mood, says) => {
  model.mood = mood;
  await expect(turnMeaningOn({ files, source })).rejects.toThrow(says);
  expect(languageModelFolder()).toBeUndefined();
});

it('says so when the disk is too full, before it fetches anything', async () => {
  const huge = [{ name: 'config.json', bytes: 1e18, sha256: '' }];
  await expect(turnMeaningOn({ files: huge, source })).rejects.toThrow(/too little room/);
  expect(asked).toEqual([]);
});
