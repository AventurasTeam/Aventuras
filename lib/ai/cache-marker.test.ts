import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { captureWire, wireProvider, type CapturedRequest } from './__tests__/wire-fixtures'
import { anthropicCacheMarkerMiddleware } from './cache-marker'
import { generateStructured, type PromptHalves } from './generate'
import { getModel } from './model'
import { createProviderModel } from './providers'
import type { ResolveModelConfig } from './resolve-model'
import { generateToolStep } from './tool-step'

// The gate reads the resolved model id, so the real resolver and runProviderCall run; only the
// provider lookup is swapped for the registry over a capturing fetch.
vi.mock('./model', () => ({ getModel: vi.fn() }))

const MARK = { cacheControl: { type: 'ephemeral' } }

async function transform(params: Record<string, unknown>) {
  return anthropicCacheMarkerMiddleware().transformParams!({
    type: 'generate',
    params: params as never,
    model: {} as never,
  })
}

const user = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] })

describe('anthropicCacheMarkerMiddleware', () => {
  it('marks the last system message and nothing else', async () => {
    const out = await transform({
      prompt: [
        { role: 'system', content: 'First.' },
        { role: 'system', content: 'Second.' },
        user('Go.'),
        user('Again.'),
      ],
      temperature: 0.5,
    })

    expect(out).toEqual({
      prompt: [
        { role: 'system', content: 'First.' },
        { role: 'system', content: 'Second.', providerOptions: { anthropic: MARK } },
        user('Go.'),
        user('Again.'),
      ],
      temperature: 0.5,
    })
  })

  it("keeps the message's other provider options, anthropic ones included", async () => {
    const out = await transform({
      prompt: [
        {
          role: 'system',
          content: 'Rules.',
          providerOptions: { anthropic: { other: 1 }, openaiCompatible: { x: true } },
        },
        user('Go.'),
      ],
    })

    expect(out.prompt[0]).toEqual({
      role: 'system',
      content: 'Rules.',
      providerOptions: { anthropic: { other: 1, ...MARK }, openaiCompatible: { x: true } },
    })
  })

  it('passes a prompt with no system message through unchanged', async () => {
    const params = { prompt: [user('Go.')] }
    expect(await transform(params)).toEqual({ prompt: [user('Go.')] })
  })
})

const HALVES: PromptHalves = { system: 'You keep the chronicle.', user: 'Summarise the turn.' }

function useOpenRouter(modelId: string): {
  config: ResolveModelConfig
  requests: CapturedRequest[]
} {
  const provider = wireProvider('openrouter')
  const wire = captureWire('openrouter', { text: '{"summary":"The bell rang."}' })
  vi.mocked(getModel).mockImplementation((_providerId, id, options) =>
    createProviderModel(provider, id, { ...options, fetch: wire.fetch }),
  )
  return {
    config: {
      providers: [provider],
      profiles: [
        {
          id: 'prof',
          kind: 'agent',
          name: 'Agent',
          modelRef: { providerId: provider.id, modelId },
        },
      ],
      assignments: { classifier: 'prof', 'lore-mgmt': 'prof' },
    },
    requests: wire.requests,
  }
}

const CALLS = {
  'a structured call': (config: ResolveModelConfig) =>
    generateStructured(
      'classifier',
      HALVES,
      z.object({ summary: z.string() }),
      config,
      new AbortController().signal,
      { actionId: null, cacheSystemPrefix: true },
    ),
  'a tool step': (config: ResolveModelConfig) =>
    generateToolStep(
      'lore-mgmt',
      {
        prompt: HALVES,
        messages: [],
        tools: { finish: { description: 'End the task.', inputSchema: z.object({}) } },
        firstCall: true,
      },
      config,
      new AbortController().signal,
      { actionId: null, cacheSystemPrefix: true },
    ),
}
const CALL_NAMES = Object.keys(CALLS) as (keyof typeof CALLS)[]

type SentMessage = { role: string; content: unknown }

const systemSent = (requests: readonly CapturedRequest[]): SentMessage | undefined =>
  (requests[0]?.body?.messages as SentMessage[] | undefined)?.find((m) => m.role === 'system')

// architecture.md → System and user halves: OpenRouter carries the marker to its anthropic/ models.
describe('the marker through OpenRouter', () => {
  it.each(CALL_NAMES)('marks the system text of %s to an anthropic/ model', async (name) => {
    const { config, requests } = useOpenRouter('anthropic/claude-sonnet-4.5')

    await CALLS[name](config)

    expect(requests).toHaveLength(1)
    expect(requests[0]!.body!.model).toBe('anthropic/claude-sonnet-4.5')
    expect(systemSent(requests)).toEqual({
      role: 'system',
      content: [expect.objectContaining({ type: 'text', cache_control: { type: 'ephemeral' } })],
    })
  })

  it.each(CALL_NAMES)('leaves %s to an openai/ model unmarked', async (name) => {
    const { config, requests } = useOpenRouter('openai/gpt-5')

    await CALLS[name](config)

    expect(requests).toHaveLength(1)
    expect(systemSent(requests)).toEqual({
      role: 'system',
      content: [expect.objectContaining({ type: 'text' })],
    })
    expect(JSON.stringify(requests[0]!.body)).not.toContain('cache_control')
  })
})
