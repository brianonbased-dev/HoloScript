/**
 * The fence, part 4: the server lock. This is its quick half, run by `pnpm test`.
 *
 * Joseph's ruling of 2026-12-21: sign-in opens only after Node itself refuses the
 * running server every file outside Studio's folder, and refuses to run programs,
 * whatever the code says. The scan (fence part 1) reads the code; the lock does not
 * trust it. A reach the scan misses still fails when it runs.
 *
 * How the lock is built:
 *   - `next build` writes Studio as one self-contained folder, .next/standalone
 *     (next.config.mjs: output 'standalone'), and the build script copies the page
 *     files into it;
 *   - `pnpm start` runs that folder's server with Node's permission model on:
 *     --permission, and one grant, read access to .next/standalone. No write, no
 *     programs, no worker threads, no native add-ons, no WASI, nothing else.
 *
 * This file keeps those three settings exactly as the live half (test/lock.live.test.ts,
 * `pnpm test:lock`) proved them on a real build. Changing any of them means changing
 * this file on purpose, and running the live half again.
 *
 * What the lock does not cover: network access (Node's permission model in this
 * version has no network switch), settings read from the environment, and
 * `pnpm dev`, which runs on a creator's own computer, unlocked by design.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The only way the server starts: locked, reading its own folder and nothing else. */
export const LOCKED_START =
  'node --permission --allow-fs-read=.next/standalone .next/standalone/packages/studio-fresh/server.js';

/** The build: compile the screens, build the folder, copy the page files into it. */
export const LOCKED_BUILD =
  'pnpm run holo && next build --webpack && ' +
  `node -e "require('fs').cpSync('.next/static','.next/standalone/packages/studio-fresh/.next/static',{recursive:true})"`;

/**
 * The build settings, whole. Any other setting could widen what lands in the folder the
 * server may read (for example a tracing setting that copies old Studio's files in).
 * The headers (2026-12-22) only tell search engines not to list shared scenes.
 */
export const LOCKED_CONFIG = { output: 'standalone' };
const NOINDEX = [{ key: 'X-Robots-Tag', value: 'noindex' }];
/**
 * The one bundling setting (2026-12-30, Estate ruling on the living jar): on the server only, the
 * `.hs` reader stays outside the bundle, which would lose the .wasm file it opens. Without it the
 * built Studio opens no scene at all. Any other change it makes to the settings is refused.
 */
export const LOCKED_SERVER_EXTERNALS = [{ '@holoscript/wasm/node': 'commonjs @holoscript/wasm/node' }];
type Webpack = (config: { externals: unknown[] }, options: { isServer: boolean }) => unknown;
/** What the setting leaves outside, having checked that it changes nothing else. */
function bundled(webpack: Webpack, isServer: boolean) {
  const { externals, ...rest } = webpack({ externals: [] }, { isServer }) as { externals: unknown[] };
  expect(rest).toEqual({});
  return externals;
}
export const LOCKED_HEADERS = [
  { source: '/s/:path*', headers: NOINDEX },
  { source: '/api/shared/:path*', headers: NOINDEX },
  { source: '/d', headers: NOINDEX },
  { source: '/drive', headers: NOINDEX },
  { source: '/api/drive', headers: NOINDEX },
];

const pkg = JSON.parse(readFileSync(path.join(PKG, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

describe('fence part 4: the server lock is set up exactly as proven', () => {
  it('starts the server only with the lock on', () => {
    expect(pkg.scripts.start, 'package.json "start" must be the locked start').toBe(LOCKED_START);
  });

  it('builds one self-contained folder with the page files inside it', () => {
    expect(pkg.scripts.build, 'package.json "build" must build and fill the locked folder').toBe(LOCKED_BUILD);
  });

  it('uses no build setting but the self-contained folder and the noindex headers', async () => {
    const config = (await import(pathToFileURL(path.join(PKG, 'next.config.mjs')).href)) as {
      default: { headers: () => Promise<unknown>; webpack: Webpack };
    };
    const { headers, webpack, ...rest } = config.default;
    expect(rest).toEqual(LOCKED_CONFIG);
    expect(bundled(webpack, true)).toEqual(LOCKED_SERVER_EXTERNALS);
    expect(bundled(webpack, false)).toEqual([]);
    expect(await headers()).toEqual(LOCKED_HEADERS);
  });

  it('on a creator\'s own computer adds one setting, home network addresses, and a build never has it', async () => {
    const load = async (mode: string) => {
      vi.stubEnv('NODE_ENV', mode);
      try {
        const file = pathToFileURL(path.join(PKG, 'next.config.mjs')).href;
        const { headers: _, webpack, ...rest } = ((await import(`${file}?${mode}`)) as { default: Record<string, unknown> }).default;
        expect(bundled(webpack as Webpack, true)).toEqual(LOCKED_SERVER_EXTERNALS);
        expect(bundled(webpack as Webpack, false)).toEqual([]);
        return rest;
      } finally {
        vi.unstubAllEnvs();
      }
    };
    const { allowedDevOrigins, ...rest } = await load('development');
    expect(rest).toEqual(LOCKED_CONFIG);
    const { isCsrfOriginAllowed } = createRequire(path.join(PKG, 'package.json'))(
      'next/dist/server/app-render/csrf-protection'
    ) as { isCsrfOriginAllowed: (host: string, allowed: string[]) => boolean };
    const allowed = (host: string) => isCsrfOriginAllowed(host, allowedDevOrigins as string[]);
    for (const host of ['192.168.1.20', '10.0.0.7', '172.16.4.4', '172.31.0.9']) expect(allowed(host), host).toBe(true);
    for (const host of ['172.15.0.1', '172.32.0.1', '8.8.8.8', '192.169.1.1', '192.168.1.evil.com', 'evil.com', '10.0.0.7.evil.com'])
      expect(allowed(host), host).toBe(false);
    expect(await load('production')).toEqual(LOCKED_CONFIG);
  });
});
