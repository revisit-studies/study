import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { coverageConfigDefaults } from 'vitest/config';

import { watchFormat } from './scripts/watch-format.mjs';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd());

  return {
    base: command === 'build' ? (env.VITE_BASE_PATH || '/') : '/',
    plugins: [
      react({ devTarget: 'es2022' }),
      {
        name: 'format-saved-files',
        configureServer(server) {
          if (server.httpServer && !process.env.VITEST) {
            const stop = watchFormat(server.config.root, server.watcher);
            server.httpServer.once('close', stop);
          }
        },
      },
    ],
    resolve: {
      alias: {
        // /esm/icons/index.mjs only exports the icons statically, so no separate chunks are created
        '@tabler/icons-react': '@tabler/icons-react/dist/esm/icons/index.mjs',
        // UpSet treats this peer as optional, but Vite still resolves its dynamic import during pre-bundling.
        '@trrack/vis-react': fileURLToPath(new URL('./src/shims/trrackVisReact.ts', import.meta.url)),
      },
    },
    test: {
      environment: 'jsdom',
      exclude: ['./tests/**', 'node_modules/**'],
      // Custom response lookup imports study assets that unit tests do not render.
      alias: [
        { find: /^@excalidraw\/excalidraw$/, replacement: fileURLToPath(new URL('./src/shims/excalidrawTest.ts', import.meta.url)) },
        { find: '@visdesignlab/upset2-react', replacement: fileURLToPath(new URL('./src/shims/upset2ReactTest.ts', import.meta.url)) },
      ],
      server: {
        deps: {
          // Trrack ships CJS that re-exports @reduxjs/toolkit; Vite has to
          // process it for named imports to resolve under Vitest.
          inline: ['@trrack/core'],
        },
      },
      fileParallelism: true,
      maxWorkers: '100%',
      minWorkers: 1,
      coverage: {
        provider: 'v8',
        all: true,
        exclude: [
          ...coverageConfigDefaults.exclude,
          'public/**',
          'src/public/**',
          'dist/**',
          'eslint.config.js',
          'vite.config.ts',
          'playwright.config.ts',
          'src/vite-env.d.ts',
          'src/lodash.d.ts',
          'src/main.tsx',
          'src/analysis/types.ts',
          'tests/checkSavedAnswers.ts',
          'tests/utils.ts',
        ],
      },
    },
  };
});
