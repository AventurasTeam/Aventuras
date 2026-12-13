import { generateText, streamText } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import {
  captureWire,
  WIRE_MODEL_IDS,
  WIRE_TYPES,
  wireProvider,
  type WireType,
} from './__tests__/wire-fixtures'
import { generateStructured } from './generate'
import { getModel } from './model'
import { createProviderModel } from './providers'
import { resolveModel, type ResolveModelConfig } from './resolve-model'

// generateStructured resolves to the registry's model over the fixture's fetch.
vi.mock('./model', () => ({ getModel: vi.fn() }))
vi.mock('./resolve-model', () => ({ resolveModel: vi.fn() }))

const THOUGHT = 'plan'
const DOCUMENT = '{"summary":"x"}'
const TAGGED = `<think>${THOUGHT}</think>${DOCUMENT}`

// tech-stack.md → Vercel AI SDK: the two types whose servers inline reasoning in the reply text.
const TAG_TYPES: readonly WireType[] = ['nvidia-nim', 'openai-compatible']
const OTHER_TYPES = WIRE_TYPES.filter((type) => !TAG_TYPES.includes(type))

function modelAnswering(
  type: WireType,
  text: string,
  textDeltas?: readonly string[],
): Parameters<typeof generateText>[0]['model'] {
  return createProviderModel(wireProvider(type), WIRE_MODEL_IDS[type], {
    settings: {},
    fetch: captureWire(type, { text, ...(textDeltas !== undefined ? { textDeltas } : {}) }).fetch,
  })
}

function useWire(type: WireType, text: string): ResolveModelConfig {
  const provider = wireProvider(type)
  const wireFetch = captureWire(type, { text }).fetch
  vi.mocked(getModel).mockImplementation((_providerId, modelId, options) =>
    createProviderModel(provider, modelId, { ...options, fetch: wireFetch }),
  )
  vi.mocked(resolveModel).mockReturnValue({
    ok: true,
    providerId: provider.id,
    providerType: type,
    modelId: WIRE_MODEL_IDS[type],
    params: {},
    fromOverride: false,
  })
  return { providers: [provider], profiles: [], assignments: {} }
}

describe('<think> extraction', () => {
  it.each(TAG_TYPES)('splits a %s reply into its reasoning and its text', async (type) => {
    const result = await generateText({
      model: modelAnswering(type, TAGGED),
      prompt: 'go',
      maxRetries: 0,
    })

    expect({ text: result.text, reasoning: result.reasoningText }).toEqual({
      text: DOCUMENT,
      reasoning: THOUGHT,
    })
  })

  it.each(TAG_TYPES)('parses a %s structured reply that opens with a think block', async (type) => {
    const res = await generateStructured(
      'classifier',
      { system: '', user: 'Summarise the turn.' },
      z.object({ summary: z.string() }),
      useWire(type, TAGGED),
      new AbortController().signal,
      { actionId: null },
    )

    expect(res).toMatchObject({ status: 'ok', value: { summary: 'x' } })
  })

  it.each(TAG_TYPES)('streams a %s think block as reasoning parts, not text', async (type) => {
    const result = streamText({
      model: modelAnswering(type, `<think>${THOUGHT}</think>The bell rang.`),
      prompt: 'go',
      maxRetries: 0,
    })

    let text = ''
    let reasoning = ''
    for await (const part of result.stream) {
      if (part.type === 'text-delta') text += part.text
      if (part.type === 'reasoning-delta') reasoning += part.text
    }
    expect({ text, reasoning }).toEqual({ text: 'The bell rang.', reasoning: THOUGHT })
  })

  it.each(TAG_TYPES)('streams a %s closing delimiter split across deltas', async (type) => {
    const result = streamText({
      model: modelAnswering(type, '', ['<think>pl', 'an</thi', 'nk>The bell', ' rang.']),
      prompt: 'go',
      maxRetries: 0,
    })

    let text = ''
    let reasoning = ''
    for await (const part of result.stream) {
      if (part.type === 'text-delta') text += part.text
      if (part.type === 'reasoning-delta') reasoning += part.text
    }
    expect({ text, reasoning }).toEqual({ text: 'The bell rang.', reasoning: THOUGHT })
  })

  it.each(OTHER_TYPES)('keeps a %s reply as sent, its think block included', async (type) => {
    const result = await generateText({
      model: modelAnswering(type, TAGGED),
      prompt: 'go',
      maxRetries: 0,
    })

    expect({ text: result.text, reasoning: result.reasoningText }).toEqual({
      text: TAGGED,
      reasoning: undefined,
    })
  })
})
