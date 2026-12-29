import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { loadDaemonSurface } from './compositionSurfaces';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const telemetry = {
  totalJobs: 0,
  completedJobs: 0,
  failedJobs: 0,
  totalPatches: 0,
  appliedPatches: 0,
  avgQualityDelta: 0,
  avgDurationMs: 0,
  profileUsage: { quick: 0, balanced: 0, deep: 0 },
  recentEvents: [],
};

describe('daemon surfaces', () => {
  it.each(['dashboard', 'orchestration'] as const)('loads a valid %s surface', async (kind) => {
    const surface = await loadDaemonSurface(kind, [], telemetry);
    expect(surface.validation).toEqual({ valid: true, errors: [] });
    expect(surface.code.length).toBeGreaterThan(0);
  });

  // `next build` follows the whole of core into the engine, and stops on the native image
  // library and the quantum scripts it finds there. Use a narrow door, such as core/parser.
  it('no file here loads the whole of @holoscript/core', () => {
    const wholeCore = /(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)['"]@holoscript\/core['"]/;
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)
    );
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => wholeCore.test(readFileSync(path.join(src, file), 'utf8')))).toEqual([]);
  });
});
