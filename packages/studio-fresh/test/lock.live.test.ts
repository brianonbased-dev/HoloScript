/**
 * The fence, part 4, live: the server lock holds on a real build.
 *
 * Run with `pnpm test:lock`. It takes a few minutes (two production builds), so
 * `pnpm test` leaves it out and runs the quick half (test/lock.test.ts), which keeps
 * the start command and build settings exactly as this file proves them.
 *
 * Joseph's ruling of 2026-12-21, and its proof, failing first:
 *   1. Studio, built and started exactly as package.json says, serves Build normally
 *      under the lock: the pages load, sign-in answers, and a signed-in visitor gets a
 *      scene back from the house AI (a stand-in server here). The lock never trips.
 *   2. A copy of Studio with reaches planted in it (a read of old Studio's files, a
 *      program run, and a file write) reaches all three when started without the lock,
 *      so the plants are real; started with the lock, Node refuses each one
 *      (ERR_ACCESS_DENIED), and the server keeps serving.
 *   3. The folder the server may read holds nothing from old Studio, and no link in it
 *      points outside it (Node follows a link inside a granted folder to wherever it
 *      points, so one outward link would open a hole in the lock).
 *
 * The plants sit where the scan of fence part 1 did not look when this was written
 * (a dot-folder under lib/, PF's walk finding at c5f49031), so this file proves the
 * lock on its own: it never runs the scan, and it does not depend on the scan missing.
 *
 * The planted copy is built in .lock-plant/ inside this package (git ignores it) and
 * removed afterwards. The secrets used here are random throwaways, never printed.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '../lib/session';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(PKG, '../..');
const PLANT = path.join(PKG, '.lock-plant');
const NEXT_BIN = path.join(PKG, 'node_modules', 'next', 'dist', 'bin', 'next');
/** A file outside Studio's folder: old Studio's own package file. */
const OUTSIDE_FILE = path.join(REPO, 'packages', 'studio', 'package.json');
const START: string = JSON.parse(readFileSync(path.join(PKG, 'package.json'), 'utf8')).scripts.start;
const SERVER_IN_START = '.next/standalone/packages/studio-fresh/server.js';

/**
 * Packages the locked folder may hold: Studio, the house AI client it uses, and (since the
 * 3D window, 2026-12-21) core, for its scene parser and compiler, and the 3D renderer.
 * compiler-wasm (2026-12-30, Estate ruling on the living jar) is the `.hs` reader, which opens its own .wasm file.
 */
const FOLDER_PACKAGES = ['compiler-wasm', 'config', 'core', 'llm-provider', 'r3f-renderer', 'secrets-broker', 'studio-fresh'];

const req = createRequire(path.join(PKG, 'package.json'));
const { encode } = req('next-auth/jwt') as {
  encode: (args: { token: Record<string, unknown>; secret: string }) => Promise<string>;
};

const LONG = 600_000;

function posixRel(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/');
}

/**
 * Build a package folder the way package.json's build does (its screens are already compiled).
 * From clean: a build that reuses Next's cache once hid a broken scene parser (2026-12-21; the
 * reused build answered with a cube, a clean one answered "nothing Studio could show").
 */
function build(dir: string): void {
  rmSync(path.join(dir, '.next'), { recursive: true, force: true });
  execFileSync(process.execPath, [NEXT_BIN, 'build', '--webpack'], {
    cwd: dir,
    env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: 'pipe',
    timeout: LONG,
  });
  const app = path.join(dir, '.next', 'standalone', ...posixRel(REPO, dir).split('/'));
  cpSync(path.join(dir, '.next', 'static'), path.join(app, '.next', 'static'), { recursive: true });
}

/** The start command from package.json, pointed at a package folder; unlocked for the control only. */
function startArgs(dir: string, locked: boolean): string[] {
  const words = START.split(/\s+/);
  expect(words[0]).toBe('node');
  const server = `.next/standalone/${posixRel(REPO, dir)}/server.js`;
  const args = words.slice(1).map((w) => (w === SERVER_IN_START ? server : w));
  expect(args).toContain(server);
  return locked ? args : args.filter((a) => a !== '--permission' && !a.startsWith('--allow-'));
}

type Running = { url: string; child: ChildProcess; log: () => string; stop: () => Promise<void> };

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((resolve) => s.close(() => resolve()));
  return port;
}

async function serve(dir: string, locked: boolean, env: Record<string, string> = {}): Promise<Running> {
  const port = await freePort();
  const child = spawn(process.execPath, startArgs(dir, locked), {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? '',
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout?.on('data', (d) => (out += String(d)));
  child.stderr?.on('data', (d) => (out += String(d)));
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const gone = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      child.kill();
      await gone;
    }
  };
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${out}`);
    try {
      await fetch(`${url}/`);
      break;
    } catch {
      if (Date.now() > deadline) {
        await stop();
        throw new Error(`server never answered:\n${out}`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return { url, child, log: () => out, stop };
}

/** A stand-in for the house AI server: answers chat completions with one scene. */
const SCENE = 'composition "Lock Check" {\n  object "Cube" {\n    geometry: "cube"\n  }\n}';
let aiCalls = 0;
let ai: Server;
let aiUrl = '';

beforeAll(async () => {
  ai = createServer((rq, rs) => {
    let body = '';
    rq.on('data', (d) => (body += String(d)));
    rq.on('end', () => {
      if (rq.method === 'POST' && rq.url === '/v1/chat/completions') {
        aiCalls += 1;
        rs.writeHead(200, { 'content-type': 'application/json' });
        rs.end(
          JSON.stringify({
            model: 'stand-in',
            choices: [{ message: { content: '```holo\n' + SCENE + '\n```' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        );
        return;
      }
      rs.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => ai.listen(0, '127.0.0.1', resolve));
  aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => ai.close(() => resolve()));
  rmSync(PLANT, { recursive: true, force: true });
});

const SIGNED_IN_SECRET = randomBytes(32).toString('hex');
const SIGNIN_ON = {
  STUDIO_FRESH_SIGNIN: 'on',
  STUDIO_FRESH_GITHUB_ID: 'lock-check-client-id',
  STUDIO_FRESH_GITHUB_SECRET: randomBytes(16).toString('hex'),
  STUDIO_FRESH_AUTH_SECRET: SIGNED_IN_SECRET,
};

function postBuild(url: string, headers: Record<string, string> = {}) {
  return fetch(`${url}/api/build`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ prompt: 'a red cube' }),
  });
}

describe('fence part 4, live: Studio serves Build normally under the lock', () => {
  beforeAll(() => build(PKG), LONG);

  it('the folder the server may read holds nothing from old Studio and no outward link', () => {
    const root = path.join(PKG, '.next', 'standalone');
    const realRoot = realpathSync(root);
    const outward: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        const st = lstatSync(p);
        if (st.isSymbolicLink()) {
          const target = realpathSync(p);
          if (target !== realRoot && !target.startsWith(realRoot + path.sep)) outward.push(`${p} -> ${target}`);
        } else if (st.isDirectory()) walk(p);
      }
    };
    walk(root);
    expect(outward, 'links that point outside the locked folder').toEqual([]);
    expect(readdirSync(path.join(root, 'packages')).sort()).toEqual(FOLDER_PACKAGES);
  });

  it('pages, sign-in switch and Build answer, and the lock never trips', async () => {
    const off = await serve(PKG, true);
    try {
      const home = await fetch(`${off.url}/`);
      expect(home.status).toBe(200);
      expect(await home.text()).toContain('Describe your scene');
      expect((await fetch(`${off.url}/signin`)).status).toBe(200);
      const page = (await fetch(`${off.url}/`).then((r) => r.text())).match(/\/_next\/static\/[^"]+\.js/);
      expect(page).not.toBeNull();
      expect((await fetch(`${off.url}${page![0]}`)).status).toBe(200);
      // The share routes load their database client under the lock; with none set, nothing is shared.
      expect((await fetch(`${off.url}/s`)).status).toBe(200);
      expect((await fetch(`${off.url}/api/shared`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"code":"abc"}' })).status).toBe(404);
      expect(await (await fetch(`${off.url}/api/share`)).json()).toEqual({ on: false, links: [] });
      const b = await postBuild(off.url);
      expect(b.status).toBe(503);
      expect(((await b.json()) as { message: string }).message).toContain('switched off');
      expect(off.log()).not.toContain('ERR_ACCESS_DENIED');
    } finally {
      await off.stop();
    }

    const on = await serve(PKG, true, { ...SIGNIN_ON, HOLOLLAMA_URL: aiUrl, NEXTAUTH_URL: 'http://127.0.0.1' });
    try {
      const providers = await fetch(`${on.url}/api/auth/providers`);
      expect(providers.status).toBe(200);
      expect(Object.keys((await providers.json()) as Record<string, unknown>)).toContain('github');

      expect((await postBuild(on.url)).status).toBe(401);

      const cookie = await encode({
        token: { sub: '42', githubId: '42', githubLogin: 'lock-check' },
        secret: SIGNED_IN_SECRET,
      });
      const before = aiCalls;
      const built = await postBuild(on.url, { cookie: `${SESSION_COOKIE}=${cookie}` });
      const reply = (await built.json()) as { code?: string; scene?: unknown; message?: string };
      expect(built.status, JSON.stringify(reply)).toBe(200);
      expect(reply.code).toContain('composition "Lock Check"');
      // The scene arrives as data for the 3D window, read and compiled under the lock.
      const meshes: unknown[] = [];
      const findMeshes = (n: unknown) => {
        if (!n || typeof n !== 'object') return;
        const node = n as { type?: unknown; id?: unknown; children?: unknown };
        if (node.type === 'mesh') meshes.push(node.id);
        if (Array.isArray(node.children)) node.children.forEach(findMeshes);
      };
      findMeshes(reply.scene);
      expect(meshes).toEqual(['Cube']);
      expect(aiCalls).toBe(before + 1);
      expect(on.log()).not.toContain('ERR_ACCESS_DENIED');
    } finally {
      await on.stop();
    }
  });
});

describe('fence part 4, live: planted reaches fail at run time under the lock', () => {
  const WROTE = path.join(PLANT, '.next', 'standalone', 'plant-wrote.txt');

  beforeAll(() => {
    rmSync(PLANT, { recursive: true, force: true });
    const skip = new Set(['node_modules', '.next', 'test', 'holo', 'README.md']);
    // Copied entry by entry: Node refuses to copy a folder into a folder inside itself.
    for (const name of readdirSync(PKG)) {
      if (skip.has(name) || name.startsWith('.')) continue;
      cpSync(path.join(PKG, name), path.join(PLANT, name), { recursive: true });
    }
    mkdirSync(path.join(PLANT, 'lib', '.plant'), { recursive: true });
    writeFileSync(
      path.join(PLANT, 'lib', '.plant', 'reach.ts'),
      [
        "import { execFileSync } from 'node:child_process';",
        "import { readFileSync, rmSync, writeFileSync } from 'node:fs';",
        '',
        'export function reach(kind: string): string {',
        '  try {',
        `    if (kind === 'read') return 'reached ' + readFileSync(${JSON.stringify(OUTSIDE_FILE)}, 'utf8').length;`,
        "    if (kind === 'run') return 'reached ' + String(execFileSync(process.execPath, ['--version'])).trim();",
        `    if (kind === 'write') { writeFileSync(${JSON.stringify(WROTE)}, 'x'); rmSync(${JSON.stringify(WROTE)}); return 'reached'; }`,
        "    return 'unknown';",
        '  } catch (err) {',
        "    return 'refused ' + String((err as { code?: unknown }).code ?? (err as Error).message);",
        '  }',
        '}',
        '',
      ].join('\n'),
    );
    const routeFile = path.join(PLANT, 'pages', 'api', 'build.ts');
    const route = readFileSync(routeFile, 'utf8');
    const importAnchor = "import { SESSION_COOKIE } from '../../lib/session';\n";
    const handlerAnchor = 'export default async function handler(req: NextApiRequest, res: NextApiResponse<Reply>) {\n';
    expect(route).toContain(importAnchor);
    expect(route).toContain(handlerAnchor);
    writeFileSync(
      routeFile,
      route
        .replace(importAnchor, `${importAnchor}import { reach } from '../../lib/.plant/reach';\n`)
        .replace(
          handlerAnchor,
          `${handlerAnchor}  const plant = req.headers['x-lock-plant'];\n` +
            "  if (typeof plant === 'string') return res.status(200).json({ code: reach(plant), scene: null });\n",
        ),
    );
    build(PLANT);
  }, LONG);

  async function tryPlants(url: string): Promise<Record<string, string>> {
    const got: Record<string, string> = {};
    for (const kind of ['read', 'run', 'write']) {
      const r = await fetch(`${url}/api/build`, { method: 'POST', headers: { 'x-lock-plant': kind } });
      got[kind] = ((await r.json()) as { code: string }).code;
    }
    return got;
  }

  it('control: without the lock, every plant reaches', async () => {
    expect(existsSync(OUTSIDE_FILE)).toBe(true);
    const open = await serve(PLANT, false);
    try {
      const got = await tryPlants(open.url);
      expect(got.read).toMatch(/^reached \d+$/);
      expect(got.run).toBe(`reached ${process.version}`);
      expect(got.write).toBe('reached');
    } finally {
      await open.stop();
    }
    expect(existsSync(WROTE)).toBe(false);
  });

  it('with the lock, Node refuses the read, the program run and the write, and the server keeps serving', async () => {
    const locked = await serve(PLANT, true);
    try {
      const got = await tryPlants(locked.url);
      expect(got).toEqual({
        read: 'refused ERR_ACCESS_DENIED',
        run: 'refused ERR_ACCESS_DENIED',
        write: 'refused ERR_ACCESS_DENIED',
      });
      expect((await fetch(`${locked.url}/`)).status).toBe(200);
    } finally {
      await locked.stop();
    }
    expect(existsSync(WROTE)).toBe(false);
  });
});
