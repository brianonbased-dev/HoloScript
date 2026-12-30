/** End to end: asked where something is done, the reply names the functions and their lines. */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

interface Reply {
  results: Array<{ file: string }>;
  functions?: Record<string, Record<string, string>>;
}
const saved = { ...process.env };
let base = '';
let repo = '';
const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const ask = async (query: string, more = {}): Promise<Reply> =>
  (await handleGraphRagTool('holo_semantic_search', { query, ...more })) as Reply;

const FOLDER = `import os

class Files:
    def find_in_folder(self, name):
        full = os.path.join(self.folder, name)
        if not os.path.exists(full):
            return None
        return full

    def close(self):
        self.open = False

    def remove_from_folder(self, file):
        self.folder.remove(file)
`;

beforeEach(async () => {
  resetCodebaseToolStateForTests();
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-functions-')));
  repo = path.join(base, 'repo');
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: path.join(base, 'cache'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  write('src/files.py', FOLDER);
  write('tests/test_files.py', 'def test_find_a_file_in_the_folder():\n    find = "file folder"\n');
  write('docs/files.md', '# Files\n\nFind a file in the folder.\n');
  for (let i = 0; i < 9; i++)
    write(`src/shelf${i}.py`, `def folder_shelf_${i}(file):\n    return file\n`);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  await handleCodebaseTool('holo_absorb_repo', { rootDir: repo, outputFormat: 'graph' });
});
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(base, { recursive: true, force: true });
});

it('names the function that does it, with its lines, and five at most', async () => {
  for (const query of [
    'Where does it find a file in the folder?',
    'How does it find a file in the folder?',
  ]) {
    const { functions = {} } = await ask(query);
    expect(functions['src/files.py'], query).toEqual({
      '4-8': 'find_in_folder',
      '13-14': 'remove_from_folder',
    });
    expect(Object.keys(functions)[0]).toBe('src/files.py');
    expect(Object.values(functions).flatMap((one) => Object.keys(one))).toHaveLength(5);
    expect(Object.keys(functions).filter((file) => /test|docs/.test(file))).toEqual([]);
  }
});

it('leaves it out when a value is asked for or nothing is shown', async () => {
  const value = await ask('What file is in the folder by default?');
  expect(value.results.length).toBeGreaterThan(0);
  expect(value).not.toHaveProperty('functions');
  const many = await ask('How many files can it find in the folder?');
  expect(many).not.toHaveProperty('functions');
  const none = await ask('Where does it find a KafkaBroker in the folder?');
  expect(none.results).toEqual([]);
  expect(none).not.toHaveProperty('functions');
});
