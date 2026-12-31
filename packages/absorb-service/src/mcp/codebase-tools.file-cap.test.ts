import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { CodebaseScanner } from '../engine/CodebaseScanner';
import {
  handleCodebaseTool,
  raiseDefaultFileCap,
  resetCodebaseToolStateForTests,
} from './codebase-tools';

// One more than the default cap, so that this only passes when the cap moves.
const FILES = 20_001;
const keys = ['HOLOSCRIPT_CACHE_DIR', 'ABSORB_ALLOWED_ROOTS', 'ABSORB_AUTO_BACKGROUND'];
const saved = keys.map((key) => [key, process.env[key]] as const);
let base: string;
let repo: string;

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'holo-file-cap-'));
  repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  for (let i = 0; i < FILES; i++) fs.writeFileSync(path.join(repo, `f${i}.txt`), '');
  execFileSync('git', ['init', '-q'], { cwd: repo });
  process.env.HOLOSCRIPT_CACHE_DIR = path.join(base, 'cache');
  process.env.ABSORB_ALLOWED_ROOTS = repo;
  process.env.ABSORB_AUTO_BACKGROUND = '0';
}, 60_000);

afterEach(() => {
  vi.restoreAllMocks();
  resetCodebaseToolStateForTests(false);
});
afterAll(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(base, { recursive: true, force: true });
});

const policy = { maxFiles: 20_000 };

it('raises the default to the size of the project, within a limit', () => {
  expect(raiseDefaultFileCap([repo], policy).maxFiles).toBe(FILES);
  expect(raiseDefaultFileCap([repo], policy, FILES - 1)).toBe(policy);
  expect(raiseDefaultFileCap([base], policy)).toBe(policy);
});

async function capGivenToTheScanner() {
  const caps: unknown[] = [];
  const stop = (options: { maxFiles?: number }) => {
    caps.push(options.maxFiles);
    throw new Error('seen enough');
  };
  vi.spyOn(CodebaseScanner.prototype, 'planScan').mockImplementation(stop);
  await handleCodebaseTool('holo_absorb_repo', { rootDir: repo, force: true }).catch(
    () => undefined
  );
  return caps[0];
}

it('scans a project just above the default whole', async () => {
  expect(await capGivenToTheScanner()).toBe(FILES);
}, 60_000);

it('keeps a cap that the caller asked for, and says the scan is partial', async () => {
  const result = await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    maxFiles: 5,
    outputFormat: 'stats',
  });
  expect(result).toMatchObject({
    stats: { totalFiles: 5 },
    scanPolicy: { maxFiles: 5 },
    graphCoverage: { cappedByMaxFiles: true },
  });
}, 60_000);
