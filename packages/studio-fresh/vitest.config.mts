import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Without its own config, vitest walks up to the repo root's config and runs
// every project listed there. This keeps `pnpm test` here to this package.
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
