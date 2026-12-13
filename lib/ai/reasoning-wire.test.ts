import { generateText } from 'ai'
import { describe, expect, it } from 'vitest'

import type { ModelSettings, ReasoningLevel } from '../db'
import { captureWire, WIRE_MODEL_IDS, wireProvider, type WireType } from './__tests__/wire-fixtures'
import { buildCallSettings } from './generate'
import { createProviderModel } from './providers'
import { REASONING_LEVELS } from './reasoning'

// The body the real adapter builds at each level. A regression below the app's own code (an
// adapter that drops a level, or ignores the option it's handed) shows here at every level;
// request-shape.test.ts pins each type's field at medium only.

// carrier: the field isn't model-gated, so every level must show in the body.
// native: the adapter maps the level per model, so only "the level changes the body" holds.
const TIER: Record<WireType, 'carrier' | 'native'> = {
  openrouter: 'carrier',
  nanogpt: 'carrier',
  'nvidia-nim': 'carrier',
  'openai-compatible': 'carrier',
  openai: 'native',
  anthropic: 'native',
  google: 'native',
}

const PROVIDERS_UNDER_TEST = Object.keys(TIER) as WireType[]

async function bodyAt(
  type: WireType,
  params: ModelSettings,
  modelId: string = WIRE_MODEL_IDS[type],
): Promise<Record<string, unknown>> {
  const wire = captureWire(type)
  const model = createProviderModel(wireProvider(type), modelId, {
    settings: params,
    fetch: wire.fetch,
  })
  await generateText({
    model,
    prompt: 'x',
    maxRetries: 0,
    ...buildCallSettings(params, type, undefined),
  })
  expect(wire.requests, `${type} sent one request`).toHaveLength(1)
  const body = wire.requests[0]?.body
  if (body === undefined) throw new Error(`${type} sent no JSON body`)
  return body
}

const atLevel = (type: WireType, level: ReasoningLevel) =>
  bodyAt(type, { temperature: 0.7, maxOutput: 1000, reasoning: level })

/** path -> value for every leaf of a JSON value. */
function leaves(value: unknown, path = ''): Map<string, string> {
  const out = new Map<string, string>()
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      for (const [p, v] of leaves(child, `${path}/${key}`)) out.set(p, v)
    }
  } else {
    out.set(path, JSON.stringify(value))
  }
  return out
}

/** Whether every leaf of `a` is also in `b`: `a` says nothing that `b` does not. */
function isSubset(a: unknown, b: unknown): boolean {
  const inB = leaves(b)
  return [...leaves(a)].every(([path, value]) => inB.get(path) === value)
}

describe('reasoning levels on the wire', () => {
  describe.each(PROVIDERS_UNDER_TEST.filter((p) => TIER[p] === 'carrier'))('%s', (type) => {
    it('states "none" and every other level, each as a different request', async () => {
      const none = await atLevel(type, 'none')

      for (const level of REASONING_LEVELS.filter((l) => l !== 'none')) {
        const body = await atLevel(type, level)
        expect(isSubset(none, body), `${type}: "none" is just ${level} with a gap`).toBe(false)
        expect(isSubset(body, none), `${type}: ${level} never reached the request`).toBe(false)
      }
    })

    it('sends every level as a distinct request', async () => {
      const bodies: string[] = []
      for (const level of REASONING_LEVELS) bodies.push(JSON.stringify(await atLevel(type, level)))

      expect(new Set(bodies).size, `${type} collapses two levels into one request`).toBe(
        REASONING_LEVELS.length,
      )
    })
  })

  describe.each(PROVIDERS_UNDER_TEST.filter((p) => TIER[p] === 'native'))('%s', (type) => {
    it('lets the reasoning setting change the request', async () => {
      const none = JSON.stringify(await atLevel(type, 'none'))
      const others: string[] = []
      for (const level of REASONING_LEVELS.filter((l) => l !== 'none')) {
        others.push(JSON.stringify(await atLevel(type, level)))
      }

      expect(
        others.some((body) => body !== none),
        `${type} ignores the reasoning setting`,
      ).toBe(true)
    })
  })
})

const DISABLED = { type: 'disabled' }
const ADAPTIVE = { type: 'adaptive', display: 'summarized' }
const budget = (tokens: number) => ({ type: 'enabled', budget_tokens: tokens })

function anthropicReasoningOf(body: Record<string, unknown>) {
  const outputConfig = body.output_config as { effort?: unknown } | undefined
  return { thinking: body.thinking, effort: outputConfig?.effort, maxTokens: body.max_tokens }
}

// [model, level, thinking, output_config.effort, max_tokens unset, max_tokens at max output 1,000]
const ANTHROPIC_ROWS: readonly (readonly [
  string,
  ReasoningLevel,
  unknown,
  string | undefined,
  number,
  number,
])[] = [
  // A listed budget row: the budget is a share of the row's 64,000, the sum cut to 64,000.
  ['claude-sonnet-4-5', 'none', DISABLED, undefined, 64_000, 1_000],
  ['claude-sonnet-4-5', 'minimal', budget(1_280), undefined, 64_000, 2_280],
  ['claude-sonnet-4-5', 'low', budget(6_400), undefined, 64_000, 7_400],
  ['claude-sonnet-4-5', 'medium', budget(19_200), undefined, 64_000, 20_200],
  ['claude-sonnet-4-5', 'high', budget(38_400), undefined, 64_000, 39_400],
  ['claude-sonnet-4-5', 'xhigh', budget(57_600), undefined, 64_000, 58_600],
  ['claude-sonnet-4-5', 'max', budget(60_800), undefined, 64_000, 61_800],
  // A listed adaptive row without xhigh: effort, no budget.
  ['claude-sonnet-4-6', 'none', DISABLED, undefined, 128_000, 1_000],
  ['claude-sonnet-4-6', 'minimal', ADAPTIVE, 'low', 128_000, 1_000],
  ['claude-sonnet-4-6', 'low', ADAPTIVE, 'low', 128_000, 1_000],
  ['claude-sonnet-4-6', 'medium', ADAPTIVE, 'medium', 128_000, 1_000],
  ['claude-sonnet-4-6', 'high', ADAPTIVE, 'high', 128_000, 1_000],
  ['claude-sonnet-4-6', 'xhigh', ADAPTIVE, 'high', 128_000, 1_000],
  ['claude-sonnet-4-6', 'max', ADAPTIVE, 'max', 128_000, 1_000],
  // An unlisted claude- id: the generic row, adaptive with xhigh, 128,000 and no ceiling.
  ['claude-sonnet-9-9', 'none', DISABLED, undefined, 128_000, 1_000],
  ['claude-sonnet-9-9', 'minimal', ADAPTIVE, 'low', 128_000, 1_000],
  ['claude-sonnet-9-9', 'low', ADAPTIVE, 'low', 128_000, 1_000],
  ['claude-sonnet-9-9', 'medium', ADAPTIVE, 'medium', 128_000, 1_000],
  ['claude-sonnet-9-9', 'high', ADAPTIVE, 'high', 128_000, 1_000],
  ['claude-sonnet-9-9', 'xhigh', ADAPTIVE, 'xhigh', 128_000, 1_000],
  ['claude-sonnet-9-9', 'max', ADAPTIVE, 'max', 128_000, 1_000],
  // An id with no claude- in it: the legacy row, budgets over 4,096 (at least 1,024), no ceiling.
  ['my-anthropic-proxy-model', 'none', DISABLED, undefined, 4_096, 1_000],
  ['my-anthropic-proxy-model', 'minimal', budget(1_024), undefined, 5_120, 2_024],
  ['my-anthropic-proxy-model', 'low', budget(1_024), undefined, 5_120, 2_024],
  ['my-anthropic-proxy-model', 'medium', budget(1_229), undefined, 5_325, 2_229],
  ['my-anthropic-proxy-model', 'high', budget(2_458), undefined, 6_554, 3_458],
  ['my-anthropic-proxy-model', 'xhigh', budget(3_686), undefined, 7_782, 4_686],
  ['my-anthropic-proxy-model', 'max', budget(3_891), undefined, 7_987, 4_891],
  // Two rows that can't turn thinking off: none goes out as their lowest setting.
  ['claude-sonnet-5-5', 'none', { type: 'between_tools' }, undefined, 128_000, 1_000],
  ['claude-opus-5-5', 'none', undefined, 'low', 128_000, 1_000],
]

describe('Anthropic per level', () => {
  it.each(ANTHROPIC_ROWS)(
    '%s at %s sends thinking %j, effort %s, max_tokens %d (%d at max output 1,000)',
    async (modelId, level, thinking, effort, maxTokens, maxTokensAt1000) => {
      const unset = await bodyAt('anthropic', { reasoning: level }, modelId)
      expect(anthropicReasoningOf(unset)).toEqual({ thinking, effort, maxTokens })

      const capped = await bodyAt('anthropic', { reasoning: level, maxOutput: 1_000 }, modelId)
      expect(anthropicReasoningOf(capped)).toEqual({ thinking, effort, maxTokens: maxTokensAt1000 })
    },
  )
})

// [model, level, generationConfig.thinkingConfig], each at a max output of 1,000
const GOOGLE_ROWS: readonly (readonly [string, ReasoningLevel, Record<string, unknown>])[] = [
  // A budget model: a share of a fixed 65,536, capped at the model's 24,576.
  ['gemini-2.5-flash', 'none', { thinkingBudget: 0 }],
  ['gemini-2.5-flash', 'minimal', { thinkingBudget: 1_311, includeThoughts: true }],
  ['gemini-2.5-flash', 'low', { thinkingBudget: 6_554, includeThoughts: true }],
  ['gemini-2.5-flash', 'medium', { thinkingBudget: 19_661, includeThoughts: true }],
  ['gemini-2.5-flash', 'high', { thinkingBudget: 24_576, includeThoughts: true }],
  ['gemini-2.5-flash', 'xhigh', { thinkingBudget: 24_576, includeThoughts: true }],
  ['gemini-2.5-flash', 'max', { thinkingBudget: 24_576, includeThoughts: true }],
  // A level model: the nearest level it lists.
  ['gemini-3-flash-preview', 'none', { thinkingLevel: 'minimal' }],
  ['gemini-3-flash-preview', 'minimal', { thinkingLevel: 'minimal', includeThoughts: true }],
  ['gemini-3-flash-preview', 'low', { thinkingLevel: 'low', includeThoughts: true }],
  ['gemini-3-flash-preview', 'medium', { thinkingLevel: 'medium', includeThoughts: true }],
  ['gemini-3-flash-preview', 'high', { thinkingLevel: 'high', includeThoughts: true }],
  ['gemini-3-flash-preview', 'xhigh', { thinkingLevel: 'high', includeThoughts: true }],
  ['gemini-3-flash-preview', 'max', { thinkingLevel: 'high', includeThoughts: true }],
]

describe('Google per level', () => {
  it.each(GOOGLE_ROWS)(
    '%s at %s sends thinkingConfig %j beside maxOutputTokens 1,000',
    async (modelId, level, thinkingConfig) => {
      const body = await bodyAt('google', { reasoning: level, maxOutput: 1_000 }, modelId)

      expect(body).toHaveProperty('generationConfig.thinkingConfig', thinkingConfig)
      expect(body).toHaveProperty('generationConfig.maxOutputTokens', 1_000)
    },
  )
})

// [model, level, reasoning.effort]: the nearest effort the model's catalog row lists.
const OPENAI_ROWS: readonly (readonly [string, ReasoningLevel, string])[] = [
  ['o3', 'none', 'low'],
  ['o3', 'minimal', 'low'],
  ['o3', 'low', 'low'],
  ['o3', 'medium', 'medium'],
  ['o3', 'high', 'high'],
  ['o3', 'xhigh', 'high'],
  ['o3', 'max', 'high'],
  ['gpt-5', 'none', 'minimal'],
  ['gpt-5', 'minimal', 'minimal'],
  ['gpt-5', 'low', 'low'],
  ['gpt-5', 'medium', 'medium'],
  ['gpt-5', 'high', 'high'],
  ['gpt-5', 'xhigh', 'high'],
  ['gpt-5', 'max', 'high'],
]

describe('OpenAI per level', () => {
  it.each(OPENAI_ROWS)('%s at %s sends reasoning.effort %s', async (modelId, level, effort) => {
    const body = await bodyAt('openai', { reasoning: level }, modelId)

    expect(body.reasoning).toEqual({ effort, summary: 'detailed' })
  })
})
