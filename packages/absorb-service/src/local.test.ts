/**
 * The local door opens no network connection, whatever the environment holds, and its source
 * reaches no code that could. The online door is the control: the same checks must notice it.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import ts from 'typescript';
import type { Worker } from 'worker_threads';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createEmbeddingProvider } from './engine/providers/EmbeddingProviderFactory';
import { HoloDistillStudentProvider } from './engine/providers/HoloDistillStudentProvider';
import { GraphRAGEngine } from './engine/local';
import { onlineParts } from './engine/online-port';
import { handleLocalTool, localTools } from './local';
import {
  resetCodebaseToolStateForTests,
  setIsolatedAbsorbWorkerFactoryForTests,
} from './mcp/codebase-tools';

const src = __dirname;

/** Every file and package a door reaches, following real imports and leaving types out. */
function reach(door: string): { files: string[]; packages: string[]; callsFetch: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const callsFetch: string[] = [];
  const visit = (file: string): void => {
    const name = path.relative(src, file);
    if (files.has(name)) return;
    files.add(name);
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf-8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    const follow = (node: ts.Node): void => {
      const from =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : ts.isCallExpression(node) && /^(import|require)$/.test(node.expression.getText())
            ? node.arguments[0]
            : undefined;
      if (from && ts.isStringLiteral(from)) open(from.text);
      if (ts.isIdentifier(node) && node.text === 'fetch') callsFetch.push(name);
      ts.forEachChild(node, follow);
    };
    const open = (target: string): void => {
      if (!target.startsWith('.')) {
        packages.add(target.replace(/^node:/, ''));
        return;
      }
      const base = path.resolve(path.dirname(file), target);
      const found = [`${base}.ts`, path.join(base, 'index.ts')].find((f) => fs.existsSync(f));
      if (!found) throw new Error(`${name} imports ${target}, which this check cannot follow`);
      visit(found);
    };
    follow(ts.createSourceFile(name, outputText, ts.ScriptTarget.ES2022, true));
  };
  visit(path.join(src, door));
  return { files: [...files], packages: [...packages], callsFetch };
}
const ONLINE_PACKAGES =
  /^(@holoscript\/(config|llm-provider|holollama)|openai|https?|http2|net|tls|dgram|undici|ws)$/;

describe('what the local door reaches', () => {
  // Background workers are started by file name, so no import leads to them.
  it.each(['embedding-worker', 'parse-worker'])('is nothing online from its %s either', (name) => {
    const { files, packages, callsFetch } = reach(`engine/workers/${name}.ts`);
    expect(files.length).toBeGreaterThan(1);
    expect(files.filter((file) => /online\.ts$/.test(file))).toEqual([]);
    expect(packages.filter((one) => ONLINE_PACKAGES.test(one))).toEqual([]);
    expect(callsFetch).toEqual([]);
  });

  it('is no online file, no package that calls out and no fetch', () => {
    const { files, packages, callsFetch } = reach('local.ts');
    for (const part of ['mcp/codebase-tools', 'engine/house-search', 'engine/CodebaseScanner'])
      expect(files).toContain(`${part}.ts`);
    expect(files.filter((file) => /(^|\/)online\.ts$/.test(file))).toEqual([]);
    expect(packages.filter((name) => ONLINE_PACKAGES.test(name))).toEqual([]);
    expect(callsFetch).toEqual([]);
  });

  it('is all of those for the online door, so the check can see them', () => {
    const { files, packages, callsFetch } = reach('mcp/index.ts');
    for (const part of ['engine', 'ingest', 'mcp']) expect(files).toContain(`${part}/online.ts`);
    expect(packages.filter((name) => ONLINE_PACKAGES.test(name)).sort()).toEqual([
      '@holoscript/config',
      '@holoscript/holollama',
      '@holoscript/llm-provider',
      'openai',
    ]);
    expect(callsFetch).toContain('mcp/online.ts');
  });

  it.each([
    ['engine/index.ts', 'engine/online.ts'],
    ['ingest/index.ts', 'ingest/online.ts'],
    ['mcp/codebase-tools-online.ts', 'mcp/online.ts'],
    ['engine/workers/embedding-worker-online.ts', 'engine/online.ts'],
  ])('%s, an older door, still connects %s', (door, part) => {
    expect(reach(door).files).toContain(part);
  });
});

describe('the local door with a shared server and keys set up', () => {
  const saved = { ...process.env };
  const made: string[] = [];
  const tmp = (name: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
    made.push(dir);
    return dir;
  };
  const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ results: [] })));
  const connect = vi.spyOn(net.Socket.prototype, 'connect');
  let repo = '';

  beforeAll(() => {
    vi.stubGlobal('fetch', fetchMock);
    repo = tmp('holoabsorb-local-repo-');
    fs.writeFileSync(
      path.join(repo, 'parking.ts'),
      '/** Works out the fee for a parked car. */\nexport function parkingFee(hours: number) {\n  return hours * 3;\n}\n'
    );
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], {
        cwd: repo,
      });
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'start');
    Object.assign(process.env, {
      HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-local-cache-'),
      ABSORB_ALLOWED_ROOTS: repo,
      HOLOSCRIPT_WORKSPACE_ROOT: repo,
      ABSORB_AUTO_BACKGROUND: '0',
      ABSORB_MIN_SYSTEM_FREE_MB: '64',
      MCP_ORCHESTRATOR_URL: 'https://orchestrator.test',
      HOLOSCRIPT_MCP_API_KEY: 'test-token',
      OPENAI_API_KEY: 'test-token',
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setIsolatedAbsorbWorkerFactoryForTests();
    resetCodebaseToolStateForTests();
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('absorbs, searches and looks a name up without calling out', async () => {
    const absorbed = await handleLocalTool('holo_absorb_repo', { rootDir: repo, force: true });
    expect(absorbed).not.toHaveProperty('error');
    const found = await handleLocalTool('holo_semantic_search', { query: 'fee for a parked car' });
    expect(JSON.stringify(found)).toContain('parking.ts');
    const named = await handleLocalTool('holo_resolve_symbol', { symbolName: 'parkingFee' });
    expect(named).toMatchObject({ counts: { local: 1, federated: 0 } });
    expect(named).not.toHaveProperty('federatedError');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('offers no tool that needs a language model or a server', () => {
    const names = localTools.map((tool) => tool.name);
    expect(names).toContain('holo_semantic_search');
    expect(names).not.toContain('holo_ask_codebase');
    expect(names).not.toContain('holo_oracle_consult');
  });

  it('refuses what needs the network, and says so', async () => {
    const page = handleLocalTool('holo_absorb_repo', { url: 'https://page.test/' });
    const said = await page.then(JSON.stringify, String);
    expect(said).toContain('does not open web pages');
    await expect(createEmbeddingProvider({ provider: 'openai' })).rejects.toThrow('local search');
    const answer = new GraphRAGEngine({} as never, {} as never)['queryLLM']('why?');
    await expect(answer).rejects.toThrow('does not write answers');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the helper that reads a base model from downloading one', async () => {
    const studentPath = path.join(repo, 'student.safetensors');
    fs.writeFileSync(studentPath, 'x');
    const encoder = new HoloDistillStudentProvider({
      studentPath,
      outDim: 1,
      pythonCommand: 'sh',
      encoderScript: 'cat > /dev/null; echo "{\\"embeddings\\":[[${HF_HUB_OFFLINE:-0}]]}"',
      env: { PATH: process.env.PATH },
    });
    expect(await encoder.getEmbeddings(['a'])).toEqual([[1]]);
  });

  /** The module that a background absorb would load in its worker. */
  async function workerDoor(): Promise<string> {
    let door = '';
    setIsolatedAbsorbWorkerFactoryForTests((data) => {
      door = data.moduleUrl.replace(/^.*\/dist\/|\.c?js$/g, '');
      return { on() {}, once() {}, unref() {}, terminate: async () => 0 } as unknown as Worker;
    });
    await handleLocalTool('holo_absorb_repo', { rootDir: repo, force: true, background: true });
    setIsolatedAbsorbWorkerFactoryForTests();
    resetCodebaseToolStateForTests();
    return door;
  }

  it('gives a background worker the same door', async () => {
    expect(await workerDoor()).toBe('local');
  });

  it('finds that door when the program that started it cannot see this package', async () => {
    const started = process.argv[1];
    process.argv[1] = path.join(repo, 'elsewhere.mjs');
    try {
      expect(await workerDoor()).toBe('local');
    } finally {
      process.argv[1] = started;
    }
  });

  it('calls out for each of these once the online parts are connected', async () => {
    expect(onlineParts().embeddingWorker).toBeUndefined();
    await import('./mcp/online');
    const worker = path.join(src, `engine/workers/${onlineParts().embeddingWorker}.ts`);
    expect(fs.existsSync(worker), worker).toBe(true);
    const called = async (what: () => Promise<unknown>): Promise<string[]> => {
      fetchMock.mockClear();
      await what().catch(() => undefined);
      return fetchMock.mock.calls.map(([url]) => String(url));
    };
    const absorb = (args: object) => () => handleLocalTool('holo_absorb_repo', args);
    const share = 'https://orchestrator.test/knowledge/sync';
    expect(await called(absorb({ rootDir: repo, force: true }))).toContain(share);
    fs.appendFileSync(path.join(repo, 'parking.ts'), 'export function lateFee() {}\n');
    expect(await called(absorb({ rootDir: repo }))).toContain(share);
    expect(await called(absorb({ url: 'https://page.test/' }))).toContain('https://page.test/');
    const lookUp = () => handleLocalTool('holo_resolve_symbol', { symbolName: 'parkingFee' });
    expect(await called(lookUp)).toContain('https://orchestrator.test/knowledge/query');
    const answer = () => new GraphRAGEngine({} as never, {} as never)['queryLLM']('why?');
    expect(await called(answer)).toContain('http://localhost:11434/api/generate');
    expect((await createEmbeddingProvider({ provider: 'openai' })).name).toBe('openai');
    expect(await workerDoor()).toBe('mcp/index');
  });
});
