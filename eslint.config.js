// Flat config. See:
//   https://docs.expo.dev/guides/using-eslint/
//   https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
//   https://github.com/prettier/eslint-config-prettier
//
// Project rule policy is documented in .claude/rules/code.md. The
// wildcard-import ban is mechanically enforced here AND explained
// there; the rn-primitives exception list must stay in sync between
// the two files.
const { defineConfig } = require('eslint/config')
const expoConfig = require('eslint-config-expo/flat')
const storybook = require('eslint-plugin-storybook')
const prettierConfig = require('eslint-config-prettier/flat')
const reactNative = require('eslint-plugin-react-native')
const unusedImports = require('eslint-plugin-unused-imports')
const tseslint = require('@typescript-eslint/eslint-plugin')
const boundaries = require('eslint-plugin-boundaries')

// generationStore's mutators live on an exported object, which the boundaries rule can't see (it
// reads imports, not property access). See docs/code-conventions.md → Syncing a store after a write.
const generationStoreMutators = (properties, message) =>
  properties.map((property) => ({ object: 'generationStore', property, message }))

// A stray caller can leave the hard gate or the reversal barrier stuck.
const RUN_MUTATORS = generationStoreMutators(
  [
    'startRun',
    'finishRun',
    'abortRun',
    'setReversalInProgress',
    'setCurrentPhase',
    'recordPhaseResult',
  ],
  'Only the orchestrator and the prose-reversal bracket drive a run. See docs/code-conventions.md → Syncing a store after a write.',
)

// A stray write makes the next Send start a close nobody owes, or skip one that is owed.
const CLOSE_RECORD_MUTATORS = generationStoreMutators(
  ['setPendingClose', 'clearPendingClose', 'clearDeferredClose'],
  "Only a close's record writers write pendingClose or deferred, and prose reversal may clearPendingClose. See docs/generation-pipeline.md → Multi-run txState.",
)

// A stray drop loses a live branch's owed work, its re-run or its hold.
const BRANCH_DROP_MUTATORS = generationStoreMutators(
  ['dropBranchRecords'],
  "Only a story's or a branch's delete drops a branch's records. See docs/generation-pipeline.md → Multi-run txState.",
)

// A stray write turns the branch's next close into a re-run, or ends a re-run's chain early.
const RERUN_RECORD_MUTATORS = generationStoreMutators(
  ['setPendingRerun', 'clearPendingRerun'],
  "Only the re-run's start writes pendingRerun; the store clears it as the chain ends, and a delete drops it. See docs/generation-pipeline.md → Multi-run txState.",
)

const CLOSE_PROGRESS_MUTATORS = generationStoreMutators(
  ['setCloseProgress', 'setMetadataProgress'],
  "Only the orchestrator sets a close's or a summary regeneration's progress. See docs/implementation/milestones/05-chapters-chapter-close/milestone.md#c6--what-the-banners-n-of-m-counts.",
)

// A stray forget drops the count but leaves the story's count refresh in flight to publish it again.
const EMBEDDING_STATUS_FORGET = [
  {
    object: 'embeddingStatusStore',
    property: 'forget',
    message:
      "Forget a story's stale count through forgetEmbeddingStatus (@/lib/embedder-swap), which also ends the story's count refresh in flight; only lib/embedder-swap calls the store's forget.",
  },
]

// A mirror's value setters: anywhere else one would show what was never saved.
const SAVED_SETTINGS_MUTATORS = [
  {
    object: 'storiesStore',
    property: 'applySaved',
    message:
      "Only the Story Settings save hands a story's row what it wrote, for a commit whose re-read failed. See docs/code-conventions.md → Syncing a store after a write.",
  },
  {
    object: 'appSettingsStore',
    property: 'applyDiagnostics',
    message:
      'Only setDiagnosticsEnabled publishes its flag by hand, for an off-write whose re-read failed. See docs/observability.md → Wipe semantics.',
  },
]

const EXPO_SQLITE_IMPORT = {
  name: 'expo-sqlite',
  allowTypeImports: true,
  message:
    'Only lib/db/runtime/client.native.ts opens expo-sqlite: a second handle beside expoDb breaks the native chain read. Type imports are fine. See docs/architecture.md#walk-algorithm.',
}

// The stores barrel by its alias or by any relative path from a phase file.
const STORES_BARREL = '^(@/lib/|(\\.\\./)+(lib/)?)stores(/index)?$'

// The fences and the bans match a binding's written name, so an alias or a copy slips past them.
const aliasMessage = (name, fence) =>
  `Use ${name} under its own name: ${fence} matches that name, so an alias or a copy slips past it.`

// Kept in one array: a second no-restricted-syntax entry for a file replaces the first.
const SYNTAX_BANS = [
  // Wildcard import ban. Exception list lives in .claude/rules/code.md — keep in sync.
  {
    selector: 'ImportDeclaration[source.value!=/^@rn-primitives\\//] ImportNamespaceSpecifier',
    message:
      'Wildcard imports are banned. Use named imports. Exception: @rn-primitives/*. See .claude/rules/code.md.',
  },
  // A Drizzle query error's own message is the SQL and its bound values.
  {
    selector:
      "ConditionalExpression[test.operator='instanceof'][test.right.name='Error'][consequent.property.name='message'][alternate.callee.name='String']",
    message:
      "Use messageOf from @/lib/thrown (electron/: electron/embedder/thrown): the inline form logs a failed query's SQL and parameters instead of its cause.",
  },
  // RN's default "never" spends the first tap while a field is focused on dismissing the keyboard.
  {
    selector:
      'JSXOpeningElement[name.name=/^(GH)?(ScrollView|FlatList|SectionList)$|^BottomSheet(ScrollView|FlatList|SectionList)$|^KeyboardAwareScrollView$/]:not(:has(> JSXAttribute[name.name="keyboardShouldPersistTaps"])):not(:has(> JSXSpreadAttribute))',
    message:
      'Set keyboardShouldPersistTaps (usually "handled"): the default spends the first tap on dismissing the keyboard. See docs/ui/foundations/mobile/touch.md.',
  },
  {
    selector:
      'JSXOpeningElement[name.property.name=/^(ScrollView|FlatList|SectionList)$/]:not(:has(> JSXAttribute[name.name="keyboardShouldPersistTaps"])):not(:has(> JSXSpreadAttribute))',
    message:
      'Set keyboardShouldPersistTaps (usually "handled"): the default spends the first tap on dismissing the keyboard. See docs/ui/foundations/mobile/touch.md.',
  },
  // The native chain read is atomic only while every call on the app's connection is synchronous.
  {
    selector: "MemberExpression[object.name='expoDb'][property.name=/Async$/]",
    message:
      "expo-sqlite's async API runs off the JS thread and can land between the native chain read's two sync reads, or show them uncommitted rows. Use the *Sync form. See docs/architecture.md#walk-algorithm.",
  },
  {
    selector: "ImportSpecifier[imported.name='expoDb'][local.name!='expoDb']",
    message: aliasMessage('expoDb', 'the async-API ban'),
  },
  // Reads like the old unscoped call and type-checks, and only rows on a second branch expose it.
  {
    selector:
      "CallExpression[callee.name!='expect'] > CallExpression.arguments[callee.property.name='getLoadedBranch']",
    message:
      'A scoped read takes its branch from its caller or the open story; getLoadedBranch() only tells a loaded branch from one that is not. See docs/code-conventions.md → State placement.',
  },
  ...[
    "ImportSpecifier[imported.name='generationStore'][local.name!='generationStore']",
    "VariableDeclarator[id.type='Identifier']:matches([init.name='generationStore'], [init.expression.name='generationStore'])",
  ].map((selector) => ({
    selector,
    message: `${aliasMessage('generationStore', "each mutator's owner fence")} See docs/code-conventions.md → Syncing a store after a write.`,
  })),
  ...[
    "ImportSpecifier[imported.name='embeddingStatusStore'][local.name!='embeddingStatusStore']",
    "VariableDeclarator[id.type='Identifier']:matches([init.name='embeddingStatusStore'], [init.expression.name='embeddingStatusStore'])",
  ].map((selector) => ({
    selector,
    message: aliasMessage('embeddingStatusStore', 'the forget fence'),
  })),
]

// Builtins Android's Hermes lacks, matched by a name nothing else uses (Set's `union` collides with
// zod's). See docs/implementation/lessons-learned/hermes-missing-builtins.md.
const HERMES_BUILTIN_MESSAGE =
  "Hermes, the app's Android engine, lacks this builtin. See docs/implementation/lessons-learned/hermes-missing-builtins.md."
const HERMES_BUILTIN_BANS = [
  'MemberExpression[property.name=/^(toSorted|isWellFormed|toWellFormed)$/]',
  "MemberExpression[object.name=/^(Object|Map)$/][property.name='groupBy']",
  "MemberExpression[object.name='Promise'][property.name='withResolvers']",
  "MemberExpression[object.name='Array'][property.name='fromAsync']",
].map((selector) => ({ selector, message: HERMES_BUILTIN_MESSAGE }))

// Native-only like the Hermes bans: drizzle's expo-sqlite driver has no batch, though the app
// db's sqlite-proxy type declares one on every platform.
const DB_BATCH_BANS = [
  {
    selector:
      "MemberExpression[property.name='batch']:matches([object.name='db'], [object.property.name='db'])",
    message:
      "Native has no db.batch: drizzle's expo-sqlite driver lacks it, so the call passes unit tests and desktop and throws on Android. Read atomically through readChainSnapshot. See docs/architecture.md#walk-algorithm.",
  },
  {
    selector: "ImportSpecifier[imported.name='db'][local.name!='db']",
    message: aliasMessage('db', 'the native batch ban'),
  },
]

module.exports = defineConfig([
  expoConfig,
  ...storybook.configs['flat/recommended'],
  prettierConfig,

  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-native': reactNative,
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint,
      boundaries,
    },
    settings: {
      // boundaries resolves imports through this resolver so `@/` aliases
      // (tsconfig maps `@/* → ./*`) and bare-directory imports resolve to
      // the module's index.ts.
      'import/resolver': {
        typescript: { alwaysTryTypes: true },
      },
      // `lib-module` is folder-mode so a module's files share one element
      // and intra-module relative imports count as internal (not checked).
      // The catch-all excludes `lib/` (`!(lib)/**`) so it never competes
      // with lib-module for lib files; it exists only to make every source
      // file OUTSIDE lib a known element — required because the
      // dependencies rule skips imports originating from unknown files, so
      // without it imports from outside lib/ would not be checked at all.
      'boundaries/elements': [
        { type: 'lib-module', pattern: 'lib/*', mode: 'folder', capture: ['name'] },
        { type: 'lib-file', pattern: 'lib/*.ts', mode: 'file' },
        { type: 'app-code', pattern: '!(lib)/**', mode: 'full' },
      ],
    },
    rules: {
      // The wildcard-import ban and the other selectors: see SYNTAX_BANS at the top of this file.
      'no-restricted-syntax': ['error', ...SYNTAX_BANS, ...HERMES_BUILTIN_BANS, ...DB_BATCH_BANS],

      // Owner-only mutators (generationStore's, the stale count's forget): see the constants at the
      // top of this file.
      'no-restricted-properties': [
        'error',
        ...RUN_MUTATORS,
        ...CLOSE_RECORD_MUTATORS,
        ...BRANCH_DROP_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
        ...SAVED_SETTINGS_MUTATORS,
      ],

      // lib/* modules expose a public API via index.ts; any importer
      // outside the module (incl. outside lib/) must import the bare module
      // path, never a deep internal file. See docs/code-conventions.md.
      'boundaries/dependencies': [
        'error',
        {
          default: 'allow',
          rules: [
            // Deep imports are errors, except lib/pipeline's of lib/actions/types.ts: the actions
            // barrel would close a require cycle (Metro/Expo warns).
            {
              from: [
                { type: 'app-code' },
                { type: 'lib-file' },
                { type: 'lib-module', captured: { name: '!pipeline' } },
              ],
              disallow: [{ to: { type: 'lib-module', internalPath: '!index.ts' } }],
              message:
                'Import a lib module through its public API (index.ts), not its internal files. See docs/code-conventions.md.',
            },
            {
              from: [{ type: 'lib-module', captured: { name: 'pipeline' } }],
              disallow: [
                {
                  to: {
                    type: 'lib-module',
                    captured: { name: '!actions' },
                    internalPath: '!index.ts',
                  },
                },
                {
                  to: {
                    type: 'lib-module',
                    captured: { name: 'actions' },
                    internalPath: '!{index.ts,types.ts}',
                  },
                },
              ],
              message:
                'Import a lib module through its public API (index.ts), or lib/actions through types.ts, not its internal files. See docs/code-conventions.md.',
            },
            // lib/actions/index.ts re-exports run-now, which imports the lib/pipeline barrel; a value
            // import back closes that cycle, and a mocked pipeline barrel then resolves to the real one.
            {
              from: [{ type: 'lib-module', captured: { name: 'pipeline' } }],
              disallow: [
                {
                  to: {
                    type: 'lib-module',
                    captured: { name: 'actions' },
                    internalPath: 'index.ts',
                  },
                  dependency: { kind: 'value' },
                },
              ],
              message:
                'lib/pipeline takes no value import of the lib/actions barrel: it imports @/lib/pipeline back, a cycle. Read from lib/db, or import types from @/lib/actions/types.',
            },
            // The diff cache in lib/history hears a rewritten log through the action layer's hook.
            {
              from: [{ type: 'lib-module', captured: { name: 'actions' } }],
              disallow: [{ to: [{ type: 'lib-module', captured: { name: 'history' } }] }],
              message:
                'lib/actions imports nothing from lib/history: lib/history imports the lib/actions barrel, a cycle. Hear a rewritten log through onLogRewritten instead. See docs/architecture.md#concurrency-rollback-error-path.',
            },
            // lib/diagnostics is zero-dependency infrastructure; importing
            // lib/stores would invert the layering and close an import cycle
            // (the gate is injected, not imported). See
            // docs/observability.md#store-ownership-and-gate-wiring.
            {
              from: [{ type: 'lib-module', captured: { name: 'diagnostics' } }],
              disallow: [{ to: [{ type: 'lib-module', captured: { name: 'stores' } }] }],
              message:
                'lib/diagnostics must not import lib/stores — the diagnostics gate is injected via configureDiagnosticsGate, never imported. See docs/observability.md#store-ownership-and-gate-wiring.',
            },
            // lib/*.ts files are a separate element, so naming lib-module alone would let
            // @/lib/keyword-terms through; app-code covers hooks/ and constants/.
            {
              from: [{ type: 'lib-module', captured: { name: 'tokens' } }],
              disallow: [
                { to: [{ type: 'lib-module' }, { type: 'lib-file' }, { type: 'app-code' }] },
              ],
              message:
                'lib/tokens is a leaf: the seed imports it on the boot path, and a value cycle there fails only on Android. See docs/implementation/milestones/05-chapters-chapter-close/milestone.md#c5--token-reads-and-the-progress-hook.',
            },
            // Stores, actions, retrieval and the progress hook all bring lib/db in at runtime, so
            // banning lib/db alone wouldn't hold. lib-file stays open for @/lib/keyword-terms.
            {
              from: [{ type: 'lib-module', captured: { name: 'chapters' } }],
              disallow: [
                {
                  to: [{ type: 'lib-module' }, { type: 'app-code' }],
                  dependency: { kind: 'value' },
                },
              ],
              message:
                'lib/chapters takes no value import of a lib module or app code, which can bring lib/db in at runtime: it holds pure rules, and the seed and DOM reader code reach it. See docs/implementation/milestones/05-chapters-chapter-close/milestone.md#c5--token-reads-and-the-progress-hook.',
            },
          ],
        },
      ],

      'import/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
          pathGroups: [{ pattern: '@/**', group: 'internal' }],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],

      // unused-imports replaces @typescript-eslint/no-unused-vars so
      // dead imports get auto-removed (the TS rule warns but won't fix
      // imports).
      '@typescript-eslint/no-unused-vars': 'off',
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'error',
        {
          vars: 'all',
          args: 'none',
          ignoreRestSiblings: true,
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
        },
      ],

      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],

      'react-hooks/exhaustive-deps': 'error',

      // Direct console.* bypasses the diagnostics gate and never lands in the
      // logEntries slice. Route through `logger` instead. Off below for
      // lib/diagnostics (the mirror lives there), electron/main.ts, main's
      // emitter and dev-only paths.
      'no-console': 'error',

      'react-native/no-inline-styles': 'error',
      'react-native/no-color-literals': 'error',
    },
  },

  // A second expo-sqlite handle beside expoDb could interleave with the native chain read.
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['lib/db/runtime/client.native.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { paths: [EXPO_SQLITE_IMPORT] }],
    },
  },

  // Phases read ctx.runSettings: a live read mid-run sees edits pre-flight never did.
  // Repeats the expo-sqlite path and the base syntax bans, since this entry replaces both.
  {
    files: ['lib/pipeline/definitions/**/*.ts'],
    ignores: ['**/*.test.ts', '**/__tests__/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [EXPO_SQLITE_IMPORT],
          patterns: [
            {
              regex: STORES_BARREL,
              importNames: ['appSettingsStore'],
              message:
                "A phase reads the run's settings from ctx.runSettings: appSettingsStore is live, and mid-run edits would reach a run whose pre-flight never saw them. The diagnostics gate is read through isDiagnosticsEnabled() from @/lib/diagnostics.",
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...SYNTAX_BANS,
        ...HERMES_BUILTIN_BANS,
        ...DB_BATCH_BANS,
        {
          selector: `ImportExpression[source.value=/${STORES_BARREL.replaceAll('/', '\\/')}/]`,
          message:
            "Import the stores statically: the appSettingsStore fence matches an import's names, which a dynamic import doesn't have.",
        },
      ],
    },
  },

  // Story files, dev routes, and Storybook-docs surfaces routinely
  // need ad-hoc inline styling for demos.
  {
    files: ['**/*.stories.tsx', 'app/dev/**', 'components/foundations/**'],
    rules: {
      'react-native/no-inline-styles': 'off',
      'react-native/no-color-literals': 'off',
    },
  },

  // Console is fine in build scripts, dev routes, story action handlers, and the logger
  // module itself (it owns console mirroring + the dev drift warning).
  {
    files: ['scripts/**', 'app/dev/**', '**/*.stories.tsx', 'lib/diagnostics/**'],
    rules: {
      'no-console': 'off',
    },
  },

  // The emitter mirrors its always-recorded kinds; main.ts logs the boot failure, before any
  // window, and the bundle protocol, whose failed asset may be the page itself.
  {
    files: ['electron/main.ts', 'electron/observability/logger.ts', 'electron/**/*.test.ts'],
    rules: {
      'no-console': 'off',
    },
  },

  // Build scripts run under tsx (Node) and legitimately reach into lib
  // module internals for data/logic; they can't import the React-coupled
  // public barrels. Exempt from the lib public-API rule. See
  // docs/code-conventions.md.
  {
    files: ['scripts/**/*.{ts,tsx}'],
    rules: {
      'boundaries/dependencies': 'off',
    },
  },

  // Tests + shared test fixtures legitimately reach across module internals
  // (e.g. the in-memory test db). Public-API enforcement for shipped code is
  // unaffected; the boundaries rule is still asserted via eslint.lintText on
  // non-test fixture paths. See docs/code-conventions.md.
  {
    files: ['**/*.test.{ts,tsx}', '**/__tests__/**', 'vitest.setup.ts'],
    rules: {
      'boundaries/dependencies': 'off',
    },
  },

  // A close's record writers.
  // Owner blocks sit before the off-block, so their files' tests stay exempt.
  {
    files: [
      'lib/actions/chapters/**',
      'lib/pipeline/definitions/chapter-close-boundary.ts',
      'lib/pipeline/definitions/memory-chain.ts',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        ...RUN_MUTATORS,
        ...BRANCH_DROP_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
        ...SAVED_SETTINGS_MUTATORS,
      ],
    },
  },

  // The re-run's start, the one writer of the re-run record; it may write a close's too.
  {
    files: ['lib/actions/chapters/close-rerun.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...RUN_MUTATORS,
        ...BRANCH_DROP_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
        ...SAVED_SETTINGS_MUTATORS,
      ],
    },
  },

  // The orchestrator drives a run and sets its progress, but writes no close record.
  {
    files: ['lib/pipeline/runtime/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...CLOSE_RECORD_MUTATORS,
        ...BRANCH_DROP_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
        ...SAVED_SETTINGS_MUTATORS,
      ],
    },
  },

  // Prose reversal's bracket drives its run and drops a pick whose end entry the reversal removed.
  {
    files: ['lib/actions/story-entries/prose-reversal.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...CLOSE_RECORD_MUTATORS.filter(({ property }) => property !== 'clearPendingClose'),
        ...BRANCH_DROP_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
        ...SAVED_SETTINGS_MUTATORS,
      ],
    },
  },

  // A story's and a branch's delete drop each removed branch's records, and write none.
  {
    files: ['lib/actions/stories/delete-story.ts', 'lib/actions/stories/delete-branch.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...RUN_MUTATORS,
        ...CLOSE_RECORD_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
        ...SAVED_SETTINGS_MUTATORS,
      ],
    },
  },

  // The stale count's owner: forgetEmbeddingStatus ends a story's refresh, then forgets its count.
  {
    files: ['lib/embedder-swap/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...RUN_MUTATORS,
        ...CLOSE_RECORD_MUTATORS,
        ...BRANCH_DROP_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...SAVED_SETTINGS_MUTATORS,
      ],
    },
  },

  // A settings save hands its own store what it wrote when the re-read after it failed.
  {
    files: ['lib/actions/stories/update-story-settings.ts', 'lib/actions/settings/diagnostics.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...RUN_MUTATORS,
        ...CLOSE_RECORD_MUTATORS,
        ...BRANCH_DROP_MUTATORS,
        ...RERUN_RECORD_MUTATORS,
        ...CLOSE_PROGRESS_MUTATORS,
        ...EMBEDDING_STATUS_FORGET,
      ],
    },
  },

  // Tests and story fixtures stage a run in progress.
  {
    files: ['**/*.test.{ts,tsx}', '**/__tests__/**', '**/*.stories.tsx'],
    rules: {
      'no-restricted-properties': 'off',
    },
  },

  // readChainSnapshot splits by platform here, so the runtime may batch. Sits before the Hermes
  // block, which still governs the runtime's tests.
  {
    files: ['lib/db/runtime/**'],
    rules: {
      'no-restricted-syntax': ['error', ...SYNTAX_BANS, ...HERMES_BUILTIN_BANS],
    },
  },

  // Code that never runs on Hermes: Node (tests, scripts, Electron main, E2E) or the browser.
  {
    files: [
      '**/*.test.{ts,tsx}',
      '**/__tests__/**',
      '**/*.stories.tsx',
      'vitest.setup.ts',
      'scripts/**',
      'electron/**',
      'e2e/**',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...SYNTAX_BANS],
    },
  },

  {
    ignores: [
      'dist/**',
      'release/**',
      'storybook-static/**',
      'electron/dist/**',
      '.expo/**',
      'node_modules/**',
      '_tmp/**',
      // Git-ignored planning scratch: other runs' evidence scripts, which CI never sees.
      '.impl-plans/**',
      // Orca and agent-isolation worktrees: whole repo copies inside this checkout.
      '.worktrees/**',
      '.claude/worktrees/**',
      'lib/db/migrations/**',
    ],
  },
])
