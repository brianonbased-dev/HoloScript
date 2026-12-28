/**
 * Loads the parts of @holoscript/core the scene checker uses.
 *
 * Shared by `npm run validate` (scripts/validate-scene.mjs) and the Vite plugin
 * (vite.config.js). It lives here, not in the validate script, because Vite 6
 * bundles vite.config.js and everything it imports, and cannot read a file that
 * starts with a `#!` line.
 */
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
