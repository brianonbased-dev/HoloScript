/** End to end: asked where something is done, the reply names the functions and their lines. */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { functionsIn } from '../engine/functions';
import { handleGraphRagTool } from './graph-rag-tools';
import { graphRAGState } from './graph-search-tools';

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
      '4-8': 'Files.find_in_folder',
      '13-14': 'Files.remove_from_folder',
    });
    expect(Object.keys(functions)[0]).toBe('src/files.py');
    expect(Object.values(functions).flatMap((one) => Object.keys(one))).toHaveLength(5);
    expect(Object.keys(functions).filter((file) => /test|docs/.test(file))).toEqual([]);
  }
});

it('names the inner function that does it, not the one around it', async () => {
  write(
    'src/room.py',
    'def prepare():\n    ready = 1\n    def paint_ceiling():\n        brush("ceiling")\n    return ready\n'
  );
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    outputFormat: 'graph',
    force: true,
  });
  const { functions } = await ask('Where does it paint the ceiling?');
  expect(functions?.['src/room.py']).toEqual({ '3-4': 'paint_ceiling' });
});

/** A file in each language, with the spans that a reader of indentation or keywords gets wrong. */
const LANGUAGES: Record<string, [text: string, functions: string[]]> = {
  'page.js': [
    'export function renderPage() {\n  const html = `\n<div>hello</div>\n`;\n  return html;\n}\n' +
      'helper(html, function (err) {\n  done(err);\n});\n',
    ['renderPage 1-6'],
  ],
  'page.py': [
    'class Page:\n    def render(self):\n        html = """\n<div>\n"""\n# note\n        return html\n        # end\n\n        # next\n    def close(self):\n        pass\n',
    ['Page.render 2-7', 'Page.close 11-12'],
  ],
  'Guard.java': [
    'class Guard {\n  void guard() {\n    synchronized (lock) {\n      go();\n    }\n  }\n' +
      '  List<String> names(int a,\n      int b) throws IOException {\n    return null;\n  }\n}\n',
    ['Guard.guard 2-6', 'Guard.names 7-10'],
  ],
  'Store.cs': [
    'class Store\n{\n    void Save()\n    {\n        using (var conn = Open()) {\n            conn.Go();\n        }\n    }\n}\n',
    ['Store.Save 3-8'],
  ],
  'Pick.kt': [
    'class Pick {\n  fun pick(answer: Int): String {\n    when (answer) {\n      1 -> return "a"\n    }\n    return "b"\n  }\n}\n',
    ['Pick.pick 2-7'],
  ],
  // One statement, two functions: neither has the lines of the whole statement.
  'mixed.js': ['const one = () => {\n    return 1;\n  },\n  two = 2;\n', []],
  'short.js': ['const one = () => 1, two = () => 2;\n', ['one 1-1', 'two 1-1']],
  'pair.js': [
    'const one = () => {\n    return 1;\n  },\n  two = () => {\n    return 2;\n  };\n',
    [],
  ],
};

it('knows the first and last line in every language, and takes no call for a function', async () => {
  for (const [file, [text]] of Object.entries(LANGUAGES)) write(`lang/${file}`, text);
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    outputFormat: 'graph',
    force: true,
  });
  const { graph } = graphRAGState().engine!;
  for (const [file, [text, functions]] of Object.entries(LANGUAGES)) {
    const found = functionsIn(graph, `lang/${file}`, text.split('\n'));
    expect(
      found.map(({ name, from, to }) => `${name} ${from}-${to}`),
      file
    ).toEqual(functions);
  }
});

it('lists them however the place is asked for', async () => {
  for (const query of [
    'Where does it find a file in the folder?',
    'How does it find a file in the folder?',
    'In which file does it find a file in the folder?',
    'Which module finds a file in the folder?',
    'What part of the code can find a file in the folder?',
    'What finds it in the folder?',
    'Show me the code to find a file in the folder',
  ])
    expect((await ask(query)).functions?.['src/files.py'], query).toMatchObject({
      '4-8': 'Files.find_in_folder',
    });
});

it('leaves it out when a value is asked for or nothing is shown', async () => {
  const value = await ask('What is the folder of a file by default?');
  expect(value.results.length).toBeGreaterThan(0);
  expect(value).not.toHaveProperty('functions');
  const many = await ask('How many files can it find in the folder?');
  expect(many).not.toHaveProperty('functions');
  const none = await ask('Where does it find a KafkaBroker in the folder?');
  expect(none.results).toEqual([]);
  expect(none).not.toHaveProperty('functions');
});
