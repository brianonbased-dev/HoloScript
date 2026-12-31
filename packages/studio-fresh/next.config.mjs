/**
 * Studio is built as one self-contained folder (.next/standalone), so the server lock,
 * fence part 4 (package.json "start"), can refuse the running server every file outside
 * that folder. Standalone mode also stops Next looking above the repo for workspace files
 * when the server starts, which is what stopped the first try under the lock.
 *
 * The headers keep shared scenes out of search engines: a link is for the people it was sent to.
 *
 * On a creator's own computer only (`dev`, `home`, `home:wifi`), a phone on the same wifi opens Studio at
 * this computer's network address. Next refuses its live-update line to an address it was not told of, and
 * the page then reloads itself every half minute, which throws the visitor out of the scene they walk in.
 * So it is told the addresses home networks use, and no other. A built Studio never has this setting.
 */
const home = ['192.168.*.*', '10.*.*.*', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`)];

const noindex = [{ key: 'X-Robots-Tag', value: 'noindex' }];

export default {
  output: 'standalone',
  // The `.hs` reader opens its own .wasm file, which a bundle would lose. serverExternalPackages passes over workspace packages.
  webpack: (config, { isServer }) => {
    if (isServer) config.externals.push({ '@holoscript/wasm/node': 'commonjs @holoscript/wasm/node' });
    return config;
  },
  ...(process.env.NODE_ENV === 'development' ? { allowedDevOrigins: home } : {}),
  headers: async () => [
    { source: '/s/:path*', headers: noindex },
    { source: '/api/shared/:path*', headers: noindex },
    { source: '/d', headers: noindex },
    { source: '/drive', headers: noindex },
    { source: '/api/drive', headers: noindex },
  ],
};
