/**
 * End to end, as an agent sees it: absorb a repo of notes and settings, ask a
 * question, and get the answering lines back; edit the file and get the new ones.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

const saved = { ...process.env };
const made: string[] = [];
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string): string => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

it('answers from notes, follows edits, masks keys and names files cut short', async () => {
  const secret = 'sk' + '-ant-' + 'Q7'.repeat(20);
  const repo = tmp('holoabsorb-text-repo-');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  const save = (days: string) => {
    fs.writeFileSync(
      path.join(repo, 'refunds.md'),
      `# Refunds\n\nRefunds are paid within ${days} working days.\nThe billing key is ${secret}\n`
    );
    git('add', '.');
    git('commit', '-q', '-m', days);
  };
  git('init', '-q');
  git('config', 'user.email', 'test@example.test');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'pay.ts'), 'export function pay() {}\n');
  fs.writeFileSync(path.join(repo, 'dump.csv'), 'one,two,three,four\n'.repeat(5000));
  save('nine');
  resetCodebaseToolStateForTests();
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-text-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });

  const absorb = async (force: boolean) =>
    (await handleCodebaseTool('holo_absorb_repo', {
      rootDir: repo,
      force,
      outputFormat: 'graph',
    })) as Record<string, unknown>;
  const ask = async () => {
    const reply = (await handleGraphRagTool('holo_semantic_search', {
      query: 'how long do refunds take',
      useCachedAbsorbIndex: true,
    })) as { results: Array<{ file: string; line: number; text?: string }> };
    expect(JSON.stringify(reply)).not.toContain(secret);
    return reply.results[0];
  };

  // Every later absorb must still say it, also when that file did not change.
  const textCutShort = { count: 1, files: ['dump.csv'] };
  expect(await absorb(true)).toMatchObject({ textCutShort });
  expect(await absorb(false)).toMatchObject({ cached: true, textCutShort });
  expect(await ask()).toMatchObject({
    file: 'refunds.md',
    line: 1,
    text: expect.stringContaining('within nine working days'),
  });

  save('twelve');
  expect(await absorb(false)).toMatchObject({ incremental: true, textCutShort });
  expect((await ask()).text).toContain('within twelve working days');
}, 60_000);
