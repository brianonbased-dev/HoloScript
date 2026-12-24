/**
 * End to end: absorb a repo holding a planted key, then read every byte the
 * absorb left on disk. Also: work saved before the guard existed (graph caches,
 * half-finished scans) must not be reused, or the key would come back.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GRAPH_EXTRACTOR_VERSION,
  checkpointScanPolicyHash,
  handleCodebaseTool,
  resetCodebaseToolStateForTests,
} from './codebase-tools';

const saved = { ...process.env };
const made: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  made.push(dir);
  return dir;
};
const filesUnder = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)]
    );

describe('absorb with a planted key', () => {
  it('writes the key nowhere and says what it masked', async () => {
    const secret = 'sk' + '-ant-' + 'Q7'.repeat(20);
    const repo = tmp('holoabsorb-planted-repo-');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
    git('init', '-q');
    git('config', 'user.email', 'test@example.test');
    git('config', 'user.name', 'Test');
    fs.writeFileSync(
      path.join(repo, 'pay.ts'),
      `/** Uses ${secret} to pay. */\nexport function payInvoice(): number { return 1; }\nexport const key = '${secret}';\n`
    );
    git('add', '.');
    git('commit', '-q', '-m', 'init');
    const cacheDir = tmp('holoabsorb-planted-cache-');
    resetCodebaseToolStateForTests();
    Object.assign(process.env, {
      HOLOSCRIPT_CACHE_DIR: cacheDir,
      HOLOSCRIPT_WORKSPACE_ROOT: repo,
      ABSORB_AUTO_BACKGROUND: '0',
      ABSORB_REQUIRE_ISOLATION: '0',
      ABSORB_MIN_SYSTEM_FREE_MB: '64',
    });

    const result = (await handleCodebaseTool('holo_absorb_repo', {
      rootDir: repo,
      force: true,
      outputFormat: 'stats',
    })) as { error?: string; secretRedactions?: unknown };
    expect(result.error, JSON.stringify(result).slice(0, 300)).toBeUndefined();

    const written = filesUnder(cacheDir);
    const texts = written.map((file) => fs.readFileSync(file).toString('latin1'));
    // The search below proves nothing unless the graph really is in these files.
    expect(texts.some((text) => text.includes('payInvoice'))).toBe(true);
    expect(written.filter((_, i) => texts[i].includes(secret))).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(result.secretRedactions).toMatchObject({ count: 2, files: ['pay.ts'] });

    // Later absorbs read only what changed, through a different path. Each output
    // format builds its own reply, so each must mask and report.
    const later: Array<[string, Record<string, unknown>]> = [
      ['stats', {}],
      ['holo', {}],
      ['graph', { force: true }],
      ['holo', { force: true }],
    ];
    for (const [index, [outputFormat, extra]] of later.entries()) {
      const name = `later${index}.ts`;
      fs.writeFileSync(
        path.join(repo, name),
        `/** ${secret} */\nexport function later${index}(): void {}\n`
      );
      git('add', '.');
      git('commit', '-q', '-m', name);
      const next = (await handleCodebaseTool('holo_absorb_repo', {
        rootDir: repo,
        outputFormat,
        ...extra,
      })) as { error?: string; incremental?: boolean; secretRedactions?: { files: string[] } };
      const label = `${outputFormat} ${JSON.stringify(extra)}`;
      expect(next.error, label).toBeUndefined();
      expect(Boolean(next.incremental), label).toBe(!extra.force);
      expect(next.secretRedactions?.files, label).toContain(name);
      expect(JSON.stringify(next), label).not.toContain(secret);
      const saved = filesUnder(cacheDir).map((file) => fs.readFileSync(file).toString('latin1'));
      expect(
        saved.some((text) => text.includes(`later${index}`)),
        label
      ).toBe(true);
      expect(saved.filter((text) => text.includes(secret)).length, label).toBe(0);
    }
  }, 120_000);

  it('retires graphs and half-finished scans saved before the guard', () => {
    // v2 graphs were extracted without masking.
    expect(GRAPH_EXTRACTOR_VERSION).toBeGreaterThanOrEqual(3);
    // A checkpoint is reused only when this matches, so it must move with the extractor.
    expect(checkpointScanPolicyHash(undefined, 2)).not.toBe(checkpointScanPolicyHash(undefined, 3));
    expect(checkpointScanPolicyHash(undefined)).toBe(
      checkpointScanPolicyHash(undefined, GRAPH_EXTRACTOR_VERSION)
    );
  });
});
