import { createRequire } from 'node:module'

import { anthropicModelCatalog } from '@ai-sdk/anthropic/internal'
import { openaiModelCatalog } from '@ai-sdk/openai/internal'
import { generateText } from 'ai'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { ReasoningLevel } from '../db'
import { captureWire, wireProvider, type WireType } from './__tests__/wire-fixtures'
import { buildCallSettings } from './generate'
import { createProviderModel } from './providers'
import { REASONING_LEVELS } from './reasoning'
import { temperatureMaxOf, temperatureSendOf } from './temperature'
import type { ProviderInstanceWithStub } from './types'

type Target = { readonly provider: ProviderInstanceWithStub; readonly wire: WireType }

const ANTHROPIC: Target = { provider: wireProvider('anthropic'), wire: 'anthropic' }
const OPENAI: Target = { provider: wireProvider('openai'), wire: 'openai' }
const COMPATIBLE: Target = {
  provider: wireProvider('openai-compatible'),
  wire: 'openai-compatible',
}
// The stub calls the Anthropic adapter, so its reply speaks Anthropic's wire.
const STUB: Target = {
  provider: {
    id: 'prov-stub',
    type: 'stub',
    displayName: 'Stub',
    apiKey: 'stub-key',
    favoriteModelIds: [],
  },
  wire: 'anthropic',
}

// Listed rows anthropicModelCatalog leaves out (documented: false), @ai-sdk/anthropic 4.0.113.
const ANTHROPIC_UNDOCUMENTED = [
  'claude-opus-4-1',
  'claude-opus-4-0',
  'claude-sonnet-4-0',
  'claude-3-haiku-20240307',
  'claude-haiku-4-5-20251001',
  'claude-opus-4-1-20250805',
  'claude-opus-4-20250514',
  'claude-opus-4-5-20251101',
  'claude-sonnet-4-20250514',
  'claude-sonnet-4-5-20250929',
]
// No row lists these: dated and provider-prefixed family members, legacy and unknown Claude ids,
// and a non-Claude id.
const ANTHROPIC_UNLISTED = [
  'claude-sonnet-4-6-20270101',
  'claude-sonnet-5-5-20270101',
  'us.anthropic.claude-opus-4-1-v1:0',
  'claude-opus-4@20250514',
  'claude-3-5-sonnet-latest',
  'claude-2.1',
  'claude-instant-1.2',
  'claude-mystery-9',
  'mistral-large',
]

const OPENAI_CATALOG_IDS = Object.entries(openaiModelCatalog)
  .filter(([, entry]) => entry.capabilities.language !== undefined)
  .map(([id]) => id)
// Listed language rows the catalog leaves out (documented: false), @ai-sdk/openai 4.0.128.
const OPENAI_UNDOCUMENTED = [
  'gpt-3.5-turbo',
  'gpt-3.5-turbo-0125',
  'gpt-3.5-turbo-1106',
  'gpt-3.5-turbo-16k',
  'gpt-3.5-turbo-instruct',
  'gpt-3.5-turbo-instruct-0914',
  'gpt-4.1-2025-04-14',
  'gpt-4.1-mini-2025-04-14',
  'gpt-4.1-nano-2025-04-14',
  'gpt-4o-2024-05-13',
  'gpt-4o-2024-08-06',
  'gpt-4o-2024-11-20',
  'gpt-4o-audio-preview',
  'gpt-4o-audio-preview-2024-12-17',
  'gpt-4o-audio-preview-2025-06-03',
  'gpt-4o-mini-2024-07-18',
  'gpt-4o-mini-audio-preview',
  'gpt-4o-mini-audio-preview-2024-12-17',
  'gpt-4o-mini-search-preview',
  'gpt-4o-mini-search-preview-2025-03-11',
  'gpt-4o-search-preview',
  'gpt-4o-search-preview-2025-03-11',
  'gpt-5-2025-08-07',
  'gpt-5-mini-2025-08-07',
  'gpt-5-nano-2025-08-07',
  'gpt-5-pro-2025-10-06',
  'gpt-5.1-2025-11-13',
  'gpt-5.1-codex-max',
  'gpt-5.2-2025-12-11',
  'gpt-5.2-codex',
  'gpt-5.2-pro-2025-12-11',
  'gpt-5.3-codex',
  'gpt-5.4-2026-03-05',
  'gpt-5.4-mini-2026-03-17',
  'gpt-5.4-nano-2026-03-17',
  'gpt-5.4-pro-2026-03-05',
  'gpt-5.5-2026-04-23',
  'o1',
  'o1-2024-12-17',
  'o3',
  'o3-2025-04-16',
  'o3-mini',
  'o3-mini-2025-01-31',
  'o4-mini',
  'o4-mini-2025-04-16',
]
// No row lists these: unlisted dates on listed bases, unlisted reasoning and chat ids, others.
const OPENAI_UNLISTED = [
  'gpt-5.4-2027-01-15',
  'gpt-5.5-2027-01-15',
  'gpt-6.2-sol-2027-01-15',
  'gpt-4o-2027-01-15',
  'gpt-7',
  'gpt-7-chat',
  'gpt-5-chat',
  'o9-mini',
  'ft:gpt-4o-mini:acme',
  'local-llama',
]

const LEVELS: readonly (ReasoningLevel | undefined)[] = [undefined, ...REASONING_LEVELS]

/** The `temperature` the adapter put on the request body, or undefined when it left it out. */
async function sentTemperature(
  target: Target,
  modelId: string,
  temperature: number,
  reasoning: ReasoningLevel | undefined,
): Promise<unknown> {
  const wire = captureWire(target.wire)
  const params = { temperature, maxOutput: 1000, ...(reasoning === undefined ? {} : { reasoning }) }
  await generateText({
    model: createProviderModel(target.provider, modelId, { settings: params, fetch: wire.fetch }),
    prompt: 'x',
    maxRetries: 0,
    ...buildCallSettings(params, target.wire, undefined),
  })
  const body = wire.requests[0]?.body
  if (body === undefined) throw new Error(`${target.provider.type} ${modelId} sent no JSON body`)
  return body.temperature
}

async function expectParity(target: Target, modelId: string): Promise<void> {
  const sends = new Map<ReasoningLevel | undefined, boolean>()
  for (const level of LEVELS) {
    sends.set(level, (await sentTemperature(target, modelId, 0.7, level)) !== undefined)
  }
  for (const level of LEVELS) {
    const verdict = temperatureSendOf(target.provider.type, modelId, level, undefined)
    const at = `${target.provider.type} ${modelId} at ${level ?? 'unset'} (${verdict})`
    expect(verdict === 'sent', `${at}: sent or not`).toBe(sends.get(level))
    if (verdict === 'dropped') {
      expect([...sends.values()], `${at}: no level may send it`).not.toContain(true)
    }
    if (verdict === 'dropped-while-reasoning') {
      expect(sends.get('none'), `${at}: reasoning none must send it`).toBe(true)
    }
  }
}

// ~1,000 captured calls, most with a dropped-temperature warning the SDK would print.
const logWarnings = globalThis.AI_SDK_LOG_WARNINGS
beforeAll(() => {
  globalThis.AI_SDK_LOG_WARNINGS = false
})
afterAll(() => {
  globalThis.AI_SDK_LOG_WARNINGS = logWarnings
})

const versionOf = (name: string): unknown =>
  (createRequire(import.meta.url)(`${name}/package.json`) as { version?: unknown }).version

describe('the adapter versions the undocumented rows were copied from', () => {
  // A bump must re-check ANTHROPIC_UNDOCUMENTED and OPENAI_UNDOCUMENTED first.
  it.each([
    ['@ai-sdk/anthropic', '4.0.113'],
    ['@ai-sdk/openai', '4.0.128'],
  ])('%s is %s', (name, version) => {
    expect(versionOf(name)).toBe(version)
  })
})

describe('temperatureSendOf agrees with the adapters it mirrors', () => {
  it("enumerates the packages' documented rows", () => {
    expect(Object.keys(anthropicModelCatalog)).toContain('claude-opus-5-5')
    expect(OPENAI_CATALOG_IDS).toContain('gpt-5.4')
  })

  it.each([
    ...Object.keys(anthropicModelCatalog),
    ...ANTHROPIC_UNDOCUMENTED,
    ...ANTHROPIC_UNLISTED,
  ])('anthropic %s', (modelId) => expectParity(ANTHROPIC, modelId))

  it.each(['happy', 'claude-opus-5-5'])(
    'the stub given %s, which calls the Anthropic adapter as one fixed model',
    (modelId) => expectParity(STUB, modelId),
  )

  it.each([...OPENAI_CATALOG_IDS, ...OPENAI_UNDOCUMENTED, ...OPENAI_UNLISTED])(
    'openai %s',
    (modelId) => expectParity(OPENAI, modelId),
  )
})

describe('temperatureMaxOf agrees with the adapters', () => {
  it('the Anthropic adapter sends 1.5 as 1', async () => {
    expect(await sentTemperature(ANTHROPIC, 'claude-opus-4-1', 1.5, undefined)).toBe(1)
    expect(temperatureMaxOf('anthropic')).toBe(1)
  })

  it('the stub, through the Anthropic adapter, sends 1.5 as 1', async () => {
    expect(await sentTemperature(STUB, 'happy', 1.5, undefined)).toBe(1)
    expect(temperatureMaxOf('stub')).toBe(1)
  })

  it('an OpenAI-compatible server gets 2 as set', async () => {
    expect(await sentTemperature(COMPATIBLE, 'local-model', 2, undefined)).toBe(2)
    expect(temperatureMaxOf('openai-compatible')).toBe(2)
  })
})
