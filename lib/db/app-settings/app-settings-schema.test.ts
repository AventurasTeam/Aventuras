import { describe, expect, it } from 'vitest'

import { CLOSE_LORE_CREATE_CAP_MAX, CLOSE_LORE_CREATE_CAP_MIN } from '@/lib/db'

import {
  appSettingsConfigSchema,
  isDroppedHeaderName,
  isHeaderToken,
  isSendableHeaderValue,
  modelProfileSchema,
  providerInstanceSchema,
  READER_FONT_SCALES,
} from './app-settings-schema'
import { REASONING_LEVELS } from './model-settings-schema'

const MINIMAL_EXISTING = {
  providers: [],
  profiles: [],
  assignments: {},
  defaultProviderId: null,
}

const VALID_PROVIDER = {
  id: 'p1',
  type: 'anthropic',
  displayName: 'Anthropic (work)',
  apiKey: 'sk-x',
  favoriteModelIds: ['claude-opus-4'],
}

const VALID_PROFILE = {
  id: 'prof1',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'p1', modelId: 'claude-opus-4' },
}

describe('providerInstanceSchema', () => {
  it('accepts a minimal valid provider', () => {
    expect(providerInstanceSchema.safeParse(VALID_PROVIDER).success).toBe(true)
  })

  it('accepts a fully-populated provider with cached models', () => {
    const ok = providerInstanceSchema.safeParse({
      ...VALID_PROVIDER,
      endpoint: 'https://example.test',
      cachedModels: [
        {
          id: 'm1',
          capabilities: {
            reasoning: true,
            matryoshkaDims: [256, 512],
            embeddingDim: 1536,
          },
        },
      ],
      customModelIds: ['custom-1'],
      cachedAt: 1234,
    })
    expect(ok.success).toBe(true)
    if (ok.success) {
      expect(ok.data.cachedModels?.[0].capabilities?.embeddingDim).toBe(1536)
    }
  })

  it('rejects a provider missing apiKey', () => {
    const { apiKey: _omit, ...noKey } = VALID_PROVIDER
    expect(providerInstanceSchema.safeParse(noKey).success).toBe(false)
  })

  it('rejects an unknown provider type', () => {
    expect(providerInstanceSchema.safeParse({ ...VALID_PROVIDER, type: 'mystery' }).success).toBe(
      false,
    )
  })

  // Spelled in parts: the retired tagged-block flag's name appears in no source file.
  const RETIRED_FLAG = ['tagged', 'Block', 'Reliable'].join('')

  it('parses a cached entry that still holds the retired tagged-block flag, dropping it', () => {
    const parsed = providerInstanceSchema.parse({
      ...VALID_PROVIDER,
      cachedModels: [{ id: 'm1', capabilities: { reasoning: true, [RETIRED_FLAG]: true } }],
    })
    expect(parsed.cachedModels?.[0].capabilities).toStrictEqual({ reasoning: true })
  })
})

describe('providerInstanceSchema — context window keys', () => {
  const withCapabilities = (capabilities: Record<string, unknown>) => ({
    ...VALID_PROVIDER,
    cachedModels: [{ id: 'gemma', capabilities }],
  })
  const withOverrides = (contextWindowOverrides: Record<string, unknown>) => ({
    ...VALID_PROVIDER,
    contextWindowOverrides,
  })

  it('keeps a detected contextWindow on a cached model', () => {
    const parsed = providerInstanceSchema.parse(withCapabilities({ contextWindow: 65536 }))
    expect(parsed.cachedModels?.[0].capabilities?.contextWindow).toBe(65536)
  })

  it.each([0, -1, 1.5])('rejects a detected contextWindow of %s', (contextWindow) => {
    expect(providerInstanceSchema.safeParse(withCapabilities({ contextWindow })).success).toBe(
      false,
    )
  })

  it('keeps the configured figures per model id, listed or custom', () => {
    const parsed = providerInstanceSchema.parse(
      withOverrides({ gemma: 32768, 'my-finetune': 8192 }),
    )
    expect(parsed.contextWindowOverrides).toEqual({ gemma: 32768, 'my-finetune': 8192 })
  })

  it.each([0, -1, 1.5])('rejects a configured figure of %s', (tokens) => {
    expect(providerInstanceSchema.safeParse(withOverrides({ gemma: tokens })).success).toBe(false)
  })

  it('keeps listed: true on a cached model and rejects listed: false', () => {
    const listed = { ...VALID_PROVIDER, cachedModels: [{ id: 'gemma', listed: true }] }
    expect(providerInstanceSchema.parse(listed).cachedModels?.[0].listed).toBe(true)
    const unlisted = { ...VALID_PROVIDER, cachedModels: [{ id: 'gemma', listed: false }] }
    expect(providerInstanceSchema.safeParse(unlisted).success).toBe(false)
  })

  it('parses a provider written before either key existed', () => {
    const parsed = providerInstanceSchema.parse(withCapabilities({ reasoning: true }))
    expect(parsed.contextWindowOverrides).toBeUndefined()
    expect(parsed.cachedModels?.[0].capabilities).toEqual({ reasoning: true })
  })
})

describe('providerInstanceSchema — tool calling', () => {
  const withToolCalling = (toolCalling: unknown) => ({
    ...VALID_PROVIDER,
    cachedModels: [{ id: 'qwen', capabilities: { toolCalling } }],
  })

  it.each([true, false])('keeps a toolCalling of %s on a cached model through a parse', (flag) => {
    const parsed = providerInstanceSchema.parse(withToolCalling(flag))
    expect(parsed.cachedModels?.[0].capabilities).toStrictEqual({ toolCalling: flag })
  })

  it('rejects a toolCalling that is not a boolean', () => {
    expect(providerInstanceSchema.safeParse(withToolCalling('yes')).success).toBe(false)
  })
})

describe('providerInstanceSchema — custom headers, batch limit, capability overrides', () => {
  const withHeaders = (customHeaders: Record<string, string>) => ({
    ...VALID_PROVIDER,
    customHeaders,
  })
  const headersParse = (customHeaders: Record<string, string>) =>
    providerInstanceSchema.safeParse(withHeaders(customHeaders)).success

  it('parses a provider holding all three, keeping each as stored', () => {
    const parsed = providerInstanceSchema.parse({
      ...VALID_PROVIDER,
      customHeaders: { 'X-Proxy-Auth': 'tok-123', 'cf-access-client-id': 'abc.access' },
      embedBatchTokenLimit: 32_000,
      capabilityOverrides: {
        'claude-3.5': { toolCalling: false, reasoning: true },
        'org/model:tag': {
          embedding: true,
          structuredOutput: false,
          matryoshkaSupported: true,
          matryoshkaDims: [256, 1024],
          maxInputTokens: 8192,
        },
      },
    })
    expect(parsed.customHeaders).toStrictEqual({
      'X-Proxy-Auth': 'tok-123',
      'cf-access-client-id': 'abc.access',
    })
    expect(parsed.embedBatchTokenLimit).toBe(32_000)
    expect(parsed.capabilityOverrides).toStrictEqual({
      'claude-3.5': { toolCalling: false, reasoning: true },
      'org/model:tag': {
        embedding: true,
        structuredOutput: false,
        matryoshkaSupported: true,
        matryoshkaDims: [256, 1024],
        maxInputTokens: 8192,
      },
    })
  })

  it('leaves all three absent on a provider stored without them', () => {
    const parsed = providerInstanceSchema.parse(VALID_PROVIDER)
    expect('customHeaders' in parsed).toBe(false)
    expect('embedBatchTokenLimit' in parsed).toBe(false)
    expect('capabilityOverrides' in parsed).toBe(false)
  })

  it('refuses two header names that differ only in case, which fetch folds together', () => {
    expect(headersParse({ 'X-Key': 'a', 'x-key': 'b' })).toBe(false)
  })

  it.each(['', 'X Key', 'X-Key:', 'X-Kéy'])(
    'refuses the header name %j, which fetch throws on',
    (name) => {
      expect(headersParse({ [name]: 'v' })).toBe(false)
    },
  )

  it.each(["!#$%&'*+-.^_`|~", 'X-Api-Key', 'x-api-key2'])('takes the header name %j', (name) => {
    expect(headersParse({ [name]: 'v' })).toBe(true)
  })

  it.each([
    'Accept-Charset',
    'accept-charset',
    'Accept-Encoding',
    'ACCEPT-ENCODING',
    'Access-Control-Request-Headers',
    'access-control-request-headers',
    'Access-Control-Request-Method',
    'access-control-request-method',
    'Access-Control-Request-Private-Network',
    'access-control-request-private-network',
    'Connection',
    'connection',
    'Content-Length',
    'content-length',
    'Cookie',
    'COOKIE',
    'Cookie2',
    'cookie2',
    'Date',
    'date',
    'DNT',
    'dnt',
    'Expect',
    'expect',
    'Host',
    'host',
    'Keep-Alive',
    'keep-alive',
    'Origin',
    'origin',
    'Referer',
    'referer',
    'Set-Cookie',
    'set-cookie',
    'TE',
    'te',
    'Trailer',
    'trailer',
    'Transfer-Encoding',
    'transfer-encoding',
    'Upgrade',
    'upgrade',
    'User-Agent',
    'user-agent',
    'Via',
    'via',
    'Proxy-Authorization',
    'proxy-',
    'PROXY-Custom',
    'Sec-Fetch-Mode',
    'sec-',
    'SEC-Custom',
  ])('refuses the header name %j, which desktop drops from a request', (name) => {
    expect(headersParse({ [name]: 'v' })).toBe(false)
  })

  it.each(['Authorization', 'X-Proxy-Auth', 'X-Api-Key', 'Proxy', 'Secret-Token', 'X-Sec-Key'])(
    'takes the header name %j, which desktop sends',
    (name) => {
      expect(headersParse({ [name]: 'v' })).toBe(true)
    },
  )

  it('refuses a header name desktop drops with an issue at that name saying it cannot be sent', () => {
    const result = providerInstanceSchema.safeParse(withHeaders({ 'X-Key': 'a', Cookie: 'b' }))
    expect(result.success).toBe(false)
    expect(result.error?.issues).toHaveLength(1)
    expect(result.error?.issues[0].path).toEqual(['customHeaders', 'Cookie'])
    expect(result.error?.issues[0].message).toMatch(/"Cookie" can't be sent/)
  })

  it.each([
    ['a line feed', 'tok\nInjected: 1'],
    ['a carriage return', 'tok\r'],
    ['a NUL', 'tok\u0000'],
    ['a euro sign', 'tok€'],
    ['an accented letter', 'toké'],
  ])('refuses a header value holding %s', (_label, value) => {
    expect(headersParse({ 'X-Key': value })).toBe(false)
  })

  it.each([
    ['an inner space', 'Bearer tok'],
    ['a tab', 'a\tb'],
    ['leading and trailing spaces', ' tok '],
    ['nothing', ''],
  ])('takes a header value holding %s, unchanged', (_label, value) => {
    expect(
      providerInstanceSchema.parse(withHeaders({ 'X-Key': value })).customHeaders,
    ).toStrictEqual({ 'X-Key': value })
  })

  it.each([0, -1, 1.5])('refuses an embedBatchTokenLimit of %s', (embedBatchTokenLimit) => {
    expect(
      providerInstanceSchema.safeParse({ ...VALID_PROVIDER, embedBatchTokenLimit }).success,
    ).toBe(false)
  })

  it.each([
    ['matryoshkaDims', [0]],
    ['matryoshkaDims', [256, 1.5]],
    ['maxInputTokens', 0],
    ['maxInputTokens', 1.5],
    ['toolCalling', 'no'],
  ] as const)('refuses an override %s of %j', (key, value) => {
    expect(
      providerInstanceSchema.safeParse({
        ...VALID_PROVIDER,
        capabilityOverrides: { m: { [key]: value } },
      }).success,
    ).toBe(false)
  })
})

describe('providerInstanceSchema — API key', () => {
  const keyParses = (apiKey: string) =>
    providerInstanceSchema.safeParse({ ...VALID_PROVIDER, apiKey }).success

  it.each([
    ['a zero-width space', 'sk-abc​'],
    ['an accented letter', 'sk-é'],
    ['a no-break space', 'sk- '],
    ['a line feed', 'sk\n'],
  ])('refuses a key holding %s, which no request can carry', (_label, apiKey) => {
    expect(keyParses(apiKey)).toBe(false)
  })

  it('refuses it at the apiKey path with the key rule', () => {
    const result = providerInstanceSchema.safeParse({ ...VALID_PROVIDER, apiKey: 'sk-abc​' })
    expect(result.error?.issues.map((issue) => [issue.path, issue.message])).toEqual([
      [['apiKey'], 'An API key is printable ASCII or a tab'],
    ])
  })

  it.each([
    ['nothing', ''],
    ['leading and trailing spaces', '  sk-abc  '],
    ['a tab', 'sk\tabc'],
  ])('takes a key holding %s, unchanged', (_label, apiKey) => {
    expect(providerInstanceSchema.parse({ ...VALID_PROVIDER, apiKey }).apiKey).toBe(apiKey)
  })
})

describe('header predicates', () => {
  const headersParse = (customHeaders: Record<string, string>) =>
    providerInstanceSchema.safeParse({ ...VALID_PROVIDER, customHeaders }).success

  it.each(['X-Api-Key', "!#$%&'*+-.^_`|~", 'x-api-key2'])('isHeaderToken takes %j', (name) => {
    expect(isHeaderToken(name)).toBe(true)
  })

  it.each(['', 'X Key', 'X-Key:', 'X-Kéy'])('isHeaderToken refuses %j', (name) => {
    expect(isHeaderToken(name)).toBe(false)
  })

  it.each(['Bearer tok', 'a\tb', ' tok ', ''])('isSendableHeaderValue takes %j', (value) => {
    expect(isSendableHeaderValue(value)).toBe(true)
  })

  it.each(['tok\n', 'tok\r', 'tok\u0000', 'tok€', 'toké', 'tok ', 'tok​'])(
    'isSendableHeaderValue refuses %j',
    (value) => {
      expect(isSendableHeaderValue(value)).toBe(false)
    },
  )

  it.each([
    'Cookie',
    'cookie',
    'PROXY-Authorization',
    'sec-fetch-mode',
    'User-Agent',
    'Access-Control-Request-Private-Network',
  ])('isDroppedHeaderName folds case and drops %j', (name) => {
    expect(isDroppedHeaderName(name)).toBe(true)
  })

  it.each(['X-Org', 'Authorization', 'Proxy', 'X-Sec-Key'])(
    'isDroppedHeaderName keeps %j',
    (name) => {
      expect(isDroppedHeaderName(name)).toBe(false)
    },
  )

  // One definition for the schema and the card: a name or value the predicate passes, the
  // schema takes, and the reverse.
  it.each(['Cookie', 'HOST', 'Proxy-Custom', 'Sec-Key', 'X-Org', 'Authorization'])(
    'isDroppedHeaderName agrees with the schema on %j',
    (name) => {
      expect(headersParse({ [name]: 'v' })).toBe(!isDroppedHeaderName(name))
    },
  )

  it.each(['X Key', 'X-Kéy', 'X-Key'])('isHeaderToken agrees with the schema on %j', (name) => {
    expect(headersParse({ [name]: 'v' })).toBe(isHeaderToken(name))
  })

  it.each(['  tok  ', 'a\tb', 'tok ', 'tok​', 'tok\n'])(
    'isSendableHeaderValue agrees with the header and key rules on %j',
    (value) => {
      expect(headersParse({ 'X-Key': value })).toBe(isSendableHeaderValue(value))
      expect(providerInstanceSchema.safeParse({ ...VALID_PROVIDER, apiKey: value }).success).toBe(
        isSendableHeaderValue(value),
      )
    },
  )
})

describe('modelProfileSchema', () => {
  it('accepts a minimal narrative profile', () => {
    expect(modelProfileSchema.safeParse(VALID_PROFILE).success).toBe(true)
  })

  it('rejects an unknown kind', () => {
    expect(modelProfileSchema.safeParse({ ...VALID_PROFILE, kind: 'wizard' }).success).toBe(false)
  })

  it('accepts a temperature above 1 (provider ranges up to 2)', () => {
    expect(modelProfileSchema.safeParse({ ...VALID_PROFILE, temperature: 1.5 }).success).toBe(true)
  })

  it('rejects a temperature outside 0-2', () => {
    expect(modelProfileSchema.safeParse({ ...VALID_PROFILE, temperature: 2.5 }).success).toBe(false)
  })

  it('accepts a profile with no model selected, leaving modelRef absent', () => {
    const { modelRef: _unset, ...unset } = VALID_PROFILE
    const parsed = modelProfileSchema.parse(unset)
    expect('modelRef' in parsed).toBe(false)
  })

  it('still refuses a modelRef missing one of its keys', () => {
    expect(
      modelProfileSchema.safeParse({ ...VALID_PROFILE, modelRef: { providerId: 'p1' } }).success,
    ).toBe(false)
  })
})

describe('modelProfileSchema — numeric limits', () => {
  const profile = {
    id: 'p',
    kind: 'narrative',
    name: 'P',
    modelRef: { providerId: 'x', modelId: 'y' },
  } as const
  const accepts = (over: Record<string, unknown>) =>
    modelProfileSchema.safeParse({ ...profile, ...over }).success

  it.each([0, -1, 1.5])('refuses a max output of %s, which the SDK would throw on', (maxOutput) => {
    expect(accepts({ maxOutput })).toBe(false)
  })

  it('takes a positive whole max output', () => {
    expect(accepts({ maxOutput: 4096 })).toBe(true)
  })

  it.each(REASONING_LEVELS)('takes a reasoning level of %s', (reasoning) => {
    expect(accepts({ reasoning })).toBe(true)
  })

  it.each(['off', 'ultra', 'High', 1024, 0, null])(
    'refuses a reasoning value of %j',
    (reasoning) => {
      expect(accepts({ reasoning })).toBe(false)
    },
  )

  it('holds no thinking budget any more', () => {
    expect(modelProfileSchema.shape).not.toHaveProperty('thinking')
    expect(modelProfileSchema.parse({ ...profile, thinking: 1024 })).not.toHaveProperty('thinking')
  })
})

describe('modelProfileSchema — the chapter close switches', () => {
  const profile = { id: 'p', kind: 'agent', name: 'P' } as const

  it('keeps both as stored', () => {
    expect(
      modelProfileSchema.parse({ ...profile, closeConversation: 'single', closeTools: 'shared' }),
    ).toStrictEqual({
      id: 'p',
      kind: 'agent',
      name: 'P',
      closeConversation: 'single',
      closeTools: 'shared',
    })
  })

  it('leaves both absent on a profile stored without them', () => {
    expect(modelProfileSchema.parse(profile)).toStrictEqual({ id: 'p', kind: 'agent', name: 'P' })
  })

  it.each([{ closeConversation: 'both' }, { closeTools: 'union' }])('refuses %o', (setting) => {
    expect(modelProfileSchema.safeParse({ ...profile, ...setting }).success).toBe(false)
  })
})

describe('appSettingsConfigSchema', () => {
  it('accepts an empty config (fresh-install defaults)', () => {
    const ok = appSettingsConfigSchema.safeParse({
      providers: [],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(ok.success).toBe(true)
  })

  it('accepts a populated config', () => {
    const ok = appSettingsConfigSchema.safeParse({
      providers: [VALID_PROVIDER],
      profiles: [VALID_PROFILE],
      assignments: { classifier: 'prof1' },
      defaultProviderId: 'p1',
    })
    expect(ok.success).toBe(true)
  })

  it('strips non-config columns (id, diagnostics) from a full row', () => {
    const parsed = appSettingsConfigSchema.parse({
      id: 'singleton',
      diagnostics: { enabled: true, debug_level_enabled: false },
      providers: [],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect('id' in parsed).toBe(false)
    expect('diagnostics' in parsed).toBe(false)
    expect(parsed.providers).toEqual([])
    expect(parsed.profiles).toEqual([])
  })

  it('rejects a non-array providers field', () => {
    const bad = appSettingsConfigSchema.safeParse({
      providers: 'nope',
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(bad.success).toBe(false)
  })

  it('rejects a structurally-invalid provider element', () => {
    const bad = appSettingsConfigSchema.safeParse({
      providers: [{ id: 'p1' }],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(bad.success).toBe(false)
  })
})

describe('appSettingsConfigSchema — new fields (Task 4)', () => {
  it('applies defaults for newly-added config fields when they are absent', () => {
    const parsed = appSettingsConfigSchema.parse(MINIMAL_EXISTING)
    expect(parsed.appearance.density).toBe('default')
    expect(parsed.appearance.themeId).toBeTypeOf('string')
    expect(parsed.uiLanguage).toBeTypeOf('string')
    expect(parsed.defaultSuggestionCategories).toEqual({ adventure: [], creative: [] })
    expect(parsed.defaultStorySettings).toEqual({})
    expect(parsed.onboardingCompletedAt).toBeNull()
    expect(parsed.defaultCalendarId).toBeNull()
    expect(parsed.embeddingModelId).toBeNull()
    expect(parsed.embeddingProviderId).toBeNull()
  })

  it('fills appearance field-level defaults for a partial appearance', () => {
    const parsed = appSettingsConfigSchema.parse({
      ...MINIMAL_EXISTING,
      appearance: { themeId: 'dark' },
    })
    expect(parsed.appearance.themeId).toBe('dark')
    expect(parsed.appearance.density).toBe('default')
    expect(parsed.appearance.readerFontScale).toBe('md')
  })

  it('preserves explicit values when supplied', () => {
    const parsed = appSettingsConfigSchema.parse({
      ...MINIMAL_EXISTING,
      uiLanguage: 'fr',
      onboardingCompletedAt: 1700000000000,
      defaultCalendarId: 'cal-gregorian',
      embeddingModelId: 'text-embedding-3-small',
      embeddingProviderId: 'prov-openai',
      appearance: {
        themeId: 'dark',
        readerFontScale: 'lg',
        density: 'compact',
      },
      defaultSuggestionCategories: {
        adventure: [
          { id: 'c1', label: 'Action', promptHint: 'act', color: '#f00', enabled: true, order: 0 },
        ],
        creative: [],
      },
    })
    expect(parsed.uiLanguage).toBe('fr')
    expect(parsed.onboardingCompletedAt).toBe(1700000000000)
    expect(parsed.defaultCalendarId).toBe('cal-gregorian')
    expect(parsed.embeddingModelId).toBe('text-embedding-3-small')
    expect(parsed.embeddingProviderId).toBe('prov-openai')
    expect(parsed.appearance.density).toBe('compact')
    expect(parsed.appearance.readerFontScale).toBe('lg')
    expect(parsed.appearance.themeId).toBe('dark')
    expect(parsed.defaultSuggestionCategories.adventure).toHaveLength(1)
  })

  it('accepts a partial defaultStorySettings (proving .partial() is wired)', () => {
    const parsed = appSettingsConfigSchema.parse({
      ...MINIMAL_EXISTING,
      defaultStorySettings: { chapterAutoClose: false },
    })
    expect(parsed.defaultStorySettings.chapterAutoClose).toBe(false)
  })

  it('rejects a defaultStorySettings with an invalid field type', () => {
    const result = appSettingsConfigSchema.safeParse({
      ...MINIMAL_EXISTING,
      defaultStorySettings: { chapterAutoClose: 'yes' },
    })
    expect(result.success).toBe(false)
  })

  it('rejects an invalid density value in appearance', () => {
    const result = appSettingsConfigSchema.safeParse({
      ...MINIMAL_EXISTING,
      appearance: { themeId: 't', readerFontScale: 'md', density: 'jumbo' },
    })
    expect(result.success).toBe(false)
  })

  it('names the four reader font-size keys in step order', () => {
    expect(READER_FONT_SCALES).toEqual(['sm', 'md', 'lg', 'xl'])
  })

  it.each([1, 1.2, 'huge', null])('rejects a readerFontScale of %j', (readerFontScale) => {
    const result = appSettingsConfigSchema.safeParse({
      ...MINIMAL_EXISTING,
      appearance: { themeId: 't', readerFontScale, density: 'compact' },
    })
    expect(result.success).toBe(false)
  })

  it('strips non-config columns (id, diagnostics, createdAt, updatedAt) from a full row', () => {
    const parsed = appSettingsConfigSchema.parse({
      id: 'singleton',
      diagnostics: { enabled: true, debug_level_enabled: false },
      createdAt: 1700000000000,
      updatedAt: 1700000000001,
      ...MINIMAL_EXISTING,
    })
    expect('id' in parsed).toBe(false)
    expect('diagnostics' in parsed).toBe(false)
    expect('createdAt' in parsed).toBe(false)
    expect('updatedAt' in parsed).toBe(false)
  })
})

describe('classifierWindowMaxEntries', () => {
  it('defaults to 20 when absent', () => {
    const parsed = appSettingsConfigSchema.parse({
      providers: [],
      profiles: [],
      assignments: {},
      defaultProviderId: null,
    })
    expect(parsed.classifierWindowMaxEntries).toBe(20)
  })

  it('rejects a non-positive cap', () => {
    expect(() =>
      appSettingsConfigSchema.parse({
        providers: [],
        profiles: [],
        assignments: {},
        defaultProviderId: null,
        classifierWindowMaxEntries: 0,
      }),
    ).toThrow()
  })
})

describe('closeLoreCreateCap', () => {
  const parseCap = (closeLoreCreateCap: number) =>
    appSettingsConfigSchema.safeParse({ ...MINIMAL_EXISTING, closeLoreCreateCap })

  it('reads an absent key as 3', () => {
    expect(appSettingsConfigSchema.parse(MINIMAL_EXISTING).closeLoreCreateCap).toBe(3)
  })

  it.each([0, 20])('takes %s, an end of its range', (cap) => {
    expect(parseCap(cap).data?.closeLoreCreateCap).toBe(cap)
  })

  it.each([-1, 21, 2.5])('refuses %s, naming the key', (cap) => {
    const result = parseCap(cap)

    expect(result.success).toBe(false)
    expect(result.error?.issues.map(({ path }) => path)).toEqual([['closeLoreCreateCap']])
  })

  it('exports its range from lib/db', () => {
    expect([CLOSE_LORE_CREATE_CAP_MIN, CLOSE_LORE_CREATE_CAP_MAX]).toEqual([0, 20])
  })
})
