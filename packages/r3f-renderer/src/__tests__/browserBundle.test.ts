/**
 * The Scene IR renderer must load in a browser.
 *
 * 2026-12-21 3D check: bundling HoloSceneIRRenderer for a browser failed with ~250 errors,
 * because its mesh helpers imported six small functions from @holoscript/core's front door,
 * which reaches playwright, puppeteer (via engine), onnxruntime-node and node builtins.
 * These tests bundle the renderer the way a web page gets it and pin what it may pull in.
 *
 * Core is resolved to its source, as the rest of this package's tests do (vitest.config.ts).
 * Any other @holoscript import on the path fails the bundle, so a new one is a deliberate act.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(new URL(import.meta.url).pathname);
const pkgRoot = path.resolve(here, '../..');
const coreSrc = path.resolve(pkgRoot, '../core/src');
const req = createRequire(import.meta.url);
// esbuild is tsup's own dependency (tsup is this package's build tool); no new dependency.
const esbuild = createRequire(req.resolve('tsup'))('esbuild') as typeof import('esbuild');

/** Core modules the browser path may contain, and nothing else from core. */
const CORE_ALLOWED = new Set([
  'compiler/SceneRenderHelpers.ts',
  'compiler/ProceduralGeometry.ts',
  'compiler/SceneMotion.ts',
  'compiler/SceneReactions.ts',
  'compiler/ScenePlaces.ts',
  'compiler/ScaleTexture.ts',
  'math/vec3.ts',
  'traits/MaterialTrait.ts',
  'traits/ShaderTrait.ts',
]);
const NODE_ONLY = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:playwright|playwright-core|puppeteer|puppeteer-core|@puppeteer|onnxruntime-node|ioredis)\//;

async function bundle(entry: string) {
  const plugin = {
    name: 'holoscript-workspace',
    setup(b: import('esbuild').PluginBuild) {
      b.onResolve({ filter: /^@holoscript\// }, (args) => {
        if (args.path === '@holoscript/core') return { path: path.join(coreSrc, 'index.ts') };
        if (args.path === '@holoscript/core/compiler/scene-render-helpers')
          return { path: path.join(coreSrc, 'compiler/SceneRenderHelpers.ts') };
        return { errors: [{ text: `browser path imports ${args.path} (not allowed here)` }] };
      });
    },
  };
  try {
    const result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'browser',
      format: 'esm',
      jsx: 'automatic',
      logLevel: 'silent',
      plugins: [plugin],
      external: ['react', 'react-dom', 'react/jsx-runtime', 'three', '@react-three/fiber', '@react-three/drei'],
    });
    return { errors: [] as string[], inputs: Object.keys(result.metafile!.inputs) };
  } catch (e) {
    const errors = ((e as { errors?: Array<{ text: string }> }).errors ?? []).map((x) => x.text);
    return { errors: errors.length ? errors : [String(e)], inputs: [] as string[] };
  }
}

function coreInputs(inputs: string[]): string[] {
  return inputs
    .map((f) => path.resolve(f))
    .filter((f) => f.startsWith(coreSrc + path.sep))
    .map((f) => path.relative(coreSrc, f).split(path.sep).join('/'));
}

describe('Scene IR renderer in a browser', () => {
  for (const [label, rel] of [
    ['the renderer component', 'src/components/HoloSceneIRRenderer.ts'],
    ['the package scene entry', 'src/scene.ts'],
    // Not on the scene path (only the package root offers it), but it uses the same helpers.
    ['the shader mesh component', 'src/components/ShaderMeshNode.tsx'],
  ] as const) {
    it(`${label} bundles for a browser with nothing server-only`, async () => {
      const entry = path.join(pkgRoot, rel);
      expect(fs.existsSync(entry), `${rel} exists`).toBe(true);
      const { errors, inputs } = await bundle(entry);
      expect(errors.slice(0, 5)).toEqual([]);
      expect(inputs.filter((f) => NODE_ONLY.test(f))).toEqual([]);
      expect(coreInputs(inputs).filter((f) => !CORE_ALLOWED.has(f))).toEqual([]);
      expect(coreInputs(inputs).length).toBeGreaterThan(0);
    }, 60_000);
  }

  it('the package publishes the scene entry', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
    expect(pkg.exports?.['./scene']).toEqual({ types: './dist/scene.d.ts', import: './dist/scene.js' });
    const tsup = fs.readFileSync(path.join(pkgRoot, 'tsup.config.ts'), 'utf8');
    expect(tsup).toMatch(/\bscene:\s*'src\/scene\.ts'/);
    const types = fs.readFileSync(path.join(pkgRoot, 'scripts/generate-types.mjs'), 'utf8');
    expect(types).toMatch(/scene\.d\.ts/);
  });

  it('the scene entry hands out the renderer and the trait reader', async () => {
    const mod = await import('../scene');
    expect(typeof mod.HoloSceneIRRenderer).toBe('function');
    expect(typeof mod.traitMapOf).toBe('function');
  });
});
