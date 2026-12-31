/** As an agent sees it: ask what breaks in a Python project when one function changes. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';

const saved = { ...process.env };
const made: string[] = [];
const FILES: Record<string, string> = {
  'src/shop/__init__.py': 'from .cart import Cart as Cart\nfrom .tax import rate\n',
  'src/shop/tax.py': [
    'def rate(country):',
    '    return lookup(country)',
    '',
    'def lookup(country):',
    '    """Never calls total or unused."""',
    '    return 1',
    '',
    'def unused():',
    '    return 0',
    '',
    'def started():',
    '    return 2',
  ].join('\n'),
  'src/shop/cart.py': [
    'from .tax import rate',
    '',
    'class Base:',
    '    def total(self):',
    '        return self._sum()',
    '    def _sum(self):',
    '        return 0',
    '',
    'class Cart(Base):',
    '    def __init__(self, country):',
    '        self.country = country',
    '    def _sum(self):',
    '        return rate(self.country)',
  ].join('\n'),
  'src/shop/late.py': 'from . import tax\n\nREADY = tax.started()\n',
  'src/shop/report.py':
    'from .cart import Base\n\ndef report(cart: Base):\n    return cart.total()\n',
  'src/shop/reader.py': [
    'from .tax import lookup',
    '',
    'class Reader:',
    '    def __init__(self):',
    '        self.at = 0',
    '    def get(self):',
    '        return 1',
    '    def total(self):',
    '        return 2',
    '',
    'def check(value, lookup=None):',
    '    if isinstance(value, Reader):',
    '        return lookup',
  ].join('\n'),
  'tests/conftest.py': [
    'import pytest',
    'from shop import Cart',
    '',
    '@pytest.fixture',
    'def cart():',
    '    return Cart("nl")',
  ].join('\n'),
  'tests/test_total.py': 'def test_total(cart):\n    assert cart.total() == 1\n',
  'tests/test_late.py': 'import shop.late\n\ndef test_late():\n    assert True\n',
  'tests/test_check.py': [
    'from shop.reader import check',
    '',
    'def test_check(data):',
    '    assert check(data.get(1)) is None',
  ].join('\n'),
  'tests/test_reader.py': [
    'from shop.reader import Reader',
    '',
    'def test_reader():',
    '    reader = Reader()',
    '    assert reader.total() == 2',
    '    assert reader.get() == 1',
  ].join('\n'),
};

beforeAll(async () => {
  const tmp = (name: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
    made.push(dir);
    return dir;
  };
  const repo = tmp('holoabsorb-python-impact-');
  for (const [file, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.join(repo, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), `${text.trimEnd()}\n`);
  }
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-python-impact-cache-'),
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

interface Reply {
  affectedFiles: string[];
  affectedCount: number;
  notShown?: number;
  hint?: string;
  alsoNamed?: string[];
}
const ask = async (changedSymbol: string, more = {}): Promise<Reply> =>
  (await handleCodebaseTool('holo_impact_analysis', { changedSymbol, ...more })) as Reply;
const tests = ({ affectedFiles }: Reply): string[] =>
  affectedFiles.filter((file) => /test_\w+\.py$/.test(file)).map((file) => path.basename(file));

it('follows a function through others, a parent class and a test fixture', async () => {
  // lookup < rate < Cart._sum < Base.total < test_total, which gets its cart from conftest.py.
  const reply = await ask('lookup');
  expect(tests(reply)).toEqual(['test_total.py']);
  expect(reply.affectedFiles[0]).toBe('src/shop/tax.py');
});

it('finds what runs when an object is made, and when a file loads', async () => {
  expect(tests(await ask('__init__', { symbolOwner: 'Cart' }))).toEqual(['test_total.py']);
  expect(tests(await ask('started'))).toEqual(['test_late.py']);
});

it('does not take a word for a use', async () => {
  // test_check.py has a parameter named lookup, a type check and a dict's get: none runs these.
  expect(tests(await ask('lookup'))).not.toContain('test_check.py');
  for (const name of ['__init__', 'get'])
    expect(tests(await ask(name, { symbolOwner: 'Reader' }))).toEqual(['test_reader.py']);
  expect(tests(await ask('total', { symbolOwner: 'Reader' }))).toEqual(['test_reader.py']);
  expect(tests(await ask('total', { symbolOwner: 'Base' }))).toEqual(['test_total.py']);
});

it('says when it means several, shows no more than asked, and never calls silence proof', async () => {
  const both = await ask('total');
  expect(both.alsoNamed).toEqual([
    'src/shop/cart.py: Base.total',
    'src/shop/reader.py: Reader.total',
  ]);
  expect(tests(await ask('total', { symbolFile: 'src/shop/reader.py' }))).toEqual([
    'test_reader.py',
  ]);
  const one = await ask('lookup', { maxAffectedFiles: 1 });
  expect(one.affectedFiles).toHaveLength(1);
  expect(one.notShown).toBe(one.affectedCount - 1);
  expect(await ask('unused')).toMatchObject({
    affectedCount: 0,
    hint: expect.stringContaining('not proof'),
  });
  expect((await ask('nowhere')).hint).toContain('defines nothing by that name');
});

it('follows Python imports from a changed file too', async () => {
  const reply = (await handleCodebaseTool('holo_impact_analysis', {
    changedFiles: ['src/shop/tax.py'],
  })) as { impactByCommunity: Record<string, string[]> };
  const files = Object.values(reply.impactByCommunity).flat();
  expect(files).toEqual(expect.arrayContaining(['src/shop/cart.py', 'tests/conftest.py']));
});
