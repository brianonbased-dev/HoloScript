import * as fs from 'fs';
import * as path from 'path';

/**
 * Which domain a package belongs to when nothing else in the file path says so.
 *
 * Only the scanned project can know this: `packages/core` is a compiler in one
 * repository and a shopping basket in the next. A project states it in its own
 * root package.json:
 *
 *   "holoabsorb": { "packageDomains": { "packages/core": "compiler" } }
 *
 * A missing, unreadable or malformed setting means "not stated", never a guess.
 */
export type PackageDomains = Record<string, string>;

export function readPackageDomains(rootDir: string): PackageDomains {
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
  const stated = (manifest as { holoabsorb?: { packageDomains?: unknown } } | null)?.holoabsorb
    ?.packageDomains;
  if (!stated || typeof stated !== 'object' || Array.isArray(stated)) return {};
  return Object.fromEntries(
    Object.entries(stated).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  );
}
