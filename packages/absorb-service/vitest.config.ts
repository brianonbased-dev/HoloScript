import { defineConfig } from 'vitest/config';
import os from 'os';
import path from 'path';

const houseSources = [
  'agent-protocol',
  'config',
  'core-types',
  'holoembed',
  'holollama',
  'llm-provider',
  'meaning',
  'secrets-broker',
  'snn-webgpu',
  'uaal',
].map((name) => ({
  find: new RegExp(`^@holoscript/${name}$`),
  replacement: path.resolve(__dirname, `../${name}/src/index.ts`),
}));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@holoscript\/core\/runtime$/,
        replacement: path.resolve(__dirname, '../core/src/runtime.ts'),
      },
      {
        find: /^@holoscript\/core\/parser$/,
        replacement: path.resolve(__dirname, '../core/src/parser/index.ts'),
      },
      {
        find: /^@holoscript\/core\/parser\/(.+)$/,
        replacement: path.resolve(__dirname, '../core/src/parser/$1.ts'),
      },
      {
        find: /^@holoscript\/core\/compiler$/,
        replacement: path.resolve(__dirname, '../core/src/compiler/index.ts'),
      },
      { find: /^@holoscript\/core$/, replacement: path.resolve(__dirname, '../core/src/index.ts') },
      {
        find: /^@holoscript\/platform$/,
        replacement: path.resolve(__dirname, 'src/ingest/__test_stubs__/holoscript-platform.ts'),
      },
      // Every other house package is read from its source, so these tests need no built neighbor.
      ...houseSources,
      {
        find: /^@holoscript\/(core-types|snn-webgpu)\/(.+)$/,
        replacement: path.resolve(__dirname, '../$1/src/$2.ts'),
      },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/__tests__/**/*.test.ts'],
    hookTimeout: 60_000,
    testTimeout: 60_000,
    passWithNoTests: true,
    // Sovereign embedding (P.009): override any stale shell env that has
    // EMBEDDING_PROVIDER=openai — tests always run against the native provider.
    env: {
      EMBEDDING_PROVIDER: 'holoembed',
      // No model answers here: whatever server this machine runs, a test that wants one brings it.
      HOLOLLAMA_ENDPOINT: 'http://127.0.0.1:9',
      // Whoever turned search by meaning on for their own work gets the same test results.
      ABSORB_LANGUAGE_MODEL: 'off',
      // Tests absorb throwaway repos under the OS temp dir and this checkout;
      // absorb-root-policy.test.ts exercises the default and refusal paths.
      ABSORB_ALLOWED_ROOTS: [os.tmpdir(), path.resolve(__dirname, '../..')].join(path.delimiter),
    },
  },
});
