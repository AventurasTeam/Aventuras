import type { ProviderInstance } from '../../db'

export type WireType = ProviderInstance['type']

export const WIRE_TYPES: readonly WireType[] = [
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'nanogpt',
  'nvidia-nim',
  'openai-compatible',
]

/**
 * A model id per type that the adapters' own tables know: anthropic 'claude-sonnet-4-5', openai
 * 'gpt-5', google 'gemini-2.5-flash', openrouter 'z-ai/glm-5', nanogpt 'zai-org/glm-5', nvidia-nim
 * 'qwen/qwen3-235b-a22b', openai-compatible 'local-model'.
 */
export const WIRE_MODEL_IDS: Readonly<Record<WireType, string>> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-5',
  google: 'gemini-2.5-flash',
  openrouter: 'z-ai/glm-5',
  nanogpt: 'zai-org/glm-5',
  'nvidia-nim': 'qwen/qwen3-235b-a22b',
  'openai-compatible': 'local-model',
}

// Port 9 (discard) is never dialled: every call goes through an injected fetch.
const COMPATIBLE_ENDPOINT = 'http://127.0.0.1:9/v1'

/**
 * One provider value per type: id `prov-<type>`, apiKey `key-<type>`, no endpoint except
 * openai-compatible's `http://127.0.0.1:9/v1`. `patch` lands last; its `type` never overrides.
 */
export function wireProvider<T extends WireType>(
  type: T,
  patch: Partial<ProviderInstance> = {},
): ProviderInstance & { type: T } {
  return {
    id: `prov-${type}`,
    displayName: type,
    apiKey: `key-${type}`,
    favoriteModelIds: [],
    ...(type === 'openai-compatible' ? { endpoint: COMPATIBLE_ENDPOINT } : {}),
    ...patch,
    type,
  }
}

export type CapturedRequest = {
  readonly url: string
  readonly method: string
  readonly headers: Headers
  /** The parsed JSON body; undefined for a body-less or non-JSON request. */
  readonly body: Record<string, unknown> | undefined
}

export type WireReplyOptions = {
  /** Reply text; default 'ok'. */
  readonly text?: string
  /** 'length' maps to each wire's own cut stop. Default 'stop'. */
  readonly finish?: 'stop' | 'length'
  /** Omit the usage block. Default false. Anthropic's schema requires usage, so its call fails. */
  readonly noUsage?: boolean
  /** A non-2xx status with this JSON body instead of a reply. */
  readonly reject?: { readonly status: number; readonly body: unknown }
}

const PROMPT_TOKENS = 10
const COMPLETION_TOKENS = 2

type Reply = {
  readonly text: string
  readonly finish: 'stop' | 'length'
  readonly noUsage: boolean
}

/** A wire's answer: one JSON document, or the SSE frames of a stream in the order sent. */
type WireAnswer = { readonly json: unknown } | { readonly frames: readonly string[] }

type Answerer = (request: CapturedRequest, reply: Reply, streamed: boolean) => WireAnswer

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function jsonObjectOf(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

async function capturedRequestOf(
  input: Parameters<typeof fetch>[0],
  init: Parameters<typeof fetch>[1],
): Promise<CapturedRequest> {
  const request = input instanceof Request && init === undefined ? input : new Request(input, init)
  const text =
    request.method === 'GET' || request.method === 'HEAD' ? '' : await request.clone().text()
  return {
    url: request.url,
    method: request.method,
    headers: request.headers,
    body: jsonObjectOf(text),
  }
}

function modelOf(request: CapturedRequest): string {
  const model = request.body?.model
  return typeof model === 'string' ? model : 'wire-model'
}

function frame(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`
}

// Anthropic and the Responses API name each event; the parsers read only `data`.
function namedFrame(data: { readonly type: string; readonly [key: string]: unknown }): string {
  return `event: ${data.type}\n${frame(data)}`
}

const DONE_FRAME = 'data: [DONE]\n\n'

function usesJsonTool(request: CapturedRequest): boolean {
  const tools = request.body?.tools
  return Array.isArray(tools) && tools.some((tool) => isRecord(tool) && tool.name === 'json')
}

function toolInputOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(
      `wire-fixtures: Anthropic's JSON tool answers with parsed input, and ${JSON.stringify(text)} is not JSON`,
    )
  }
}

const anthropicAnswer: Answerer = (request, { text, finish, noUsage }, streamed) => {
  const jsonTool = usesJsonTool(request)
  const input = jsonTool ? toolInputOf(text) : undefined
  const stopReason = finish === 'length' ? 'max_tokens' : jsonTool ? 'tool_use' : 'end_turn'
  const message = {
    id: 'msg_wire',
    type: 'message',
    role: 'assistant',
    model: modelOf(request),
    stop_sequence: null,
  }
  if (!streamed) {
    return {
      json: {
        ...message,
        content: [
          jsonTool
            ? { type: 'tool_use', id: 'toolu_wire', name: 'json', input }
            : { type: 'text', text },
        ],
        stop_reason: stopReason,
        ...(noUsage
          ? {}
          : { usage: { input_tokens: PROMPT_TOKENS, output_tokens: COMPLETION_TOKENS } }),
      },
    }
  }
  return {
    frames: [
      namedFrame({
        type: 'message_start',
        message: {
          ...message,
          content: [],
          stop_reason: null,
          ...(noUsage ? {} : { usage: { input_tokens: PROMPT_TOKENS, output_tokens: 1 } }),
        },
      }),
      namedFrame({
        type: 'content_block_start',
        index: 0,
        content_block: jsonTool
          ? { type: 'tool_use', id: 'toolu_wire', name: 'json', input: {} }
          : { type: 'text', text: '' },
      }),
      namedFrame({
        type: 'content_block_delta',
        index: 0,
        delta: jsonTool
          ? { type: 'input_json_delta', partial_json: JSON.stringify(input) }
          : { type: 'text_delta', text },
      }),
      namedFrame({ type: 'content_block_stop', index: 0 }),
      namedFrame({
        type: 'message_delta',
        delta: { stop_reason: stopReason, stop_sequence: null },
        ...(noUsage ? {} : { usage: { output_tokens: COMPLETION_TOKENS } }),
      }),
      namedFrame({ type: 'message_stop' }),
    ],
  }
}

const responsesAnswer: Answerer = (request, { text, finish, noUsage }, streamed) => {
  const model = modelOf(request)
  const incomplete = finish === 'length' ? { reason: 'max_output_tokens' } : null
  const usage = noUsage
    ? {}
    : { usage: { input_tokens: PROMPT_TOKENS, output_tokens: COMPLETION_TOKENS } }
  const item = { type: 'message', id: 'msg_wire' }
  if (!streamed) {
    return {
      json: {
        id: 'resp_wire',
        created_at: 0,
        model,
        output: [
          { ...item, role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] },
        ],
        incomplete_details: incomplete,
        ...usage,
      },
    }
  }
  return {
    frames: [
      namedFrame({ type: 'response.created', response: { id: 'resp_wire', created_at: 0, model } }),
      namedFrame({ type: 'response.output_item.added', output_index: 0, item }),
      namedFrame({
        type: 'response.output_text.delta',
        item_id: item.id,
        output_index: 0,
        delta: text,
      }),
      namedFrame({ type: 'response.output_item.done', output_index: 0, item }),
      namedFrame({
        type: finish === 'length' ? 'response.incomplete' : 'response.completed',
        response: { incomplete_details: incomplete, ...usage },
      }),
    ],
  }
}

const geminiAnswer: Answerer = (_request, { text, finish, noUsage }, streamed) => {
  const finishReason = finish === 'length' ? 'MAX_TOKENS' : 'STOP'
  const usage = noUsage
    ? {}
    : {
        usageMetadata: {
          promptTokenCount: PROMPT_TOKENS,
          candidatesTokenCount: COMPLETION_TOKENS,
          totalTokenCount: PROMPT_TOKENS + COMPLETION_TOKENS,
        },
      }
  const content = { role: 'model', parts: [{ text }] }
  if (!streamed) {
    return { json: { candidates: [{ content, finishReason }], ...usage, responseId: 'resp_wire' } }
  }
  return {
    frames: [
      frame({ candidates: [{ content }], responseId: 'resp_wire' }),
      frame({ candidates: [{ finishReason }], ...usage, responseId: 'resp_wire' }),
    ],
  }
}

const chatAnswer: Answerer = (request, { text, finish, noUsage }, streamed) => {
  const head = { id: 'chatcmpl-wire', created: 0, model: modelOf(request) }
  const finishReason = finish === 'length' ? 'length' : 'stop'
  const usage = {
    prompt_tokens: PROMPT_TOKENS,
    completion_tokens: COMPLETION_TOKENS,
    total_tokens: PROMPT_TOKENS + COMPLETION_TOKENS,
  }
  if (!streamed) {
    return {
      json: {
        ...head,
        object: 'chat.completion',
        choices: [
          { index: 0, message: { role: 'assistant', content: text }, finish_reason: finishReason },
        ],
        ...(noUsage ? {} : { usage }),
      },
    }
  }
  const chunk = { ...head, object: 'chat.completion.chunk' }
  const streamOptions = request.body?.stream_options
  // As a server does: the usage chunk only when the request asked for it.
  const usageAsked = isRecord(streamOptions) && streamOptions.include_usage === true
  return {
    frames: [
      frame({
        ...chunk,
        choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }],
      }),
      frame({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }),
      ...(usageAsked && !noUsage ? [frame({ ...chunk, choices: [], usage })] : []),
      DONE_FRAME,
    ],
  }
}

const ANSWERERS: Readonly<Record<WireType, Answerer>> = {
  anthropic: anthropicAnswer,
  openai: responsesAnswer,
  google: geminiAnswer,
  openrouter: chatAnswer,
  nanogpt: chatAnswer,
  'nvidia-nim': chatAnswer,
  'openai-compatible': chatAnswer,
}

// Gemini streams from its own URL; every other wire flags the body.
function asksToStream(type: WireType, request: CapturedRequest): boolean {
  return type === 'google'
    ? request.url.includes(':streamGenerateContent')
    : request.body?.stream === true
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/**
 * A complete reply in `type`'s wire shape: JSON, or SSE when the request asked to stream. On
 * `anthropic`, a request whose `tools` holds a tool named `json` (the adapter's JSON tool) is
 * answered with a `tool_use` block named `json` whose input is `JSON.parse(text)`.
 */
export function wireReply(
  type: WireType,
  request: CapturedRequest,
  options: WireReplyOptions = {},
): Response {
  if (options.reject !== undefined) return jsonResponse(options.reject.body, options.reject.status)
  const reply: Reply = {
    text: options.text ?? 'ok',
    finish: options.finish ?? 'stop',
    noUsage: options.noUsage ?? false,
  }
  const answer = ANSWERERS[type](request, reply, asksToStream(type, request))
  if ('json' in answer) return jsonResponse(answer.json)
  return new Response(answer.frames.join(''), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

/** A fetch for `ProviderModelOptions.fetch` that records each request and answers with `wireReply`. */
export function captureWire(
  type: WireType,
  options: WireReplyOptions = {},
): { readonly fetch: typeof fetch; readonly requests: CapturedRequest[] } {
  const requests: CapturedRequest[] = []
  const wireFetch: typeof fetch = async (input, init) => {
    const request = await capturedRequestOf(input, init)
    requests.push(request)
    return wireReply(type, request, options)
  }
  return { fetch: wireFetch, requests }
}
