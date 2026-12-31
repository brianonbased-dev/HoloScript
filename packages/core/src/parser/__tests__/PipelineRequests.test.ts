/**
 * What `retry`, `timeout` and `on_error` of a pipeline do when it runs, against a server that fails,
 * in each program that is made of it: the one that `holoscript run` runs, the parser's, and Python's.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compilePipelineSourceToNode,
  compilePipelineSourceToPython,
} from '../../compiler/PipelineNodeCompiler';
import { compilePipelineSourceToNode as compileWithParser } from '../PipelineCompiler';

type Answer = number | 'hang' | 'drop' | 'half' | { status: number; after: string };

let dir: string;
let server: Server;
let at: string;
/** What the server answers, one after another, by path. Then it is 200. */
let answers: Record<string, Answer[]>;
let asked: string[];
let made = 0;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pipeline-requests-'));
  answers = {};
  asked = [];
  server = createServer((req, res) => {
    const path = req.url!.split('?')[0];
    let body = '';
    req.on('data', (part) => (body += part));
    req.on('end', () => {
      asked.push(`${req.method} ${path}${body ? ` ${JSON.stringify(JSON.parse(body))}` : ''}`);
      const answer = answers[path]?.shift() ?? 200;
      if (answer === 'hang') return;
      if (answer === 'drop') return void req.socket.destroy();
      if (answer === 'half') {
        res.writeHead(200, { 'content-length': '100' });
        return void res.write('[{"a"', () => req.socket.destroy());
      }
      const { status, after } = typeof answer === 'number' ? { status: answer, after: '' } : answer;
      res.writeHead(status, after ? { 'retry-after': after } : {});
      res.end('[{"a":1}]');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

interface Ran {
  error: string;
  said: string;
  waits: number[];
}

/** Runs it with waits that take no time, and says how long they would be. */
async function runModule(code: string | undefined, name: string): Promise<Ran> {
  name += ++made; // a module is loaded once
  const file = join(dir, `${name}.mjs`);
  // The parser's program runs itself when it is loaded.
  writeFileSync(file, code!.replace(/^run\(\)\.catch.*$/m, ''));
  const said: string[] = [];
  const waits: number[] = [];
  for (const how of ['error', 'log', 'warn'] as const)
    vi.spyOn(console, how).mockImplementation((...parts) => void said.push(parts.join(' ')));
  const later = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((go: () => void, ms = 0) => {
    if (ms < 1000 || !new Error().stack!.includes(name)) return later(go, ms);
    waits.push(ms / 1000);
    return later(go, 0);
  }) as typeof setTimeout);
  const program = await import(pathToFileURL(file).href);
  const error = await (program.runPipeline ?? program.run)().then(
    () => '',
    ({ message }: Error) => message
  );
  vi.restoreAllMocks();
  return { error, said: said.join('\n'), waits };
}

async function runPython(code: string | undefined): Promise<Ran> {
  writeFileSync(join(dir, 'made.py'), code!.replace(/^from apscheduler.*$/gm, ''));
  const go = `import asyncio, json, made
waits, sleep = [], made.time.sleep
made.time.sleep = lambda s: waits.append(round(s)) if s else None
error = ''
try:
    asyncio.run(made.run_pipeline())
except Exception as e:
    error = str(e)
print('RESULT' + json.dumps([error, waits]))`;
  const child = spawn('python3', ['-B', '-c', go], {
    cwd: dir,
    env: { ...process.env, no_proxy: '*' },
  });
  let out = '';
  child.stdout.on('data', (part) => (out += part));
  child.stderr.on('data', (part) => (out += part));
  await new Promise((done) => child.on('close', done));
  const result = /RESULT(.*)/.exec(out);
  expect(result, out).not.toBeNull();
  const [error, waits] = JSON.parse(result![1]);
  return { error, said: out, waits };
}

const PYTHON = spawnSync('python3', ['--version']).status === 0;
const programs: [string, (source: string) => Promise<Ran>][] = [
  ['holoscript run', (source) => runModule(compilePipelineSourceToNode(source).code, 'ran')],
  ['the parser', (source) => runModule(compileWithParser(source).code, 'parsed')],
  ...(PYTHON
    ? ([['Python', (s) => runPython(compilePipelineSourceToPython(s).code)]] as [
        string,
        (source: string) => Promise<Ran>,
      ][])
    : []),
];

const pipeline = (settings: string, sink = '', more = '') => `pipeline "X" {
  ${settings}
  source In {
    type: "rest"
    endpoint: "${at}/in?key=secret"
  }
  ${more}
  sink Out {
    type: "webhook"
    endpoint: "${at}/out"
    ${sink}
  }
}`;
const IN = 'GET /in';
const OUT = 'POST /out [{"a":1}]';

describe.each(programs)('a pipeline as %s has it', (_, run) => {
  it.each<[string, Answer]>([
    ['500', 500],
    ['503', 503],
    ['408', 408],
    ['425', 425],
    ['429', 429],
    ['a line that is cut', 'drop'],
    ['an answer that breaks off', 'half'],
  ])('asks again after %s, and only for what failed', async (_, answer) => {
    answers = { '/in': [answer, answer], '/out': [answer] };
    const { error, said } = await run(pipeline('retry: { max: 2, backoff: "none" }'));
    expect(error).toBe('');
    expect(asked).toEqual([IN, IN, IN, OUT, OUT]);
    expect(said).toContain('try 2 of 2 again in 0 s');
    expect(said).not.toContain('secret');
  });

  it.each([400, 401, 404, 422])('does not ask again after %s', async (answer) => {
    answers = { '/in': [answer] };
    const { error } = await run(pipeline('retry: { max: 2, backoff: "none" }'));
    expect(error).toContain(`${answer}`);
    expect(asked).toEqual([IN]);
  });

  it('gives up after as many as it says, and none where it says none', async () => {
    answers = { '/in': [500, 500, 500, 500] };
    expect((await run(pipeline('retry: { max: 2, backoff: "none" }'))).error).toContain('500');
    expect(asked).toEqual([IN, IN, IN]);
    for (const settings of ['', 'retry: { max: 0 }']) {
      asked = [];
      answers = { '/in': [500] };
      expect((await run(pipeline(settings))).error).toContain('500');
      expect(asked).toEqual([IN]);
    }
  });

  it('says so when what it sends is not taken', async () => {
    answers = { '/out': [500, 500] };
    expect((await run(pipeline('retry: { max: 1, backoff: "none" }'))).error).toContain('500');
    expect(asked).toEqual([IN, OUT, OUT]);
  });

  it.each([
    ['none', []],
    ['linear', [1, 2, 3, 4, 5, 6, 7]],
    ['exponential', [1, 2, 4, 8, 16, 32, 60]],
  ])('waits as its backoff says: %s', async (backoff, expected) => {
    answers = { '/in': Array(7).fill(500) };
    const { error, waits } = await run(pipeline(`retry: { max: 7, backoff: "${backoff}" }`));
    expect({ error, waits }).toEqual({ error: '', waits: expected });
  });

  it('waits as long as the server asks, up to a minute', async () => {
    answers = {
      '/in': [
        { status: 429, after: '7' },
        { status: 503, after: '3600' },
      ],
    };
    const { error, waits } = await run(pipeline('retry: { max: 2, backoff: "none" }'));
    expect({ error, waits }).toEqual({ error: '', waits: [7, 60] });
  });

  it('is over after its timeout, whatever the retry says, and sends nothing then', async () => {
    answers = { '/in': ['hang'] };
    const start = Date.now();
    const { error } = await run(pipeline('timeout: 1s\nretry: { max: 5, backoff: "none" }'));
    expect(error).toBe('The pipeline took longer than its timeout, 1 s');
    expect(Date.now() - start).toBeLessThan(4000);
    expect(asked).toEqual([IN]);
  });

  it('is not over before its timeout, however long that is', async () => {
    expect((await run(pipeline('timeout: 60d'))).error).toBe('');
    expect(asked).toEqual([IN, OUT]);
  });

  describe('a sink with an on_error', () => {
    const log = 'sink Log { type: "webhook"\nendpoint: "AT/log" }';
    const LOG = 'POST /log [{"a":1}]';
    const two = (onError: string, settings = '') =>
      pipeline(settings, `on_error: ${onError}`).replace(/}$/, `${log.replace('AT', at)}\n}`);

    it('goes on to the next one where it says so', async () => {
      answers = { '/out': [500] };
      const { error, said } = await run(two('{ action: "log", continue: true }'));
      expect(error).toBe('');
      expect(said).toMatch(/\[Out\] failed: .*500/);
      expect(asked).toEqual([IN, OUT, LOG]);
    });

    it('stops where it does not', async () => {
      answers = { '/out': [500] };
      const { error, said } = await run(two('{ action: "log", continue: false }'));
      expect(error).toContain('500');
      expect(said).toContain('[Out] failed');
      expect(asked).toEqual([IN, OUT]);
    });

    it('asks again three times where it says retry and the pipeline does not', async () => {
      answers = { '/in': [], '/out': [500, 500, 500] };
      const { error, waits } = await run(two('{ action: "retry", continue: false }'));
      expect({ error, waits }).toEqual({ error: '', waits: [1, 2, 4] });
      expect(asked).toEqual([IN, OUT, OUT, OUT, OUT, LOG]);
    });

    it('and as often as the pipeline where that says it', async () => {
      answers = { '/out': [500, 500] };
      const settings = 'retry: { max: 1, backoff: "linear" }';
      const { error, waits } = await run(two('{ action: "retry", continue: true }', settings));
      expect({ error, waits }).toEqual({ error: '', waits: [1] });
      expect(asked).toEqual([IN, OUT, OUT, LOG]);
    });

    it('says that dead_letter keeps nothing', async () => {
      answers = { '/out': [500] };
      const { said } = await run(two('{ action: "dead_letter", continue: true }'));
      expect(said).toContain('"dead_letter" keeps them nowhere yet.');
    });

    it('has not gone well when the timeout comes in the last one', async () => {
      answers = { '/out': ['hang'] };
      const goOn = 'on_error: { action: "log", continue: true }';
      const { error } = await run(pipeline('timeout: 1s', goOn));
      expect(error).toContain('longer than its timeout');
    });

    it('does not go on after the timeout', async () => {
      answers = { '/out': ['hang'] };
      const { error } = await run(two('{ action: "log", continue: true }', 'timeout: 1s'));
      expect(error).toContain('longer than its timeout');
      expect(asked).toEqual([IN, OUT]);
    });
  });
});

describe.each(programs.slice(0, 2))('a step with a timeout, as %s has it', (_, run) => {
  it('is asked again when one try takes longer', async () => {
    answers = { '/step': ['hang'] };
    const step = `transform Step { type: "http"\nmethod: "GET"\nurl: "${at}/step"\ntimeout: 1s }`;
    const { error } = await run(pipeline('retry: { max: 1, backoff: "none" }', '', step));
    expect(error).toBe('');
    expect(asked.slice(0, 3)).toEqual([IN, 'GET /step', 'GET /step']);
  });
});
