import { vi } from 'vitest'

/** One request the recording fetch saw. */
export type RecordedRequest = {
  url: string
  /** Lower-cased header names. */
  headers: Record<string, string>
  body: Record<string, unknown>
}

/**
 * Answers one request; `index` is its zero-based position among all this fetch has seen. The
 * fetch awaits it before answering.
 */
export type Responder = (request: RecordedRequest, index: number) => Response | Promise<Response>

/**
 * Stands in for the global fetch, which the provider path reads at call time: each request is
 * recorded before `respond` answers it, so a test can write settings between two calls of one run.
 */
export function recordingFetch(respond: Responder): {
  fetch: typeof fetch
  requests: readonly RecordedRequest[]
} {
  const requests: RecordedRequest[] = []
  const recorded = vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init)
    const text = await request.clone().text()
    const entry: RecordedRequest = {
      url: request.url,
      headers: Object.fromEntries(request.headers.entries()),
      body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
    }
    requests.push(entry)
    return respond(entry, requests.length - 1)
  })
  return { fetch: recorded, requests }
}

/** An OpenAI-compatible SSE completion streaming `tokens` (the shape `sseFetch` sends). */
export function sseReply(tokens: readonly string[]): Response {
  const chunk = (choice: Record<string, unknown>): string =>
    `data: ${JSON.stringify({ object: 'chat.completion.chunk', choices: [{ index: 0, ...choice }] })}\n\n`
  const body = [
    ...tokens.map((content) => chunk({ delta: { content }, finish_reason: null })),
    chunk({ delta: {}, finish_reason: 'stop' }),
    'data: [DONE]\n\n',
  ].join('')
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/** A non-streamed OpenAI-compatible completion whose message content is `content`. */
export function chatReply(content: string): Response {
  return completion({ role: 'assistant', content }, 'stop')
}

/** A non-streamed OpenAI-compatible completion whose message holds one tool call. */
export function toolCallReply(call: { id: string; name: string; arguments: string }): Response {
  return completion(
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } },
      ],
    },
    'tool_calls',
  )
}

// A zero usage reads as unreported, so the truncation cross-check stays quiet.
function completion(message: Record<string, unknown>, finishReason: string): Response {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-recorded',
      object: 'chat.completion',
      created: 0,
      model: 'recorded',
      choices: [{ index: 0, message, finish_reason: finishReason }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
}
