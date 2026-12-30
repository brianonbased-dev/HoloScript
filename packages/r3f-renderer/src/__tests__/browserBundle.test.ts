/**
 * The Scene IR renderer must load in a browser.
 *
 * 2026-12-21 3D check: bundling HoloSceneIRRenderer for a browser failed with ~250 errors,
 * because its mesh helpers imported six small functions from @holoscript/core's front door,
 * which reaches playwright, puppeteer (via engine), onnxruntime-node and node builtins.
 * These tests bundle the renderer the way a web page gets it and pin what it may pull in.
 *
 * Core is resolved to its source, as the rest of this package's tests do (vitest.config.ts).
 * So is the house physics (2026-12-24), for things that fall: its rigid bodies and nothing else.
 * Any other @holoscript import on the path fails the bundle, so a new one is a deliberate act.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(new URL(import.meta.url).pathname);
const pkgRoot = path.resolve(here, '../..');
const coreSrc = path.resolve(pkgRoot, '../core/src');
const engineSrc = path.resolve(pkgRoot, '../engine/src');
const req = createRequire(import.meta.url);
// esbuild is tsup's own dependency (tsup is this package's build tool); no new dependency.
const esbuild = createRequire(req.resolve('tsup'))('esbuild') as typeof import('esbuild');

/** Core modules the browser path may contain, and nothing else from core. */
const CORE_ALLOWED = new Set([
  'compiler/SceneRenderHelpers.ts',
  'compiler/ProceduralGeometry.ts',
  'compiler/SceneMotion.ts',
  'compiler/SceneAnimation.ts', // sums only: it imports SceneMotion and easing
  'runtime/easing.ts', // sums only: it imports nothing
  'compiler/SceneReactions.ts',
  'compiler/ScenePlaces.ts',
  'compiler/CutShape.ts', // arithmetic only: it imports nothing
  'compiler/SceneParts.ts', // arithmetic only: it imports nothing
  'compiler/SceneShapes.ts', // words only: it imports nothing
  'compiler/SceneWays.ts',
  'compiler/ScaleTexture.ts',
  'math/vec3.ts',
  'traits/MaterialTrait.ts',
  'traits/ShaderTrait.ts',
  'traits/ways/ViewsAndMoves.ts',
]);
/** Engine modules it may contain: the house physics for rigid bodies. */
const ENGINE_ALLOWED = new Set([
  'physics/PhysicsWorldImpl.ts',
  'physics/PhysicsBody.ts',
  'physics/PhysicsTypes.ts',
  'physics/ConstraintSolver.ts',
  'physics/constraint-impulse.ts',
  'physics/IslandDetector.ts',
]);
const NODE_ONLY = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:playwright|playwright-core|puppeteer|puppeteer-core|@puppeteer|onnxruntime-node|ioredis)\//;

/**
 * The files whose code ends up in the bundle. The engine is held to these: its physics entry names
 * many more, which are looked at and left out. Core and Node-only code may not even be looked at.
 */
function used(metafile: import('esbuild').Metafile): string[] {
  return Object.values(metafile.outputs).flatMap((out) =>
    Object.entries(out.inputs).flatMap(([file, { bytesInOutput }]) => (bytesInOutput > 0 ? [file] : []))
  );
}

async function bundle(entry: string) {
  const plugin = {
    name: 'holoscript-workspace',
    setup(b: import('esbuild').PluginBuild) {
      b.onResolve({ filter: /^@holoscript\// }, (args) => {
        if (args.path === '@holoscript/core') return { path: path.join(coreSrc, 'index.ts') };
        if (args.path === '@holoscript/core/compiler/scene-render-helpers')
          return { path: path.join(coreSrc, 'compiler/SceneRenderHelpers.ts') };
        // As its package.json says, so that only what is used comes along.
        if (args.path === '@holoscript/engine/physics')
          return { path: path.join(engineSrc, 'physics/index.ts'), sideEffects: false };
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
      loader: { '.wgsl': 'text' },
      plugins: [plugin],
      external: ['react', 'react-dom', 'react/jsx-runtime', 'three', '@react-three/fiber', '@react-three/drei'],
    });
    return { errors: [] as string[], inputs: Object.keys(result.metafile!.inputs), sent: used(result.metafile!) };
  } catch (e) {
    const errors = ((e as { errors?: Array<{ text: string }> }).errors ?? []).map((x) => x.text);
    return { errors: errors.length ? errors : [String(e)], inputs: [] as string[], sent: [] as string[] };
  }
}

function inputsFrom(src: string, inputs: string[]): string[] {
  return inputs
    .map((f) => path.resolve(f))
    .filter((f) => f.startsWith(src + path.sep))
    .map((f) => path.relative(src, f).split(path.sep).join('/'));
}
const coreInputs = (inputs: string[]) => inputsFrom(coreSrc, inputs);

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
      const { errors, inputs, sent } = await bundle(entry);
      expect(errors.slice(0, 5)).toEqual([]);
      expect(inputs.filter((f) => NODE_ONLY.test(f))).toEqual([]);
      expect(coreInputs(inputs).filter((f) => !CORE_ALLOWED.has(f))).toEqual([]);
      expect(inputsFrom(engineSrc, sent).filter((f) => !ENGINE_ALLOWED.has(f))).toEqual([]);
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
