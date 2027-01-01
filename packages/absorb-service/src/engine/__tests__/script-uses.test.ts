/** Who uses a JavaScript or TypeScript function, read from the names in the code. */
import { expect, it } from 'vitest';
import { ScriptUses } from '../script-uses';

type Files = Record<string, string>;
const graphOf = (names: string[]) => ({
  getFilePaths: () => names,
  getSymbolsInFile: () => [],
  getImportsOf: () => [],
});

/** The files that use `Owner.name` or `name`; with `among`, those of them likely to run it. */
async function usersOf(files: Files, symbol: string, among?: string[]): Promise<string[]> {
  const uses = await ScriptUses.read(graphOf(Object.keys(files)), async (file) =>
    (files[file] ?? '').split('\n')
  );
  const [name, owner] = symbol.split('.').reverse();
  const parts = uses?.find(name, owner) ?? [];
  expect(parts, `${symbol} is defined`).not.toEqual([]);
  if (among) return uses?.likely(parts, new Set(among)) ?? [];
  return (uses?.filesUsing(parts) ?? []).sort();
}

const BRANCHES: Record<string, string> = {
  if: 'if (n) rare()',
  else: 'if (n) { n++ } else rare()',
  'the sides of ?:': 'return n ? rare() : 0',
  case: 'switch (n) { case 1: rare() }',
  default: 'switch (n) { case 1: break; default: rare() }',
  catch: 'try { n++ } catch { rare() }',
  '&&': 'return n && rare()',
  '??': 'return n ?? rare()',
};
it.each(Object.entries(BRANCHES))('doubts a use behind %s', async (_, code) => {
  const files = {
    'src/a.ts': `export const rare = () => 1\nexport function some(n) { ${code} }\nexport function more(n) { if (n) some(n) }`,
    'test/direct.ts': "import { rare } from '../src/a'\nit('', () => { rare() })",
    'test/some.ts': "import { some } from '../src/a'\nit('', () => { some(1) })",
    'test/more.ts': "import { more } from '../src/a'\nit('', () => { more(1) })",
  };
  const tests = Object.keys(files).slice(1);
  expect((await usersOf(files, 'rare')).slice(1)).toEqual(tests.sort());
  // One doubt is half as sure, two are less than that.
  expect(await usersOf(files, 'rare', tests)).toEqual(['test/direct.ts', 'test/some.ts']);
  // With nothing surer, the least sure stays.
  expect(await usersOf(files, 'rare', ['test/more.ts'])).toEqual(['test/more.ts']);
});

it('doubts what comes after a way out, is handed over, or only shares a name', async () => {
  const chain = (body: string) => ({
    'src/a.ts': `export const rare = () => 1\nexport function some(n, on) { ${body} }`,
    'test/direct.ts': "import { rare } from '../src/a'\nit('', () => { rare() })",
    'test/some.ts': "import { some } from '../src/a'\nit('', () => { some(1) })",
  });
  const likely = (body: string) => usersOf(chain(body), 'rare', ['test/direct.ts', 'test/some.ts']);
  const both = ['test/direct.ts', 'test/some.ts'];
  const out = 'if (n > 1) return; ';
  // Each leaves 0.8: three are still more than half, four are not.
  expect(await likely(`${out.repeat(3)} rare()`)).toEqual(both);
  expect(await likely(`${out.repeat(4)} rare()`)).toEqual(['test/direct.ts']);
  expect(await likely(`${out.repeat(3)} on(() => rare())`)).toEqual(['test/direct.ts']);
  // What the condition itself asks always runs.
  expect(await likely(`${out} if (rare()) n++`)).toEqual(both);
  // Of two uses the surer one counts.
  expect(await likely('rare(); if (n) { if (n > 1) rare() }')).toEqual(both);

  const names = {
    'src/a.js': ['a', 'b', 'c']
      .map((one) => `const ${one} = exports.${one} = {}\n${one}.send = function () { return 1 }`)
      .join('\n'),
    'test/any.js': 'module.exports = (thing) => { thing.send() }',
    'test/known.js': "const { a } = require('../src/a')\nit('', () => { a.send() })",
  };
  const tests = ['test/any.js', 'test/known.js'];
  expect(await usersOf(names, 'send')).toEqual(['src/a.js', ...tests]);
  expect(await usersOf(names, 'send', tests)).toEqual(['test/known.js']);

  // A call on the parent may mean any of its children.
  const kin = {
    'src/a.ts': ['B', 'C', 'D'].reduce(
      (code, name) => `${code}\nexport class ${name} extends A { run() { return 1 } }`,
      'export class A { run() { return 0 } }'
    ),
    'test/child.ts': "import { B } from '../src/a'\nit('', () => { new B().run() })",
    'test/parent.ts': "import { A } from '../src/a'\nconst go = (a: A) => { a.run() }",
  };
  expect(await usersOf(kin, 'B.run')).toEqual(['test/child.ts', 'test/parent.ts']);
  expect(await usersOf(kin, 'B.run', ['test/child.ts', 'test/parent.ts'])).toEqual([
    'test/child.ts',
  ]);
});

it('follows a function through others and through a file that passes it on', async () => {
  const files = {
    'src/price.ts':
      'export function round(n: number) { return n }\nexport const tax = (n: number) => round(n)\nexport const free = () => 0',
    'src/index.ts': "export { tax as vat, free } from './price.js'",
    'test/tax.test.ts': "import { vat } from '../src/index.js'\nit('adds', () => { vat(1) })",
    'test/free.test.ts': "import { free } from '../src'\nit('is free', () => { free() })",
    'test/word.test.ts': "import '../src'\n// round\nconst word = 'round'\nit(word, () => {})",
  };
  expect(await usersOf(files, 'round')).toEqual(['src/price.ts', 'test/tax.test.ts']);
});

it('knows whose method a call means, also on a class built on another', async () => {
  const files = {
    'src/shapes.ts': [
      'export class Shape { area() { return 0 } name() { return this.area() } }',
      'export class Square extends Shape { area() { return 4 } }',
      'export class Field { area() { return 9 } }',
      'export const make = () => new Square()',
    ].join('\n'),
    'test/square.test.ts': "import { make } from '../src/shapes'\nit('', () => { make().area() })",
    'test/shape.test.ts':
      "import { Shape } from '../src/shapes'\nit('', () => { new Shape().name() })",
    'test/field.test.ts':
      "import { Field } from '../src/shapes'\nit('', () => { new Field().area() })",
  };
  expect(await usersOf(files, 'Square.area')).toEqual([
    'src/shapes.ts',
    'test/shape.test.ts',
    'test/square.test.ts',
  ]);
  expect(await usersOf(files, 'Field.area')).toEqual(['test/field.test.ts']);
});

it('counts every method of a name when the object has no known type, but not a package’s', async () => {
  const files = {
    'lib/app.js': 'const app = module.exports = {}\napp.send = function send() {}',
    'test/any.js': 'module.exports = (thing) => { thing.send() }',
    'test/package.js': "const mail = require('mailer')\nmail.send()\nexpect(1).send()",
  };
  expect(await usersOf(files, 'send')).toEqual(['test/any.js']);
});

it('follows CommonJS: a folder with a slash, a whole file as one thing, two names for one function', async () => {
  const files = {
    'index.js': "module.exports = require('./lib/main')",
    'lib/main.js': [
      "var set = require('./set')",
      'exports = module.exports = create',
      'function create() { return set }',
      'exports.set = set',
    ].join('\n'),
    'lib/set.js': 'var set = module.exports = {}\nset.header = set.field = function () {}',
    'test/make.js': "var make = require('../')\nit('', function () { make() })",
    'test/field.js': "var set = require('../lib/set')\nit('', function () { set.field() })",
    'test/header.js': "var set = require('../lib/set')\nit('', function () { set.header() })",
  };
  expect(await usersOf(files, 'create')).toContain('test/make.js');
  expect(await usersOf(files, 'header')).toContain('test/field.js');
  expect(await usersOf(files, 'field')).toContain('test/header.js');
});

it('counts a method that an interface or a pulled-out name stands for', async () => {
  const files = {
    'src/box.ts':
      'export interface Can { open(): void }\nexport class Box implements Can { open() {} shut() {} }',
    'src/use.ts': "import type { Can } from './box'\nexport const use = (one: Can) => one.open()",
    'src/pull.ts':
      "import { Box } from './box'\nexport function pull(box: Box) { const { shut } = box; return shut }",
  };
  expect(await usersOf(files, 'Box.open')).toEqual(['src/use.ts']);
  expect(await usersOf(files, 'Box.shut')).toEqual(['src/pull.ts']);
});

it('counts a file’s load, and the routes it sets up, for all who load it', async () => {
  const files = {
    'src/set.ts':
      'export function early() {}\nexport function route() {}\nexport function late() {}',
    'src/main.ts': [
      "import { early, late, route } from './set'",
      'early()',
      "web.get('/pay', () => route())",
      'export const later = () => late()',
      'export const plain = 2',
    ].join('\n'),
    'test/plain.test.ts': "import { plain } from '../src/main'\nit('', () => { plain })",
    'test/type.test.ts': "import type { Any } from '../src/nothing'\nit('', () => {})",
  };
  for (const name of ['early', 'route'])
    expect(await usersOf(files, name)).toEqual(['src/main.ts', 'test/plain.test.ts']);
  expect(await usersOf(files, 'late')).toEqual(['src/main.ts']);
});

it('takes super.run() for the method of the parent, not the class’s own', async () => {
  const files = {
    'src/job.ts': 'export class Job { run() {} }',
    'src/long.ts':
      "import { Job } from './job'\nexport class Long extends Job { run() {} again() { super.run() } }",
    'test/long.test.ts': "import { Long } from '../src/long'\nit('', () => { new Long().run() })",
  };
  expect(await usersOf(files, 'Long.run')).toEqual(['test/long.test.ts']);
  expect(await usersOf(files, 'Job.run')).toContain('src/long.ts');
});

it('counts who makes an object for its constructor, and for a method nobody names', async () => {
  const files = {
    'src/job.ts': [
      'export class Job { constructor() {} run() { return 1 } onStop() {} }',
      'export class Long extends Job { again() { return super.run() } }',
      'export const tools = { fix() {}, "keep": () => 1 }',
    ].join('\n'),
    'test/job.test.ts': "import { Long } from '../src/job'\nit('', () => { host(new Long()) })",
    'src/kind.js': 'export const kind = (one) => one.constructor.name',
    'test/tools.test.ts': "import { tools } from '../src/job'\nit('', () => { host(tools) })",
  };
  for (const name of ['Job.constructor', 'Job.onStop'])
    expect(await usersOf(files, name), name).toContain('test/job.test.ts');
  expect(await usersOf(files, 'tools.fix')).toEqual(['test/tools.test.ts']);
});

it('finds files by package name, by built path and by short folder name', async () => {
  const files = {
    'packages/ui/package.json': JSON.stringify({
      name: '@house/ui',
      exports: { '.': './dist/main.js', './*': { import: './dist/parts/*.js' } },
    }),
    'packages/ui/src/main.ts': 'export function draw() {}',
    'packages/ui/src/parts/door.ts': 'export function door() {}',
    'packages/app/tsconfig.json':
      '{ // short names\n "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    'packages/app/src/deep/one.ts': 'export function one() {}',
    'packages/app/src/a.ts': "import { draw } from '@house/ui'\nexport const a = () => draw()",
    'packages/app/src/b.ts': "import { door } from '@house/ui/door'\nexport const b = () => door()",
    'packages/app/src/c.ts': "import { one } from '@/deep/one'\nexport const c = () => one()",
  };
  expect(await usersOf(files, 'draw')).toEqual(['packages/app/src/a.ts']);
  expect(await usersOf(files, 'door')).toEqual(['packages/app/src/b.ts']);
  expect(await usersOf(files, 'one')).toEqual(['packages/app/src/c.ts']);
});

it('opens a folder where its package.json says and what is built from its source, also when two packages have one name', async () => {
  const files = {
    'package.json': '{ "name": "web", "main": "lib/application.js" }',
    'examples/package.json': '{ "name": "web" }',
    'examples/index.js': "import { start } from '../src/application'",
    'src/application.ts': 'export function start() {}',
    'tests/unit/app/start.test.js':
      "const { start } = require('../../..')\nit('', () => { start() })",
  };
  Object.assign(files, {
    'tests/named.test.js': "import { start } from 'web'\nit('', () => { start() })",
    'tests/built.test.js':
      "const { start } = require('../lib/application')\nit('', () => { start() })",
  });
  expect(await usersOf(files, 'start')).toEqual([
    'tests/built.test.js',
    'tests/named.test.js',
    'tests/unit/app/start.test.js',
  ]);
});

it('does not read a project that is too large, and gives the count', async () => {
  const names = Array.from({ length: 2_001 }, (_, i) => `src/${i}.ts`);
  const read = async (): Promise<string[]> => {
    throw new Error('no file is to be read');
  };
  expect(await ScriptUses.read(graphOf(names), read)).toBeUndefined();
  expect(ScriptUses.tooMany(graphOf(names))).toBe(2_001);
  expect(ScriptUses.tooMany(graphOf(names.slice(1)))).toBeUndefined();
});
