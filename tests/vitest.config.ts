import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Config for the lanes' tests under `tests/**`.
 *
 * The root `vitest.config.ts` includes only `src/**`, and production config is not this
 * lane's to edit, so the pack/platform tests carry their own config. Pointing the root
 * config's `include` at `tests/**` would let a plain `npx vitest run` pick these up; until
 * then run `npx vitest run --config tests/vitest.config.ts`.
 */
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  resolve: {
    alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./setup-image_data.js'],
  },
});
