import { resolve as resolvePath } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { coverageConfigDefaults } from 'vitest/config';

import { getBuildVersion } from './scripts/build-version.mjs';
import { writeLinkPreviews } from './scripts/link-previews.mjs';
import { watchFormat } from './scripts/watch-format.mjs';

type HtmlTag = { tag: string; attrs: Record<string, string | boolean>; injectTo: 'head-prepend' };

// Origins the storage engine contacts before the first trial. Opening their
// connections while the app's code downloads takes DNS, TCP and TLS setup
// (several round trips each) off the participant's startup path.
function storagePreconnectOrigins(env: Record<string, string>) {
  // `crossorigin` must match how each origin is requested, or the browser
  // opens a second connection: SDK fetches are CORS, the reCAPTCHA script is not.
  if (env.VITE_STORAGE_ENGINE === 'firebase') {
    return [
      { href: 'https://firestore.googleapis.com', crossorigin: true },
      { href: 'https://firebasestorage.googleapis.com', crossorigin: true },
      { href: 'https://identitytoolkit.googleapis.com', crossorigin: true },
      // App Check must issue a token before the first Firestore request.
      { href: 'https://content-firebaseappcheck.googleapis.com', crossorigin: true },
      { href: 'https://www.google.com', crossorigin: false },
      { href: 'https://www.gstatic.com', crossorigin: false },
    ];
  }
  if (env.VITE_STORAGE_ENGINE === 'supabase' && env.VITE_SUPABASE_URL) {
    try {
      return [{ href: new URL(env.VITE_SUPABASE_URL).origin, crossorigin: true }];
    } catch {
      return [];
    }
  }
  return [];
}

function startupHintTags(env: Record<string, string>, base: string): HtmlTag[] {
  return [
    ...storagePreconnectOrigins(env).map(({ href, crossorigin }) => ({
      tag: 'link',
      attrs: { rel: 'preconnect', href, ...(crossorigin ? { crossorigin: 'anonymous' } : {}) },
      injectTo: 'head-prepend' as const,
    })),
    // The app requests global.json only after its code runs. Start it with the
    // page instead. `crossorigin` matches the app's same-origin fetch, so the
    // fetch reuses this response.
    {
      tag: 'link',
      attrs: {
        rel: 'preload', href: `${base}global.json`, as: 'fetch', crossorigin: 'anonymous',
      },
      injectTo: 'head-prepend',
    },
  ];
}

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd());
  const base = command === 'build' ? (env.VITE_BASE_PATH || '/') : '/';

  let outDir = '';
  let publicDir = '';

  return {
    base,
    define: {
      __REVISIT_BUILD_VERSION__: JSON.stringify(getBuildVersion(process.cwd(), {
        includeBaseRelease: process.env.REVISIT_MAIN_BUILD === 'true',
        pullRequestNumber: process.env.REVISIT_PR_NUMBER,
        pullRequestHead: process.env.REVISIT_PR_HEAD_SHA,
      })),
    },
    plugins: [
      react({ devTarget: 'es2022' }),
      {
        name: 'startup-resource-hints',
        transformIndexHtml() {
          return startupHintTags(env, base);
        },
      },
      {
        // Unfurlers need absolute image URLs, so deployments set REVISIT_SITE_ORIGIN.
        name: 'link-previews',
        apply: 'build',
        configResolved(config) {
          outDir = resolvePath(config.root, config.build.outDir);
          publicDir = config.build.copyPublicDir ? config.publicDir : '';
        },
        closeBundle() {
          writeLinkPreviews(outDir, `${process.env.REVISIT_SITE_ORIGIN ?? ''}${base}`, {
            noindex: process.env.REVISIT_NOINDEX === 'true',
            publicDir,
          });
        },
      },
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
      exclude: ['./tests/**', 'node_modules/**', './functions/**'],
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
          'functions/**',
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
