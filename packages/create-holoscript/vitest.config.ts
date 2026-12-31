import { defineConfig } from 'vitest/config';

// `vitest run` (pnpm test): the unit tests. `vitest run --mode sight`
// (pnpm test:sight): the sight check, which opens each starter in a real
// browser and needs Chromium. It never skips: without a browser it fails.
export default defineConfig(({ mode }) => {
  const sight = mode === 'sight';
  return {
    test: {
      name: 'create-holoscript',
      include: sight ? ['src/sight/**/*.browser.test.ts'] : ['src/**/*.test.ts'],
      exclude: ['**/dist/**', '**/node_modules/**', ...(sight ? [] : ['src/**/*.browser.test.ts'])],
      environment: 'node',
      passWithNoTests: !sight,
      ...(sight ? { testTimeout: 120_000, hookTimeout: 60_000, fileParallelism: false } : {}),
    },
  };
});
