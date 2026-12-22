/**
 * Studio is built as one self-contained folder (.next/standalone), so the server lock,
 * fence part 4 (package.json "start"), can refuse the running server every file outside
 * that folder. Standalone mode also stops Next looking above the repo for workspace files
 * when the server starts, which is what stopped the first try under the lock.
 *
 * The headers keep shared scenes out of search engines: a link is for the people it was sent to.
 */
const noindex = [{ key: 'X-Robots-Tag', value: 'noindex' }];

export default {
  output: 'standalone',
  headers: async () => [
    { source: '/s/:path*', headers: noindex },
    { source: '/api/shared/:path*', headers: noindex },
    { source: '/d', headers: noindex },
    { source: '/drive', headers: noindex },
    { source: '/api/drive', headers: noindex },
  ],
};
