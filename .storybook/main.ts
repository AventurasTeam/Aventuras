import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { transformAsync } from '@babel/core'
import type { StorybookConfig } from '@storybook/react-native-web-vite'

import { reactCompilerVitePlugin } from '../scripts/react-compiler'

const dirname =
  typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url))

// gorhom's prebuilt lib has no worklet closures and pluginReactOptions skips node_modules, so its
// reactions never subscribe. See lessons-learned/vite-targets-dont-read-babel-config.md.
const gorhomWorklets = {
  filter: { id: /@gorhom[\\/]bottom-sheet[\\/]lib[\\/]module[\\/].*\.js$/ },
  async handler(code: string, id: string) {
    const result = await transformAsync(code, {
      filename: id,
      babelrc: false,
      configFile: false,
      sourceMaps: true,
      plugins: ['react-native-worklets/plugin'],
    })
    return result?.code == null ? null : { code: result.code, map: result.map }
  },
}

const config: StorybookConfig = {
  stories: [
    '../components/**/*.mdx',
    '../components/**/*.stories.@(js|jsx|mjs|ts|tsx)',
    '../app/**/*.stories.@(js|jsx|mjs|ts|tsx)',
  ],
  addons: [
    '@chromatic-com/storybook',
    '@storybook/addon-vitest',
    '@storybook/addon-a11y',
    '@storybook/addon-docs',
    '@storybook/addon-mcp',
  ],
  framework: {
    name: '@storybook/react-native-web-vite',
    options: {
      pluginReactOptions: {
        jsxImportSource: 'nativewind',
        // The preset hardcodes babelrc/configFile false, so babel.config.js never loads: worklets
        // injects `updater.__closure` here, after the compiler's own pass in viteFinal. See
        // lessons-learned/vite-targets-dont-read-babel-config.md.
        babel: {
          plugins: ['react-native-worklets/plugin'],
        },
      },
    },
  },
  async viteFinal(viteConfig) {
    const existingAlias = viteConfig.resolve?.alias
    // Vite's AliasOptions allows either an array of {find, replacement} or a
    // plain object map — normalize the object form instead of discarding it,
    // so a future preset/config that sets alias as an object doesn't silently
    // lose its entries here.
    const existingAliasEntries = Array.isArray(existingAlias)
      ? existingAlias
      : existingAlias
        ? Object.entries(existingAlias).map(([find, replacement]) => ({ find, replacement }))
        : []
    viteConfig.resolve ??= {}
    viteConfig.resolve.alias = [
      ...existingAliasEntries,
      // lib/markdown/sanitize.ts's Node/SSG-only jsdom fallback is dead code
      // in Storybook (window always exists there) — Vite's dep pre-bundler
      // doesn't know that and pulls jsdom in anyway, crashing on
      // SharedArrayBuffer. Stub it out; see jsdom-stub.ts for the full story.
      { find: 'jsdom', replacement: path.resolve(dirname, 'jsdom-stub.ts') },
    ]
    // The dev server and vitest serve gorhom from the dependency prebundle, past regular plugins.
    viteConfig.optimizeDeps ??= {}
    viteConfig.optimizeDeps.rolldownOptions ??= {}
    viteConfig.optimizeDeps.rolldownOptions.plugins = [
      ...[viteConfig.optimizeDeps.rolldownOptions.plugins ?? []].flat(),
      // Vite hashes optimizer plugins by name only; bump on any change to gorhomWorklets.
      { name: 'worklets-gorhom-bottom-sheet@1', transform: gorhomWorklets },
    ]
    viteConfig.plugins = [
      // First of the `pre` plugins, so worklets sees compiled code, as babel-preset-expo orders
      // them. Its own pass: in plugin-react's, retainLines re-breaks the compiler's JSX text.
      reactCompilerVitePlugin(path.resolve(dirname, '..')),
      ...(viteConfig.plugins ?? []),
      // `storybook build` doesn't prebundle, so gorhom reaches the regular plugin pipeline there.
      { name: 'worklets-gorhom-bottom-sheet', apply: 'build', transform: gorhomWorklets },
    ]
    return viteConfig
  },
}
export default config
