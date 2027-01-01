/**
 * A web server can compile a scene without loading the rest of core.
 *
 * 2026-12-21 (Studio start-over, Job 1 "see it"): Studio's build route compiles the house AI's
 * scene on the server. Importing SceneIRCompiler from @holoscript/core/compiler loads every
 * compiler in core; that entry reaches @holoscript/framework's agents and references Python
 * scripts by relative path, so Next refused to bundle the route (3 "Module not found" errors).
 * @holoscript/core/compiler/scene-ir carries the scene compiler alone (and the scene parser,
 * see src/__tests__/package-exports-bundled.test.ts). These tests bundle it the way a server
 * gets it and pin what it may pull in.
 */
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not .pathname: on Windows .pathname is "/C:/...", which resolves to "C:\C:\...".
const here = path.dirname(fileURLToPath(import.meta.url));
const coreRoot = path.resolve(here, '../../..');
const coreSrc = path.join(coreRoot, 'src');
const ENTRY = path.join(coreSrc, 'compiler/SceneIREntry.ts');
const req = createRequire(import.meta.url);
// esbuild is tsup's own dependency (tsup is this package's build tool); no new dependency.
const esbuild = createRequire(req.resolve('tsup'))('esbuild') as typeof import('esbuild');

/**
 * The only Node built-ins the scene path may use, and the files allowed to use them. crypto, path
 * and util come from the compiler's identity layer (hashing, resource names). node:module is the
 * one module loader: HouseTapeTrait loads the TypeScript parser by its fixed name, only when a
 * @house_tape page is compiled; CompilerBase imports that file, which puts it on this path.
 *
 * Two more came with joinScene (2026-12-30, Estate ruling on the living jar), through the `.hsplus`
 * parser: ParseCache hashes text with crypto and does nothing else with it, and hsplusRustTypeCheck
 * loads one fixed in-house module, @holoscript/wasm/node.
 */
const BUILTINS_ALLOWED: Record<string, RegExp> = {
  crypto: /^(?:compiler\/|parser\/ParseCache\.ts$)/,
  path: /^compiler\/identity\//,
  util: /^compiler\/identity\//,
  module: /^(?:traits\/HouseTapeTrait|parser\/hsplusRustTypeCheck)\.ts$/,
};
/** Packages outside core the scene path may contain. */
const PACKAGES_ALLOWED = new Set(['zod']);

async function bundle() {
  try {
    const result = await esbuild.build({
      entryPoints: [ENTRY],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    // Built-ins by name, with the core file that uses each. Relative paths esbuild lists as
    // external are type-only imports it dropped; <runtime> is esbuild's own helper.
    const builtins = new Map<string, Set<string>>();
    for (const [file, input] of Object.entries(result.metafile!.inputs)) {
      for (const imp of input.imports) {
        if (!imp.external || imp.path.startsWith('.') || imp.path === '<runtime>') continue;
        const name = imp.path.replace(/^node:/, '');
        const from = path.relative(coreSrc, path.resolve(file)).split(path.sep).join('/');
        if (!builtins.has(name)) builtins.set(name, new Set());
        builtins.get(name)!.add(from);
      }
    }
    return { errors: [] as string[], inputs: Object.keys(result.metafile!.inputs).map((f) => path.resolve(f)), builtins };
  } catch (e) {
    const errors = ((e as { errors?: Array<{ text: string }> }).errors ?? []).map((x) => x.text);
    return { errors: errors.length ? errors : [String(e)], inputs: [] as string[], builtins: new Map<string, Set<string>>() };
  }
}

function packageOf(file: string): string | null {
  // The file is a native path, so on Windows it is written with "\".
  const m = file.split(path.sep).join('/').match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)\//);
  return m ? m[1] : null;
}

describe('@holoscript/core/compiler/scene-ir on a server', () => {
  it('bundles for Node without errors', async () => {
    const { errors } = await bundle();
    expect(errors).toEqual([]);
  });

  it('contains only core source and the packages on the list', async () => {
    const { inputs } = await bundle();
    expect(inputs.length).toBeGreaterThan(0);
    const outside = inputs.filter((f) => {
      if (f.startsWith(coreSrc + path.sep)) return false;
      const pkg = packageOf(f);
      return !(pkg && PACKAGES_ALLOWED.has(pkg));
    });
    expect(outside).toEqual([]);
  });

  it('uses no files, programs or network: only the listed built-ins, from the listed files', async () => {
    const { builtins } = await bundle();
    expect(builtins.size).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const [name, files] of builtins) {
      const allowed = BUILTINS_ALLOWED[name];
      for (const file of files) if (!allowed || !allowed.test(file)) wrong.push(`${name} <- ${file}`);
    }
    expect(wrong.sort()).toEqual([]);
  });

  it('hands out the scene parser, the scene compiler and the scene-to-text helper', async () => {
    const entry = (await import('../SceneIREntry')) as Record<string, unknown>;
    expect(typeof entry.parseHolo).toBe('function');
    expect(typeof entry.SceneIRCompiler).toBe('function');
    expect(typeof entry.toPlainSceneIR).toBe('function');
    // joinScene (2026-12-30, same ruling) joins a scene's text to its own files of actions and rules.
    expect(typeof entry.joinScene).toBe('function');
    expect(Object.keys(entry).sort()).toEqual(['SceneIRCompiler', 'joinScene', 'parseHolo', 'toPlainSceneIR']);
  });

  it('is built and declared as compiler/scene-ir', () => {
    const tsup = fs.readFileSync(path.join(coreRoot, 'tsup.config.ts'), 'utf8');
    expect(tsup).toContain("'compiler/scene-ir': 'src/compiler/SceneIREntry.ts',");
    const types = fs.readFileSync(path.join(coreRoot, 'scripts/generate-types.mjs'), 'utf8');
    expect(types).toContain("{ name: 'compiler/scene-ir.d.ts', target: './SceneIREntry.js' },");
    const subpaths = JSON.parse(fs.readFileSync(path.join(coreRoot, 'tsconfig.public-subpaths.json'), 'utf8')) as {
      include?: string[];
      files?: string[];
    };
    expect([...(subpaths.files ?? []), ...(subpaths.include ?? [])]).toContain('src/compiler/SceneIREntry.ts');
  });
});
