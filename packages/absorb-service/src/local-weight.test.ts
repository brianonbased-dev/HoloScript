/**
 * What a change to the local door drags in: every file it reaches in any house package, types and
 * lazy imports included. The plan's budget is 250 files and 5 MB; it stood at 2,249 files.
 */
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const packages = path.resolve(__dirname, '../..');

/**
 * Each file named by an import, export or `require`, and whether one is named only at run time.
 * Read from the parsed file: `ts.preProcessFile` is quicker, and stops seeing imports after a
 * line such as `${text.replace(/"/g, '\\"')}`.
 */
function named(source: string): { files: string[]; atRunTime: boolean } {
  const files: string[] = [];
  let atRunTime = false;
  const visit = (node: ts.Node): void => {
    let from: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) from = node.moduleSpecifier;
    else if (ts.isExternalModuleReference(node)) from = node.expression;
    else if (ts.isImportTypeNode(node))
      from = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument;
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    )
      from = node.arguments[0];
    if (from && ts.isStringLiteralLike(from)) files.push(from.text);
    else if (from) atRunTime = true;
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('it.ts', source, ts.ScriptTarget.Latest, true));
  return { files, atRunTime };
}

function weigh(doors: string[]) {
  const reached = new Set<string>();
  const atRunTime: string[] = [];
  const find = (base: string) =>
    [base, `${base}.ts`, path.join(base, 'index.ts')].find(
      (file) => fs.existsSync(file) && fs.statSync(file).isFile()
    );
  const visit = (file: string): void => {
    if (reached.has(file)) return;
    reached.add(file);
    if (!file.endsWith('.ts')) return;
    const found = named(fs.readFileSync(file, 'utf-8'));
    if (found.atRunTime) atRunTime.push(path.relative(packages, file));
    for (const name of found.files) {
      const house = /^@holoscript\/([^/]+)(?:\/(.+))?$/.exec(name);
      if (!house && !name.startsWith('.')) continue;
      const base = house
        ? path.join(packages, house[1], 'src', house[2] ?? 'index')
        : path.resolve(path.dirname(file), name);
      const target = find(base.replace(/\.js$/, ''));
      if (!target) throw new Error(`${file} imports ${name}, which this check cannot follow`);
      visit(target);
    }
  };
  for (const door of doors) visit(path.join(__dirname, door));
  const files = [...reached];
  return {
    files: files.length,
    megabytes: files.reduce((sum, file) => sum + fs.statSync(file).size, 0) / 1e6,
    packages: [...new Set(files.map((f) => path.relative(packages, f).split(path.sep)[0]))].sort(),
    atRunTime: atRunTime.sort(),
  };
}

it('keeps the local door light enough to work on alone', () => {
  // Background workers are started by file name, so no import leads to them.
  const workers = fs
    .readdirSync(path.join(__dirname, 'engine/workers'))
    .filter((file) => /-worker\.ts$/.test(file))
    .map((file) => `engine/workers/${file}`);
  expect(workers).toEqual(['engine/workers/embedding-worker.ts', 'engine/workers/parse-worker.ts']);
  const { files, megabytes, packages: reached, atRunTime } = weigh(['local.ts', ...workers]);
  expect(reached).toEqual([
    'absorb-service',
    'agent-protocol',
    'core',
    'holoembed',
    'meaning',
    'snn-webgpu',
  ]);
  expect(files).toBeLessThanOrEqual(250);
  expect(megabytes).toBeLessThan(5);
  // What only a running program can name: npm's language grammars, and the compiled .hs checker.
  expect(atRunTime).toEqual([
    'absorb-service/src/engine/AdapterManager.ts',
    'core/src/parser/hsplusRustTypeCheck.ts',
  ]);
});

it.each([
  ["import a from './a';"],
  ["import type { A } from './a';"],
  ["export * from './a';"],
  ["const a = await import('./a');"],
  ["const a = require('./a');"],
  ["let a: typeof import('./a');"],
  ["import a = require('./a');"],
])('sees %s below a line that hides it from a quicker reader', (line) => {
  const hides = 'function q(v) {\n  return `"${v.replace(/"/g, \'\\\\"\')}"`;\n}\n';
  expect(ts.preProcessFile(`${hides}${line}`).importedFiles).toEqual([]);
  expect(named(`${hides}${line}`)).toEqual({ files: ['./a'], atRunTime: false });
});

it('notices a file that only a running program can name', () => {
  expect(named('await import(path);').atRunTime).toBe(true);
});
