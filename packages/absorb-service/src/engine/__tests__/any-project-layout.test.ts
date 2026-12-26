/**
 * HoloAbsorb reads any project, so nothing here may depend on HoloScript's own
 * folder names. The fixture is a shop whose packages happen to be called `core`
 * and `studio`, the names HoloAbsorb used to treat as a compiler and a renderer.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { HoloEmbedEncoder } from '@holoscript/holoembed';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from '../../mcp/codebase-tools';
import { BrainCoordNodeMapper } from '../BrainCoordNodeMapper';
import { readPackageDomains } from '../package-domains';
import { StructuralEmbeddingProvider } from '../providers/StructuralEmbeddingProvider';
import type { ExternalSymbolDefinition } from '../types';

const dirs: string[] = [];
const envBefore = process.env.HOLOSCRIPT_CACHE_DIR;

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-any-project-'));
  dirs.push(dir);
  return dir;
}

function shop(manifest: unknown): string {
  const root = tempDir();
  const write = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write('package.json', typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
  write('packages/core/src/basket.ts', 'export function addToBasket(n: number) { return n; }\n');
  write('packages/studio/src/booking.ts', 'export function bookPhoto(n: number) { return n; }\n');
  return root;
}

afterEach(() => {
  resetCodebaseToolStateForTests();
  if (envBefore === undefined) delete process.env.HOLOSCRIPT_CACHE_DIR;
  else process.env.HOLOSCRIPT_CACHE_DIR = envBefore;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Absorb for real, then read each symbol's place on the map from the saved graph. */
async function absorbedPlaces(root: string): Promise<Record<string, [number, number, number]>> {
  const cacheDir = tempDir();
  process.env.HOLOSCRIPT_CACHE_DIR = cacheDir;
  const reply = (await handleCodebaseTool('holo_absorb_repo', {
    rootDir: root,
    force: true,
    outputFormat: 'stats',
  })) as { error?: string };
  expect(reply.error).toBeUndefined();
  const files = (fs.readdirSync(cacheDir, { recursive: true }) as string[]).filter((f) =>
    f.endsWith('.json')
  );
  const found: Record<string, [number, number, number]> = {};
  const visit = (value: unknown): void => {
    if (typeof value === 'string' && value.includes('nodePositions')) visit(JSON.parse(value));
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'nodePositions' && child) {
        for (const [symbol, place] of Object.entries(child)) {
          const name = /addToBasket|bookPhoto/.exec(symbol)?.[0];
          if (name) found[name] = place as [number, number, number];
        }
      } else visit(child);
    }
  };
  for (const file of files) {
    visit(JSON.parse(fs.readFileSync(path.join(cacheDir, file), 'utf8')));
  }
  expect(Object.keys(found).sort()).toEqual(['addToBasket', 'bookPhoto']);
  return found;
}

describe('the code map', () => {
  const at = (domain: string) => new BrainCoordNodeMapper().domainCentroid(domain);

  it('does not label a stranger’s packages with HoloScript’s meanings', async () => {
    const places = await absorbedPlaces(shop({ name: 'shop' }));
    expect(places).toEqual({ addToBasket: at('coordination'), bookPhoto: at('coordination') });
  });

  it('uses the meanings the scanned project states', async () => {
    const places = await absorbedPlaces(
      shop({ holoabsorb: { packageDomains: { 'packages/core': 'storage' } } })
    );
    expect(places).toEqual({ addToBasket: at('storage'), bookPhoto: at('coordination') });
  });

  it('matches whole package names, closest package first', () => {
    const mapper = new BrainCoordNodeMapper({
      'packages/core': 'compiler',
      './Packages\\Core/Nested/': 'physics',
      'packages/odd': 'no-such-domain',
      '': 'physics',
    });
    expect(mapper.detectDomain('packages/core/src/a.ts')).toBe('compiler');
    expect(mapper.detectDomain('packages/core-types/src/a.ts')).toBe('coordination');
    expect(mapper.detectDomain('packages/odd/src/a.ts')).toBe('coordination');
    expect(
      new BrainCoordNodeMapper({ 'a/b': 'physics', a: 'compiler' }).detectDomain('a/b/c.ts')
    ).toBe('physics');
    expect(
      new BrainCoordNodeMapper({ a: 'compiler', 'a/b': 'physics' }).detectDomain('a/b/c.ts')
    ).toBe('physics');
  });

  it.each([['not json'], ['null'], ['[]'], ['{"holoabsorb":{"packageDomains":["x"]}}']])(
    'reads the unusable package.json %s as nothing stated',
    (text) => expect(readPackageDomains(shop(text))).toEqual({})
  );

  it('keeps only text values, and survives a missing package.json', () => {
    const root = shop({ holoabsorb: { packageDomains: { a: 'storage', b: 7 } } });
    expect(readPackageDomains(root)).toEqual({ a: 'storage' });
    expect(readPackageDomains(tempDir())).toEqual({});
  });
});

describe('package slots in vectors', () => {
  const symbol = (filePath: string): ExternalSymbolDefinition => ({
    name: 'f',
    type: 'function',
    language: 'typescript',
    visibility: 'public',
    filePath,
    line: 1,
    column: 0,
    isExported: true,
  });
  const structural = new StructuralEmbeddingProvider();
  const encoder = new HoloEmbedEncoder();
  const slots = (vec: Float32Array) =>
    [...vec.slice(0, 6)].map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);

  it('gives every package a slot, whoever owns it', () => {
    for (const file of ['packages/basket/a.ts', 'apps/web/a.ts', 'crates/parser/a.rs']) {
      expect(slots(structural.embedSymbol(symbol(file)))).toHaveLength(1);
    }
    expect(slots(structural.embedSymbol(symbol('src/a.ts')))).toEqual([]);
  });

  it('keeps one package in one slot and spreads different packages out', () => {
    const slotOf = (file: string) => slots(structural.embedSymbol(symbol(file)))[0];
    expect(slotOf('packages/basket/src/deep/b.ts')).toBe(slotOf('packages/basket/a.ts'));
    const used = new Set(Array.from({ length: 60 }, (_, i) => slotOf(`packages/p${i}/a.ts`)));
    expect(used.size).toBe(6);
  });

  it('agrees between the two copies of the rule', () => {
    const files = ['packages/core/a.ts', 'packages/basket/a.ts', 'apps/web/a.ts', 'services/x/a.ts',
      'libs/x/a.ts', 'modules/x/a.ts', 'crates/x/a.rs', 'C:\\work\\packages\\x\\a.ts', 'src/a.ts']; // prettier-ignore
    for (const file of files) {
      expect(slots(encoder.encode(symbol(file))), file).toEqual(
        slots(structural.embedSymbol(symbol(file)))
      );
      const text = `name\nfile: ${file}`;
      expect(slots(encoder.encodeText(text)), file).toEqual(slots(structural.embedText(text)));
      expect(slots(structural.embedText(text)), file).toEqual(
        slots(structural.embedSymbol(symbol(file)))
      );
    }
  });
});
