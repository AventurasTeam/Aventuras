import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { generateText } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runProviderCall, streamProviderCall } from './provider-call'

const generateTextMock = vi.fn()
const streamTextMock = vi.fn()
vi.mock('ai', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  return {
    ...real,
    generateText: (...args: unknown[]) => generateTextMock(...args),
    streamText: (...args: unknown[]) => streamTextMock(...args),
  }
})

// The SDK's own generateText, for the case that runs a call through a real adapter.
const realGenerateText = (await vi.importActual<{ generateText: typeof generateText }>('ai'))
  .generateText

afterEach(() => {
  generateTextMock.mockReset()
  streamTextMock.mockReset()
})

// A real openai-compatible model whose fetch records each body it is sent.
function capturingModel() {
  const sent: unknown[] = []
  const capture: typeof fetch = async (_input, init) => {
    sent.push(init?.body)
    return Response.json({
      id: 'chatcmpl-1',
      object: 'chat.completion',
      created: 0,
      model: 'local-model',
      choices: [
        { index: 0, message: { role: 'assistant', content: 'Fine.' }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    })
  }
  const model = createOpenAICompatible({
    name: 'local',
    baseURL: 'http://127.0.0.1:9/v1',
    fetch: capture,
  })('local-model')
  return { model, sent }
}

describe('runProviderCall', () => {
  it('forces maxRetries:0 and passes the full options through to generateText', async () => {
    generateTextMock.mockResolvedValue({ text: 'hello' })
    const signal = new AbortController().signal
    const result = await runProviderCall({
      model: {} as never,
      prompt: 'go',
      abortSignal: signal,
      timeout: { totalMs: 60000, stepMs: 10000, chunkMs: 5000 },
      temperature: 0.7,
    })
    expect(result).toEqual({ text: 'hello' })
    expect(generateTextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        maxRetries: 0,
        prompt: 'go',
        abortSignal: signal,
        timeout: { totalMs: 60000, stepMs: 10000, chunkMs: 5000 },
        temperature: 0.7,
      }),
    )
  })

  it('overrides a caller-supplied maxRetries with 0', async () => {
    generateTextMock.mockResolvedValue({ text: 'ok' })
    await runProviderCall({ model: {} as never, prompt: 'go', maxRetries: 5 })
    expect(generateTextMock).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 0 }))
  })

  // generation-pipeline.md → Cut-off replies: a cut names the max output the request sent.
  it('asks generateText to keep the request body', async () => {
    generateTextMock.mockResolvedValue({ text: 'ok' })
    await runProviderCall({ model: {} as never, prompt: 'go' })
    expect(generateTextMock).toHaveBeenCalledWith(
      expect.objectContaining({ include: { requestBody: true } }),
    )
  })

  it('returns the body the provider was sent, through the real openai-compatible adapter', async () => {
    const { model, sent } = capturingModel()
    generateTextMock.mockImplementationOnce(realGenerateText)

    const result = await runProviderCall({ model, prompt: 'go', maxOutputTokens: 64 })

    expect(sent).toHaveLength(1)
    expect(typeof sent[0]).toBe('string')
    expect(result.finalStep.request.body).toBe(sent[0])
  })

  it("keeps a caller's other include keys, with the request body still forced on", async () => {
    const { model, sent } = capturingModel()
    generateTextMock.mockImplementationOnce(realGenerateText)

    const result = await runProviderCall({
      model,
      prompt: 'go',
      include: { requestBody: false, responseBody: true },
    })

    expect(sent).toHaveLength(1)
    expect(result.finalStep.request.body).toBe(sent[0])
    expect(result.finalStep.response.body).toMatchObject({ id: 'chatcmpl-1' })
  })
})

describe('streamProviderCall', () => {
  it('forces maxRetries:0 on streamText', () => {
    streamTextMock.mockReturnValue({ textStream: {} })
    streamProviderCall({ model: {} as never, prompt: 'go', timeout: { chunkMs: 5000 } })
    expect(streamTextMock).toHaveBeenCalledWith(
      expect.objectContaining({ maxRetries: 0, prompt: 'go', timeout: { chunkMs: 5000 } }),
    )
  })
})
