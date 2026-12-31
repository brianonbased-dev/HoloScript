import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@holoscript\/core$/, replacement: resolve(__dirname, '../core/src/index.ts') },
      {
        find: /^@holoscript\/core\/compiler\/scene-render-helpers$/,
        replacement: resolve(__dirname, '../core/src/compiler/SceneRenderHelpers.ts'),
      },
      {
        find: /^@holoscript\/core\/compiler\/scene-ir$/,
        replacement: resolve(__dirname, '../core/src/compiler/SceneIREntry.ts'),
      },
      {
        find: /^@holoscript\/engine\/physics$/,
        replacement: resolve(__dirname, '../engine/src/physics/index.ts'),
      },
      {
        find: /^@holoscript\/engine\/runtime\/profiles\/actions$/,
        replacement: resolve(__dirname, '../engine/src/runtime/profiles/DeterministicHsplusActionRuntime.ts'),
      },
      { find: /^@holoscript\/uaal$/, replacement: resolve(__dirname, '../uaal/src/index.ts') },
      { find: /^@holoscript\/std\/uaal-abi$/, replacement: resolve(__dirname, '../std/src/uaal-abi.ts') },
    ],
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    pool: 'forks',
    testTimeout: 15000,
    clearMocks: true,
    restoreMocks: true,
  },
});
