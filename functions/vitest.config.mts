import { defineConfig } from 'vitest/config';

// Standalone config so vitest does not pick up the web app's vite.config.ts from the repo root.
export default defineConfig({
  test: {
    root: __dirname,
    environment: 'node',
    include: ['src/**/tests/**/*.spec.ts'],
  },
});
