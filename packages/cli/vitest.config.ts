import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: [
      // Sub-path exports must be listed before the bare package alias
      {
        find: /^@holoscript\/core\/compiler\/(.+)$/,
        replacement: path.resolve(__dirname, '../core/src/compiler/$1.ts'),
      },
      {
        find: /^@holoscript\/core\/parser\/(.+)$/,
        replacement: path.resolve(__dirname, '../core/src/parser/$1.ts'),
      },
      {
        find: '@holoscript/core/self-improvement',
        replacement: path.resolve(__dirname, '../core/src/self-improvement/index.ts'),
      },
      {
        find: /^@holoscript\/core\/runtime$/,
        replacement: path.resolve(__dirname, '../core/src/runtime.ts'),
      },
      {
        find: /^@holoscript\/core$/,
        replacement: path.resolve(__dirname, '../core/src/index.ts'),
      },
      {
        find: /^@holoscript\/formatter$/,
        replacement: path.resolve(__dirname, '../formatter/src/index.ts'),
      },
    ],
  },
  test: {
    include: ['src/**/*.test.ts'],
    globals: true,
    testTimeout: 30000,
    // `holoscript ask` is tested as built, with the built core it will run on.
    server: { deps: { external: [/dist[\\/]ask\.mjs$/] } },
  },
});
