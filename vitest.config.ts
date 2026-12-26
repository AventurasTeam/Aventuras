import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

import { reactCompilerVitePlugin } from './scripts/react-compiler'

const dirname =
  typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url))

// More info at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
export default defineConfig({
  // A worktree that symlinks node_modules resolves the storybook addon's setup
  // file to its real path, outside the vite root, where the browser 404s it.
  server: { fs: { allow: [dirname, fs.realpathSync(path.join(dirname, 'node_modules'))] } },
  // react-native-web imports `react`; if vitest's dep optimizer bundles its
  // own copy, RNW's hooks hit a null React dispatcher. Dedupe keeps one copy.
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  test: {
    // Coverage is root-level only (vitest ignores per-project coverage), and
    // CLI --coverage.* dot-overrides crash the storybook project's preset
    // loader — keep all coverage settings here and pass none on the CLI
    // (pnpm coverage:lib).
    coverage: {
      include: ['lib/**'],
      // Overriding exclude drops vitest's defaults — restate the test-file
      // pattern alongside the __tests__ support-file dirs.
      exclude: ['**/*.test.*', '**/__tests__/**'],
      // text hides fully-covered files by default (skipFull); verifying a
      // per-module coverage bar needs the 100% rows visible.
      reporter: [['text', { skipFull: false }]],
    },
    projects: [
      {
        extends: true,
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          storybookTest({
            configDir: path.join(dirname, '.storybook'),
            // Visual-only stories that intentionally leave a Radix
            // dialog in submitting state and so leak body scroll-lock
            // across tests; loadable in Storybook UI, excluded here.
            tags: { exclude: ['no-vitest'] },
          }),
        ],
        // Pre-bundled up front: a dep first discovered mid-run reloads the browser and fails
        // whichever story file was importing it.
        optimizeDeps: {
          include: [
            'i18next',
            'react-i18next',
            'react-hook-form',
            '@hookform/resolvers/zod',
            '@tanstack/react-query',
            '@react-navigation/native',
            'react/compiler-runtime',
            'zustand/react/shallow',
          ],
        },
        test: {
          name: 'storybook',
          setupFiles: ['./.storybook/vitest.setup.ts'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      {
        extends: true,
        plugins: [reactCompilerVitePlugin(dirname)],
        resolve: {
          // Aliases react-native to react-native-web so RN imports
          // (e.g. useColorScheme) parse cleanly under jsdom — RN's
          // entry has Flow annotations the bundler can't handle.
          alias: { 'react-native': 'react-native-web', '@': path.resolve(dirname, '.') },
        },
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            'lib/**/*.test.{ts,tsx}',
            'scripts/**/*.test.ts',
            'components/**/*.test.{ts,tsx}',
            'hooks/**/*.test.{ts,tsx}',
            'electron/**/*.test.ts',
          ],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      {
        // Cost harnesses, not tests: they assert nothing and take minutes.
        // Lives in its own project so `--project unit` never picks it up, and
        // outside lib/ so no unit include pattern can start matching it.
        // Run with `pnpm bench:retrieval` when a change moves the pass's cost.
        extends: true,
        resolve: { alias: { '@': path.resolve(dirname, '.') } },
        test: {
          name: 'bench',
          environment: 'node',
          include: ['bench/**/*.test.ts'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
    ],
  },
})
