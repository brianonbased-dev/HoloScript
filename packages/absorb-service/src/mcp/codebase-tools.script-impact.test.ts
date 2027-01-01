/** As an agent sees it: ask what breaks in a TypeScript project when one function changes. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ScriptUses } from '../engine/script-uses';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';

const saved = { ...process.env };
const made: string[] = [];
const FILES: Record<string, string> = {
  'src/refund.ts': [
    "import { limit } from './limit';",
    'export class Refund {',
    '  approve(total: number): boolean {',
    '    return this.allowed(total);',
    '  }',
    '  private allowed(total: number): boolean {',
    '    return total <= limit();',
    '  }',
    '}',
  ].join('\n'),
  'src/limit.ts': 'export function limit(): number {\n  return 500;\n}',
  'src/other.ts': 'export function other(): number {\n  return 1;\n}',
  'test/refund.test.ts':
    "import { Refund } from '../src/refund';\nit('stops', () => {\n  expect(new Refund().approve(501)).toBe(false);\n});",
  'src/index.ts': "export { limit as cap } from './limit';",
  'test/cap.test.ts':
    "import { cap } from '../src/index';\nit('caps', () => {\n  expect(cap()).toBe(500);\n});",
  'test/other.test.ts':
    "import { other } from '../src/other';\nit('counts', () => {\n  expect(other()).toBe(1);\n});",
};

beforeAll(async () => {
  const tmp = (name: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
    made.push(dir);
    return dir;
  };
  const repo = tmp('holoabsorb-script-impact-');
  for (const [file, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.join(repo, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), `${text}\n`);
  }
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-script-impact-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  resetCodebaseToolStateForTests();
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
});
afterAll(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const ask = async (changedSymbol: string): Promise<{ affectedFiles: string[]; notice?: string }> =>
  (await handleCodebaseTool('holo_impact_analysis', { changedSymbol })) as {
    affectedFiles: string[];
    notice?: string;
  };

it('says so when the project is too large to read in full', async () => {
  const mocks = [
    vi.spyOn(ScriptUses, 'read').mockResolvedValue(undefined),
    vi.spyOn(ScriptUses, 'tooMany').mockReturnValue(2_500),
  ];
  const { notice } = await ask('limit');
  expect(notice).toContain('2500 JavaScript and TypeScript files');
  expect(notice).toContain('misses many uses');
  for (const mock of mocks) mock.mockRestore();
  resetCodebaseToolStateForTests(); // The next question reads the project anew.
});

it('names the tests that break, through two methods and another name, and no other', async () => {
  const { affectedFiles, notice } = await ask('limit');
  expect(affectedFiles.map((file) => path.basename(file)).sort()).toEqual([
    'cap.test.ts',
    'refund.test.ts',
    'refund.ts',
  ]);
  expect(notice).toBeUndefined();
});

it('keeps the tests when not all files fit', async () => {
  const reply = (await handleCodebaseTool('holo_impact_analysis', {
    changedSymbol: 'limit',
    maxAffectedFiles: 2,
  })) as { affectedFiles: string[]; notShown: number };
  expect(reply.affectedFiles.map((file) => path.basename(file)).sort()).toEqual([
    'cap.test.ts',
    'refund.test.ts',
  ]);
  expect(reply.notShown).toBeGreaterThan(0);
});
