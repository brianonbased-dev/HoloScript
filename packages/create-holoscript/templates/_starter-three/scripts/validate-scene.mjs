#!/usr/bin/env node
/**
 * `npm run validate` — check src/scene.holo before you open the browser.
 *
 * Uses HoloScript's own parser and value checks from @holoscript/core (never a
 * regex shim; F.014), then checks the scene against what this starter really
 * runs (starter/vocabulary.js). Exits 1 if anything in the scene would not
 * work on screen, so it can gate CI and pre-commit hooks.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkScene, formatProblems } from '../starter/check.js';

export async function loadCore() {
  // The /parser subpath is engine-free and fast; it carries the parser and the
  // one known-trait list (isKnownTrait) on core 8.10+. Older cores publish the
  // list as VR_TRAITS in /constants.
  const parser = await import('@holoscript/core/parser');
  let isKnownTrait = parser.isKnownTrait;
  if (typeof isKnownTrait !== 'function') {
    try {
      const { VR_TRAITS } = await import('@holoscript/core/constants');
      const known = new Set(VR_TRAITS || []);
      isKnownTrait = (name) => known.has(name);
    } catch {
      isKnownTrait = undefined;
    }
  }
  // Core's value checks (negative mass, bounciness above 1, …) live in the
  // main entry. checkScene refuses the scene if they cannot be loaded.
  let ConfabulationValidator;
  try {
    ({ ConfabulationValidator } = await import('@holoscript/core'));
  } catch (err) {
    console.error(`⚠ Could not load @holoscript/core's value checks: ${err.message}`);
  }
  return { parseHolo: parser.parseHolo, isKnownTrait, ConfabulationValidator };
}

async function main() {
  const scenePath = path.resolve(process.cwd(), 'src/scene.holo');
  if (!fs.existsSync(scenePath)) {
    console.error(`✗ Scene file not found: ${scenePath}`);
    process.exit(1);
  }
  const report = checkScene(fs.readFileSync(scenePath, 'utf-8'), await loadCore());

  for (const line of formatProblems(report.warnings)) console.warn(`⚠ ${line}`);
  if (!report.ok) {
    console.error(`✗ src/scene.holo has ${report.errors.length} problem(s):`);
    for (const line of formatProblems(report.errors)) console.error(`  - ${line}`);
    process.exit(1);
  }
  const { name, objects } = report.scene;
  console.log(
    `✓ src/scene.holo is valid — composition "${name}", ${objects.length} object(s), ` +
      'and everything in it runs in this starter.'
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`✗ ${err && err.stack ? err.stack : err}`);
    process.exit(1);
  });
}
