/**
 * The scene server entry still works after a bundler has packed it.
 *
 * 2026-12-21 (Studio start-over, Job 1 "see it"): Studio's live lock test built Studio with
 * Next and asked for a plain cube. The server answered "nothing Studio could show": the
 * parser threw "HoloCompositionParser is not a constructor". Plain Node and vitest never
 * see it, because they run every file core imports.
 *
 * Why: core's built files set up many classes lazily (247 modules in dist, each started by
 * an init call). The call that starts the scene parser lives in a shared chunk, and
 * package.json's "sideEffects" list says such chunks do nothing when loaded. A bundler that
 * trusts the list (Next's webpack, esbuild, Rollup) drops the chunk when its own exports go
 * unused, so the call never runs and the class is never made. @holoscript/core/parser
 * itself has this fault on main; this file does not change that entry (see below).
 *
 * The fix this file holds has two parts.
 * 1. @holoscript/core/compiler/scene-ir hands out parseHolo too, re-exported from the
 *    parser's own module, so the entry's built file carries the init call itself. esbuild
 *    keeps it because the entry's names are used. Re-exporting parseHolo through the parser
 *    index instead puts the init call back in the shared chunk, and the esbuild check goes red
 *    with the original error.
 * 2. The entry's built file is listed under "sideEffects". webpack (Next's bundler) goes
 *    further than esbuild: when a file is marked side-effect free and only hands names on, it
 *    takes the names straight from the chunk and never runs the file, so the init call in it
 *    is skipped and the same error comes back. Correction, 2026-12-21: an earlier note here
 *    said the listing was not needed, because a Next build answered the same with and without
 *    it. That build reused Next's cache. A clean Next build without the listing answers
 *    "nothing Studio could show", and so does the webpack check below.
 *
 * The checks bundle a small consumer as a server bundler would (the "sideEffects" list
 * obeyed), once with esbuild and once with webpack in production mode, run it, and expect a
 * parsed cube.
 *
 * Needs a built core (pnpm --filter @holoscript/core build). It FAILS, not skips, without
 * one, like package-exports-require.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not .pathname: on Windows .pathname is "/C:/...", which resolves to "C:\C:\...".
const here = path.dirname(fileURLToPath(import.meta.url));
const coreRoot = path.resolve(here, '../..');
const pkg = JSON.parse(readFileSync(path.join(coreRoot, 'package.json'), 'utf8')) as {
  exports: Record<string, { import?: string }>;
};
const req = createRequire(import.meta.url);
// esbuild is tsup's own dependency (tsup is this package's build tool); no new dependency.
const esbuild = createRequire(req.resolve('tsup'))('esbuild') as typeof import('esbuild');
// webpack reaches this package through the workspace's hoisting (.npmrc shamefully-hoist; Next
// and others bring it). Not declared here, so the webpack check fails with this message, not
// skips, if a different install layout leaves it out.
function loadWebpack(): (config: object, done: (err: Error | null, stats?: WebpackStats) => void) => void {
  try {
    return req(req.resolve('webpack'));
  } catch {
    throw new Error('webpack is not reachable from @holoscript/core; the webpack check cannot run');
  }
}
type WebpackStats = { hasErrors(): boolean; toString(preset: string): string };

/** The file a bundler reaches for @holoscript/core/compiler/scene-ir, from the exports map. */
const SCENE_IR_FILE = path.join(coreRoot, (pkg.exports['./compiler/*']?.import ?? '').replace('*', 'scene-ir'));

const CUBE = 'composition "Bundled" {\n  object "Cube" {\n    geometry: "cube"\n  }\n}';

const CONSUMER = `
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from ${JSON.stringify(SCENE_IR_FILE)};
let out;
try {
  const parsed = parseHolo(${JSON.stringify(CUBE)});
  const scene = toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast));
  out = {
    parsed: parsed.success === true,
    errors: (parsed.errors || []).length,
    meshes: JSON.stringify(scene).split('"type":"mesh"').length - 1,
  };
} catch (e) {
  out = { threw: String(e && e.message) };
}
console.log(JSON.stringify(out));
`;

function runBundled(dir: string, file: string): Record<string, unknown> {
  return JSON.parse(execFileSync(process.execPath, [path.join(dir, file)], { encoding: 'utf8', timeout: 60_000 }).trim());
}

/** Bundle the consumer for Node with webpack in production mode (as Next does), then run it. */
async function webpackAndRun(): Promise<Record<string, unknown>> {
  const webpack = loadWebpack();
  const dir = mkdtempSync(path.join(tmpdir(), 'core-webpacked-'));
  try {
    writeFileSync(path.join(dir, 'consumer.mjs'), CONSUMER);
    await new Promise<void>((resolve, reject) => {
      webpack(
        {
          mode: 'production', // turns on webpack's "sideEffects" handling
          target: 'node',
          context: dir,
          entry: path.join(dir, 'consumer.mjs'),
          output: { path: dir, filename: 'bundle.cjs' },
          devtool: false,
          optimization: { minimize: false },
          externals: { typescript: 'commonjs typescript' },
          performance: { hints: false },
          infrastructureLogging: { level: 'error' },
        },
        (err, stats) => {
          if (err) reject(err);
          else if (!stats || stats.hasErrors()) reject(new Error(stats?.toString('errors-only') ?? 'no stats'));
          else resolve();
        }
      );
    });
    return runBundled(dir, 'bundle.cjs');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Bundle the consumer for Node, then run it in its own process. */
async function bundleAndRun(obeySideEffects: boolean): Promise<Record<string, unknown>> {
  const result = await esbuild.build({
    stdin: { contents: CONSUMER, resolveDir: coreRoot, sourcefile: 'consumer.mjs', loader: 'js' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    // Loaded by its fixed name, only for @house_tape pages (HouseTapeTrait); not on this path.
    external: ['typescript'],
    ignoreAnnotations: !obeySideEffects,
    logLevel: 'silent',
  });
  const dir = mkdtempSync(path.join(tmpdir(), 'core-bundled-'));
  try {
    const file = path.join(dir, 'consumer.mjs');
    writeFileSync(file, result.outputFiles[0].text);
    return runBundled(dir, 'consumer.mjs');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('@holoscript/core/compiler/scene-ir after a bundler packs it', () => {
  it('core is built', () => {
    expect(existsSync(SCENE_IR_FILE), `build core first: ${SCENE_IR_FILE}`).toBe(true);
  });

  it('parses and compiles a cube when the bundler obeys the "sideEffects" list', async () => {
    expect(await bundleAndRun(true)).toEqual({ parsed: true, errors: 0, meshes: 1 });
  }, 120_000);

  it('control: the same consumer works when the bundler ignores the list', async () => {
    expect(await bundleAndRun(false)).toEqual({ parsed: true, errors: 0, meshes: 1 });
  }, 120_000);

  it('parses and compiles a cube after webpack packs it in production mode, as Next does', async () => {
    expect(await webpackAndRun()).toEqual({ parsed: true, errors: 0, meshes: 1 });
  }, 120_000);

});
