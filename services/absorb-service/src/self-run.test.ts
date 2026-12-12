/**
 * Free local HoloAbsorb self-run.
 *
 * These tests are the contract for the mode that listens without DATABASE_URL
 * or HOLOSCRIPT_MCP_API_KEY, scans a local fixture with holoembed, and refuses
 * a public bind. The hosted server.ts boot is unchanged and still refuses to
 * start when either required variable is missing.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('@holoscript/absorb-service/credits', () => ({
  requireCredits: vi.fn(async () => ({ costCents: 10 })),
  deductCredits: vi.fn(async () => ({ balanceCents: 0 })),
  isCreditError: vi.fn(() => false),
}));

vi.mock('stripe', () => ({
  default: vi.fn(function StripeMock() {
    return { checkout: { sessions: { create: vi.fn(), retrieve: vi.fn() } } };
  }),
}));

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const selfRunEntry = path.join(repoRoot, 'services/absorb-service/src/self-run.ts');
const serverEntry = path.join(repoRoot, 'services/absorb-service/src/server.ts');

const STRIPPED = [
  'DATABASE_URL',
  'HOLOSCRIPT_MCP_API_KEY',
  'ABSORB_API_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY',
  'RAILWAY_ENVIRONMENT',
  'RAILWAY_SERVICE_NAME',
  'RAILWAY_PROJECT_ID',
  'RAILWAY_SERVICE_ID',
  'HOLOABSORB_SELF_RUN',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'OPENROUTER_API_KEY',
  'XAI_API_KEY',
];

function childEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    HOLOSHELL_DOWNLOAD_SHELF: path.join(os.tmpdir(), 'holoabsorb-self-run-shelf'),
  };
  for (const key of STRIPPED) delete env[key];
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

function spawnNode(entry: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  return spawn(process.execPath, ['--import', 'tsx', entry, ...args], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runUntilExit(
  entry: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const child = spawnNode(entry, args, env);
  return collect(child, timeoutMs);
}

function collect(
  child: ChildProcess,
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`timed out after ${timeoutMs}ms\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function startSelfRun(args: string[], env: NodeJS.ProcessEnv): Promise<{
  child: ChildProcess;
  url: string;
  output: () => string;
}> {
  const child = spawnNode(selfRunEntry, args, env);
  let stdout = '';
  let stderr = '';
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`self-run did not listen\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, 90_000);
    const look = () => {
      const match = stdout.match(/SELF_RUN_URL=(\S+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve(match[1]);
    };
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      look();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`self-run exited ${code}\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  return { child, url, output: () => `${stdout}\n${stderr}` };
}

function runUntilRefused(
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const child = spawnNode(selfRunEntry, args, env);
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(null);
    }, 8_000);
    const sawListen = () => {
      if (!stdout.includes('SELF_RUN_URL=')) return;
      child.kill('SIGKILL');
    };
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      sawListen();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => finish(code));
  });
}

function httpCall(
  target: string,
  init: { method?: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; body: string }> {
  const url = new URL(target);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: init.method ?? 'GET',
        headers: init.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
        });
      }
    );
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  });
}

function stop(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.killed || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 2_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

describe.sequential('holoabsorb self-run', () => {
  let home: string;
  let fixture: string;
  let child: ChildProcess | undefined;
  let url = '';
  let token = '';

  afterAll(async () => {
    await stop(child);
    if (home) fs.rmSync(home, { recursive: true, force: true });
    if (fixture) fs.rmSync(fixture, { recursive: true, force: true });
  });

  it('1. listens with no DATABASE_URL and no API key', async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-home-'));
    const started = await startSelfRun(
      [
        '--embed',
        'holoembed',
        '--host',
        '127.0.0.1',
        '--port',
        '0',
        '--home',
        home,
        '--root',
        os.tmpdir(),
      ],
      childEnv()
    );
    child = started.child;
    url = started.url;
    token = started.output().match(/SELF_RUN_TOKEN=([0-9a-f]+)/i)?.[1] ?? '';
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(url.startsWith('http://127.0.0.1:')).toBe(true);
    const health = await fetch(`${url}/health`);
    expect(health.status).toBe(200);
    const body = (await health.json()) as { status: string; service: string; database: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('holoabsorb-self-run');
    expect(body.database).toBe('not used');
  });

  it('3. scans, graphs, embeds, and queries a two-file fixture with holoembed', async () => {
    expect(url).not.toBe('');
    fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-fixture-'));
    fs.writeFileSync(
      path.join(fixture, 'beacon.js'),
      'export function holoabsorbFixtureBeacon() {\n  return "beacon";\n}\n'
    );
    fs.writeFileSync(
      path.join(fixture, 'other.js'),
      'export function otherHelper() {\n  return 1;\n}\n'
    );

    const scanRes = await fetch(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ path: fixture }),
    });
    expect(scanRes.status).toBe(200);
    const scan = (await scanRes.json()) as {
      graphId: string;
      symbols: Array<{ name: string }>;
    };
    expect(scan.symbols.map((symbol) => symbol.name)).toContain('holoabsorbFixtureBeacon');

    const graphsRes = await fetch(`${url}/api/absorb/graphs`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(graphsRes.status).toBe(200);
    const graphs = (await graphsRes.json()) as { graphs: Array<{ id: string }> };
    expect(graphs.graphs.map((graph) => graph.id)).toContain(scan.graphId);

    const graphRes = await fetch(`${url}/api/absorb/graphs/${scan.graphId}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(graphRes.status).toBe(200);
    const graph = (await graphRes.json()) as { symbols: Array<{ name: string }> };
    expect(graph.symbols.map((symbol) => symbol.name)).toContain('holoabsorbFixtureBeacon');

    const embedRes = await fetch(`${url}/api/absorb/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ graphId: scan.graphId }),
    });
    expect(embedRes.status).toBe(200);
    const embed = (await embedRes.json()) as { provider: string; vectors: number };
    expect(embed.provider).toBe('holoembed');
    expect(embed.vectors).toBeGreaterThan(0);
    const embeddingFile = path.join(home, 'embeddings', `${scan.graphId}.json`);
    expect(fs.existsSync(embeddingFile)).toBe(true);

    const queryRes = await fetch(`${url}/api/absorb/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ graphId: scan.graphId, query: 'holoabsorbFixtureBeacon' }),
    });
    expect(queryRes.status).toBe(200);
    const query = (await queryRes.json()) as { results: Array<{ name: string }> };
    expect(query.results.map((result) => result.name)).toContain('holoabsorbFixtureBeacon');
  });

  it('5. does not mount credit or Stripe routes', async () => {
    expect(url).not.toBe('');
    const purchase = await fetch(`${url}/api/credits/purchase`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: '{}',
    });
    expect(purchase.status).toBe(404);
    const webhook = await fetch(`${url}/api/credits/webhook/stripe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: '{}',
    });
    expect(webhook.status).toBe(404);
  });
});

describe('self-run refusals', () => {
  it('2. exits 1 when NODE_ENV is production and does not listen', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-prod-'));
    try {
      const result = await runUntilExit(
        selfRunEntry,
        ['--embed', 'holoembed', '--host', '127.0.0.1', '--port', '0', '--home', home],
        childEnv({ NODE_ENV: 'production' }),
        30_000
      );
      expect(result.code).toBe(1);
      expect(result.stdout).not.toContain('SELF_RUN_URL=');
      expect(result.stderr).toMatch(/production/i);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it('6. exits 1 when asked to bind 0.0.0.0', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-public-'));
    try {
      const result = await runUntilExit(
        selfRunEntry,
        ['--embed', 'holoembed', '--host', '0.0.0.0', '--port', '9', '--home', home],
        childEnv(),
        30_000
      );
      expect(result.code).toBe(1);
      expect(result.stdout).not.toContain('SELF_RUN_URL=');
      expect(result.stderr).toMatch(/127\.0\.0\.1/);
      expect(result.stderr).toMatch(/::1/);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it('exits 1 when --embed ollama is unreachable and names --embed holoembed', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-ollama-'));
    try {
      const result = await runUntilExit(
        selfRunEntry,
        [
          '--embed',
          'ollama',
          '--ollama-url',
          'http://127.0.0.1:9',
          '--host',
          '127.0.0.1',
          '--port',
          '0',
          '--home',
          home,
        ],
        childEnv(),
        30_000
      );
      expect(result.code).toBe(1);
      expect(result.stdout).not.toContain('SELF_RUN_URL=');
      expect(result.stderr).toMatch(/--embed holoembed/);
      expect(result.stderr.toLowerCase()).not.toContain('self_run_url=');
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('hosted absorb-service boot', () => {
  it('4. still refuses to start without DATABASE_URL and the key, even if HOLOABSORB_SELF_RUN=1', async () => {
    const bothMissing = await runUntilExit(serverEntry, [], childEnv({ HOLOABSORB_SELF_RUN: '1' }), 90_000);
    expect(bothMissing.code).toBe(1);
    expect(bothMissing.stderr).toContain('DATABASE_URL');
    expect(bothMissing.stderr).toContain('HOLOSCRIPT_MCP_API_KEY');

    const noDatabase = await runUntilExit(
      serverEntry,
      [],
      childEnv({
        HOLOABSORB_SELF_RUN: '1',
        HOLOSCRIPT_MCP_API_KEY: 'self-run-test-not-a-secret',
      }),
      90_000
    );
    expect(noDatabase.code).toBe(1);
    expect(noDatabase.stderr).toContain('DATABASE_URL');

    const noKey = await runUntilExit(
      serverEntry,
      [],
      childEnv({
        HOLOABSORB_SELF_RUN: '1',
        DATABASE_URL: 'postgres://self-run-test@127.0.0.1:1/none',
      }),
      90_000
    );
    expect(noKey.code).toBe(1);
    expect(noKey.stderr).toContain('HOLOSCRIPT_MCP_API_KEY');
  });
});

describe('self-run credit and Stripe calls', () => {
  it('5. does not call requireCredits, deductCredits, or Stripe during scan, embed, and query', async () => {
    const credits = await import('@holoscript/absorb-service/credits');
    const stripeModule = await import('stripe');
    const { startSelfRun: startInProcess } = await import('./self-run.js');
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-spies-'));
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-spies-fixture-'));
    fs.writeFileSync(
      path.join(fixture, 'beacon.js'),
      'export function holoabsorbFixtureBeacon() {\n  return "beacon";\n}\n'
    );
    const started = await startInProcess({
      embed: 'holoembed',
      host: '127.0.0.1',
      port: 0,
      home,
      roots: [os.tmpdir()],
      env: childEnv(),
    });
    try {
      const scanRes = await fetch(`${started.url}/api/absorb/scan`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${started.token}`,
        },
        body: JSON.stringify({ path: fixture }),
      });
      expect(scanRes.status).toBe(200);
      const scan = (await scanRes.json()) as { graphId: string };
      const embedRes = await fetch(`${started.url}/api/absorb/embed`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${started.token}`,
        },
        body: JSON.stringify({ graphId: scan.graphId }),
      });
      expect(embedRes.status).toBe(200);
      const queryRes = await fetch(`${started.url}/api/absorb/query`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${started.token}`,
        },
        body: JSON.stringify({ graphId: scan.graphId, query: 'holoabsorbFixtureBeacon' }),
      });
      expect(queryRes.status).toBe(200);
      expect(credits.requireCredits).not.toHaveBeenCalled();
      expect(credits.deductCredits).not.toHaveBeenCalled();
      expect(stripeModule.default).not.toHaveBeenCalled();
    } finally {
      await started.close();
      fs.rmSync(home, { recursive: true, force: true });
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });
});

const BLOCKED_ENV_FORMS: Array<{ name: string; env: Record<string, string> }> = [
  { name: 'NODE_ENV=production', env: { NODE_ENV: 'production' } },
  { name: 'NODE_ENV=Production', env: { NODE_ENV: 'Production' } },
  { name: 'NODE_ENV=PRODUCTION', env: { NODE_ENV: 'PRODUCTION' } },
  { name: 'RAILWAY_ENVIRONMENT', env: { RAILWAY_ENVIRONMENT: 'production' } },
  { name: 'RAILWAY_SERVICE_NAME', env: { RAILWAY_SERVICE_NAME: 'absorb' } },
  { name: 'RAILWAY_PROJECT_ID', env: { RAILWAY_PROJECT_ID: 'project' } },
  { name: 'STRIPE_SECRET_KEY', env: { STRIPE_SECRET_KEY: 'sk_test_self_run_not_a_secret' } },
  { name: 'STRIPE_WEBHOOK_SECRET', env: { STRIPE_WEBHOOK_SECRET: 'whsec_self_run_not_a_secret' } },
  { name: 'STRIPE_PUBLISHABLE_KEY', env: { STRIPE_PUBLISHABLE_KEY: 'pk_test_self_run_not_a_secret' } },
  { name: 'DATABASE_URL', env: { DATABASE_URL: 'postgres://self-run-test@127.0.0.1:1/none' } },
  { name: 'HOLOSCRIPT_MCP_API_KEY', env: { HOLOSCRIPT_MCP_API_KEY: 'self-run-test-not-a-secret' } },
  { name: 'ABSORB_API_KEY', env: { ABSORB_API_KEY: 'self-run-test-not-a-secret' } },
];

describe('self-run hosted-env prefix guard', () => {
  it.each(BLOCKED_ENV_FORMS)('refuses to start when $name is set', async ({ env }) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-env-'));
    try {
      const result = await runUntilRefused(
        ['--embed', 'holoembed', '--host', '127.0.0.1', '--port', '0', '--home', home],
        childEnv(env)
      );
      expect(result.code).toBe(1);
      expect(result.stdout).not.toContain('SELF_RUN_URL=');
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

describe.sequential('self-run request guard', () => {
  let home = '';
  let root = '';
  let outside = '';
  let child: ChildProcess | undefined;
  let url = '';
  let token = '';

  afterAll(async () => {
    await stop(child);
    for (const dir of [home, root, outside]) {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('starts and prints a token', async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-guard-home-'));
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-guard-root-'));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-self-run-guard-out-'));
    fs.writeFileSync(path.join(root, 'inside.js'), 'export function insideSymbol() { return 1; }\n');
    fs.writeFileSync(path.join(outside, 'secret.js'), 'export function secretOutside() { return 1; }\n');
    fs.symlinkSync(outside, path.join(root, 'escape'));
    const started = await startSelfRun(
      ['--embed', 'holoembed', '--host', '127.0.0.1', '--port', '0', '--home', home, '--root', root],
      childEnv()
    );
    child = started.child;
    url = started.url;
    const printed = started.output();
    const match = printed.match(/SELF_RUN_TOKEN=([0-9a-f]{32,})/i);
    expect(match).not.toBeNull();
    token = match?.[1] ?? '';
    expect(token.length).toBeGreaterThanOrEqual(32);
  });

  it('returns 403 for a foreign Host', async () => {
    const response = await httpCall(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: {
        host: 'evil.example',
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ path: root }),
    });
    expect(response.status).toBe(403);
  });

  it('returns 403 for a foreign Origin', async () => {
    const port = new URL(url).port;
    const response = await httpCall(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${port}`,
        origin: 'http://evil.example',
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ path: root }),
    });
    expect(response.status).toBe(403);
  });

  it('returns 401 when the token is missing', async () => {
    const port = new URL(url).port;
    const response = await httpCall(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${port}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ path: root }),
    });
    expect(response.status).toBe(401);
  });

  it('returns 401 when the token is wrong', async () => {
    const port = new URL(url).port;
    const response = await httpCall(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${port}`,
        'content-type': 'application/json',
        authorization: 'Bearer 00000000000000000000000000000000',
      },
      body: JSON.stringify({ path: root }),
    });
    expect(response.status).toBe(401);
  });

  it('refuses a scan path outside the root', async () => {
    const port = new URL(url).port;
    const response = await httpCall(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${port}`,
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ path: outside }),
    });
    expect(response.status).toBe(403);
  });

  it('refuses a symlink inside a root that points outside it', async () => {
    const port = new URL(url).port;
    const response = await httpCall(`${url}/api/absorb/scan`, {
      method: 'POST',
      headers: {
        host: `127.0.0.1:${port}`,
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ path: path.join(root, 'escape') }),
    });
    expect(response.status).toBe(403);
  });
});
