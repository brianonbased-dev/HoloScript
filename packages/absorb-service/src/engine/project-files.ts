/**
 * Which files belong to a project, where the folder's name alone cannot tell.
 *
 * Folders such as `build` or `env` usually hold output, so scans skip them. A file
 * in one that git tracks is the project's own: SQLAlchemy keeps its documentation
 * in doc/build. `dist` and `vendor` stay skipped, since what is saved there is
 * nearly always compiled or someone else's.
 *
 * A folder outside git, such as a downloaded archive, has no list of its own files,
 * so it is walked, and the skipped folders are named so that a reader can be told.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { serverStateDirs } from './absorb-root-policy';

export const MAYBE_SOURCE_FOLDERS = ['build', 'out', 'target', 'env', 'coverage'];

/** The names to skip for tracked files: all but the above, unless the caller asked for one. */
export function namesSkippedWhenTracked(
  names: Iterable<string>,
  askedFor: readonly string[] = []
): Set<string> {
  const asked = new Set(askedFor.map((name) => name.trim().toLowerCase()));
  return new Set(
    [...names].filter((name) => !MAYBE_SOURCE_FOLDERS.includes(name) || asked.has(name))
  );
}

/** Folders that hold copies of files a caller sent. They are not a project on this machine. */
export const UPLOAD_FOLDER_PREFIX = 'holoscript-absorb-';

/** True when no folder from here up holds git data. Git failing is not the same as no git. */
export function isOutsideGit(rootDir: string): boolean {
  if (path.basename(rootDir).startsWith(UPLOAD_FOLDER_PREFIX)) return false;
  for (let dir = path.resolve(rootDir); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return false;
    if (path.dirname(dir) === dir) return true;
  }
}

export interface PlainFolderListing {
  /** Paths relative to the folder, with forward slashes. */
  files: string[];
  /** Folders left out that may hold the project's own files. */
  skippedFolders: string[];
}

export function listPlainFolder(
  rootDir: string,
  skipFolder: (relativePath: string) => boolean
): PlainFolderListing {
  const files: string[] = [];
  const skippedFolders: string[] = [];
  const stateDirs = new Set(serverStateDirs());
  const visit = (relativeDir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(rootDir, relativeDir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isFile()) files.push(relative);
      if (!entry.isDirectory() || stateDirs.has(path.resolve(rootDir, relative))) continue;
      if (!skipFolder(relative)) visit(relative);
      else if (MAYBE_SOURCE_FOLDERS.includes(entry.name.toLowerCase()))
        skippedFolders.push(relative);
    }
  };
  visit('');
  return { files, skippedFolders };
}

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
