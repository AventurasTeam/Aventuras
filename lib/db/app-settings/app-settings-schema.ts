import { z } from 'zod'

import { modelSettingsSchema } from './model-settings-schema'
import {
  storySettingsPartialSchema,
  suggestionCategorySchema,
} from '../stories/story-config-schema'

export const READER_FONT_SCALES = ['sm', 'md', 'lg', 'xl'] as const

export type ReaderFontScale = (typeof READER_FONT_SCALES)[number]

export const appearanceSchema = z.object({
  // 'system' = the OS scheme's theme, read at boot and when picked; a concrete registry id is a
  // user pick and is never overridden by the OS.
  themeId: z.string().default('system'),
  readerFontScale: z.enum(READER_FONT_SCALES).default('md'),
  showJumpToBottom: z.boolean().default(true),
  // reader-composer.md → State model: the Browse rail's manual preference, app-global.
  readerRailCollapsed: z.boolean().default(false),
  accentOverride: z.string().optional(),
  density: z.enum(['default', 'compact', 'regular', 'comfortable']).default('default'),
})

export const providerCapabilitiesSchema = z.object({
  reasoning: z.boolean().optional(),
  structuredOutput: z.boolean().optional(),
  matryoshkaSupported: z.boolean().optional(),
  matryoshkaDims: z.array(z.number()).optional(),
  embedding: z.boolean().optional(),
  embeddingDim: z.number().int().positive().optional(),
  /**
   * Generation window in tokens, as the server published it (architecture.md → Detection).
   * Detected only: a fresh value replaces it, a fetch that publishes none keeps it.
   */
  contextWindow: z.number().int().positive().optional(),
  /**
   * Native tool calling, which a chapter close needs (chapter-close.md → Tool calling). Detected
   * where a catalog publishes it: a fresh value replaces it, a fetch that publishes none keeps it.
   * An absent flag lets a close run.
   */
  toolCalling: z.boolean().optional(),
})

export type ProviderCapabilities = z.infer<typeof providerCapabilitiesSchema>

// An HTTP token (RFC 9110): fetch throws on any other header name.
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
// Printable ASCII and tab: fetch throws on CR, LF, NUL and anything above U+00FF, and Android's
// OkHttp on anything outside this set, so a stored value outside it would fail every call.
const HEADER_VALUE = /^[\t\x20-\x7E]*$/

// A browser Request drops these without an error, so desktop would send the call without them: the
// Fetch spec's forbidden request-header names, plus two Chromium also drops (Electron 41.2.2).
const DROPPED_HEADER_NAMES: ReadonlySet<string> = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'access-control-request-private-network',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
])
const DROPPED_HEADER_PREFIXES = ['proxy-', 'sec-']

/** An HTTP token (RFC 9110), which fetch requires of a header name. */
export function isHeaderToken(name: string): boolean {
  return HEADER_NAME.test(name)
}

/** Printable ASCII or tab: what a header value, an API key included, can carry on both platforms. */
export function isSendableHeaderValue(value: string): boolean {
  return HEADER_VALUE.test(value)
}

/** Case-insensitive: a name a browser Request drops without an error. */
export function isDroppedHeaderName(name: string): boolean {
  const folded = name.toLowerCase()
  return (
    DROPPED_HEADER_NAMES.has(folded) ||
    DROPPED_HEADER_PREFIXES.some((prefix) => folded.startsWith(prefix))
  )
}

const customHeadersSchema = z
  .record(
    z.string().regex(HEADER_NAME, 'A header name is an HTTP token'),
    z.string().regex(HEADER_VALUE, 'A header value is printable ASCII or a tab'),
  )
  // fetch folds same-named headers together, whatever their casing.
  .superRefine((headers, ctx) => {
    const seen = new Set<string>()
    for (const name of Object.keys(headers)) {
      const folded = name.toLowerCase()
      if (isDroppedHeaderName(name)) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `Header "${name}" can't be sent: the app's requests drop it`,
        })
      }
      if (seen.has(folded)) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `Header "${name}" repeats another name, ignoring case`,
        })
      }
      seen.add(folded)
    }
  })

/** The user's capability flags for one model id; an absent key inherits detection. */
export const capabilityOverrideSchema = z.object({
  reasoning: z.boolean().optional(),
  structuredOutput: z.boolean().optional(),
  toolCalling: z.boolean().optional(),
  embedding: z.boolean().optional(),
  matryoshkaSupported: z.boolean().optional(),
  matryoshkaDims: z.array(z.number().int().positive()).optional(),
  /**
   * The embedder's input window in tokens; no catalog publishes it. Absent means unknown, not
   * unlimited (lib/embedder → embedderInputWindow).
   */
  maxInputTokens: z.number().int().positive().optional(),
})

export type CapabilityOverride = z.infer<typeof capabilityOverrideSchema>

export const providerInstanceSchema = z.object({
  id: z.string(),
  type: z.enum([
    'anthropic',
    'openai',
    'google',
    'openrouter',
    'nanogpt',
    'nvidia-nim',
    'openai-compatible',
  ]),
  displayName: z.string(),
  // Most types send the key in a header, so it takes the header-value rule; edge spaces are kept
  // as typed.
  apiKey: z.string().regex(HEADER_VALUE, 'An API key is printable ASCII or a tab'),
  endpoint: z.string().optional(),
  /** Sent on every call to this provider; saved whole (data-model.md → App settings storage). */
  customHeaders: customHeadersSchema.optional(),
  /** Most estimated tokens packed into one embedding request; unset takes the app's default. */
  embedBatchTokenLimit: z.number().int().positive().optional(),
  favoriteModelIds: z.array(z.string()),
  cachedModels: z
    .array(
      z.object({
        id: z.string(),
        capabilities: providerCapabilitiesSchema.optional(),
        /** The last landed fetch listed it; a kept custom or probe-appended entry lacks it. */
        listed: z.literal(true).optional(),
      }),
    )
    .optional(),
  customModelIds: z.array(z.string()).optional(),
  /**
   * The user's generation window per model id, listed or custom. Wins over the detected
   * `contextWindow` and survives a catalog refresh (architecture.md → The window figure).
   */
  contextWindowOverrides: z.record(z.string(), z.number().int().positive()).optional(),
  /**
   * The user's capability flags per model id, listed or custom, over the detected ones
   * (resolveModelCapabilities). An explicit `false` turns a detected flag off.
   */
  capabilityOverrides: z.record(z.string(), capabilityOverrideSchema).optional(),
  cachedAt: z.number().optional(),
})

export const modelProfileSchema = z.object({
  id: z.string(),
  kind: z.enum(['narrative', 'agent']),
  name: z.string(),
  description: z.string().optional(),
  /** Absent until the user picks a model; the chain then fails `no-model-selected`. */
  modelRef: z.object({ providerId: z.string(), modelId: z.string() }).optional(),
  ...modelSettingsSchema.shape,
})

export const appSettingsDiagnosticsSchema = z.object({
  enabled: z.boolean(),
  debug_level_enabled: z.boolean(),
})

const defaultSuggestionCategoriesSchema = z.object({
  adventure: z.array(suggestionCategorySchema),
  creative: z.array(suggestionCategorySchema),
})

/** The range of the app-wide cap on lore rows a close creates (chapter-close.md → 3a). */
export const CLOSE_LORE_CREATE_CAP_MIN = 0
export const CLOSE_LORE_CREATE_CAP_MAX = 20

// The config subset the in-memory app-settings mirror holds (drops id,
// diagnostics, createdAt, updatedAt — .strip() default discards unlisted keys).
export const appSettingsConfigSchema = z.object({
  providers: z.array(providerInstanceSchema),
  profiles: z.array(modelProfileSchema),
  assignments: z.record(z.string(), z.string()),
  defaultProviderId: z.string().nullable(),
  embeddingModelId: z.string().nullable().default(null),
  embeddingProviderId: z.string().nullable().default(null),
  // App-scope truncation cap (architecture.md -> App-only settings). Caps the
  // classifier's (processedThrough, head] window; the pass advances the
  // watermark only to the cut, so a backlog drains over successive passes.
  classifierWindowMaxEntries: z.number().int().positive().default(20),
  defaultStorySettings: storySettingsPartialSchema.default({}),
  defaultCalendarId: z.string().nullable().default(null),
  defaultSuggestionCategories: defaultSuggestionCategoriesSchema.default({
    adventure: [],
    creative: [],
  }),
  // The column has no CHECK: this schema holds the range, and any writer must too.
  closeLoreCreateCap: z
    .number()
    .int()
    .min(CLOSE_LORE_CREATE_CAP_MIN)
    .max(CLOSE_LORE_CREATE_CAP_MAX)
    .default(3),
  // .default({}) skips inner field defaults; factory form runs them via parse({}) only when the key is absent.
  appearance: appearanceSchema.default(() => appearanceSchema.parse({})),
  uiLanguage: z.string().default('en'),
  onboardingCompletedAt: z.number().nullable().default(null),
})

export type Appearance = z.infer<typeof appearanceSchema>
export type ProviderInstance = z.infer<typeof providerInstanceSchema>
export type CachedModel = NonNullable<ProviderInstance['cachedModels']>[number]
export type ModelProfile = z.infer<typeof modelProfileSchema>
export type AppSettingsDiagnostics = z.infer<typeof appSettingsDiagnosticsSchema>
export type AppSettingsConfig = z.infer<typeof appSettingsConfigSchema>
