import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Regression test for issue #686: the published @holoscript/engine declaration
// files used extensionless relative specifiers, so consumers using
// moduleResolution node16/nodenext could not resolve re-exported members.

const engineRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distDir = path.join(engineRoot, 'dist');
const require = createRequire(import.meta.url);

function typecheckConsumer(moduleResolution: 'nodenext' | 'bundler') {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'engine-dts-'));
  try {
    mkdirSync(path.join(dir, 'node_modules', '@holoscript'), { recursive: true });
    symlinkSync(engineRoot, path.join(dir, 'node_modules', '@holoscript', 'engine'), 'dir');
    const ext = moduleResolution === 'nodenext' ? 'mts' : 'ts';
    writeFileSync(
      path.join(dir, `repro.${ext}`),
      [
        'import { BloomEffect, SpatialEngine } from "@holoscript/engine";',
        'import { HeadlessRuntime } from "@holoscript/engine/runtime";',
        'import { World } from "@holoscript/engine/ecs";',
        '',
        'export const probeEngine: symbol = SpatialEngine;',
        'export const probeWorld: symbol = new World();',
        'export type Probe = typeof BloomEffect | typeof HeadlessRuntime;',
        '',
      ].join('\n')
    );
    writeFileSync(
      path.join(dir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: moduleResolution === 'nodenext' ? 'nodenext' : 'esnext',
          moduleResolution,
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        files: [`repro.${ext}`],
      })
    );
    const tsc = require.resolve('typescript/bin/tsc');
    const result = spawnSync(process.execPath, [tsc, '-p', dir], { encoding: 'utf8' });
    return `${result.stdout}${result.stderr}`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('@holoscript/engine declaration files (issue #686)', () => {
  it('has built declaration files to check', () => {
    expect(existsSync(path.join(distDir, 'index.d.ts'))).toBe(true);
  });

  it('resolves re-exports under moduleResolution nodenext', () => {
    const output = typecheckConsumer('nodenext');
    expect(output).not.toMatch(/TS2305|TS2307/);
    // SpatialEngine and World must keep their types instead of degrading to any.
    expect(output).toContain("Type 'typeof SpatialEngine' is not assignable to type 'symbol'");
    expect(output).toContain("Type 'World' is not assignable to type 'symbol'");
  });

  it('keeps resolving re-exports under moduleResolution bundler', () => {
    const output = typecheckConsumer('bundler');
    expect(output).not.toMatch(/TS2305|TS2307/);
    expect(output).toContain("Type 'typeof SpatialEngine' is not assignable to type 'symbol'");
    expect(output).toContain("Type 'World' is not assignable to type 'symbol'");
  });
});
