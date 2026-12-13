import { isJsonObject } from '@/lib/json-object'

import type { ProviderInstance } from '../../db'

export type WireType = ProviderInstance['type']

/** A model id per type that the adapters' own tables know; openai-compatible's is unlisted. */
export const WIRE_MODEL_IDS: Readonly<Record<WireType, string>> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-5',
  google: 'gemini-2.5-flash',
  openrouter: 'z-ai/glm-5',
  nanogpt: 'zai-org/glm-5',
  'nvidia-nim': 'qwen/qwen3-235b-a22b',
  'openai-compatible': 'local-model',
}

export const WIRE_TYPES = Object.keys(WIRE_MODEL_IDS) as readonly WireType[]

/** Per type, a custom JSON key in its adapter's names, and what the body holds at maxOutput 500. */
export const WIRE_CUSTOM_JSON: Readonly<
  Record<WireType, { customJson: Record<string, unknown>; sent: Record<string, unknown> }>
> = {
  anthropic: { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  openai: { customJson: { service_tier: 'flex' }, sent: { service_tier: 'flex' } },
  google: {
    customJson: { generationConfig: { topK: 7 } },
    sent: { generationConfig: { maxOutputTokens: 500, topK: 7 } },
  },
  openrouter: { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  nanogpt: { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  'nvidia-nim': { customJson: { top_k: 7 }, sent: { top_k: 7 } },
  'openai-compatible': { customJson: { top_k: 7 }, sent: { top_k: 7 } },
}

// Port 9 (discard) is never dialled: every call goes through an injected fetch.
const COMPATIBLE_ENDPOINT = 'http://127.0.0.1:9/v1'

/**
 * One provider value per type: id `prov-<type>`, apiKey `key-<type>`, no endpoint except
 * openai-compatible's `http://127.0.0.1:9/v1`. `patch` lands last.
 */
export function wireProvider<T extends WireType>(
  type: T,
  patch: Partial<Omit<ProviderInstance, 'type'>> = {},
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

type TextReplyOptions = {
  /** Reply text; default 'ok'. */
  readonly text?: string
  /** A chat-completions stream sends its text as these deltas, one frame each, in place of `text`. */
  readonly textDeltas?: readonly string[]
  /** 'length' maps to each wire's own cut stop. Default 'stop'. */
  readonly finish?: 'stop' | 'length'
  /** Omit the usage block. Default false. Anthropic's schema requires usage, so its call fails. */
  readonly noUsage?: boolean
  readonly reject?: never
  readonly toolCall?: never
}

type ToolCallReplyOptions = {
  /** Answer with one tool call instead of text. */
  readonly toolCall: { readonly name: string; readonly input: Record<string, unknown> }
  /** Omit the usage block. Default false. */
  readonly noUsage?: boolean
  readonly text?: never
  readonly textDeltas?: never
  readonly finish?: never
  readonly reject?: never
}

type RejectionOptions = {
  /** A non-2xx status with this JSON body instead of a reply; `contentType` defaults to JSON. */
  readonly reject: {
    readonly status: number
    readonly body: unknown
    readonly contentType?: string
  }
  readonly text?: never
  readonly textDeltas?: never
  readonly finish?: never
  readonly noUsage?: never
  readonly toolCall?: never
}

export type WireReplyOptions = TextReplyOptions | ToolCallReplyOptions | RejectionOptions

const PROMPT_TOKENS = 10
const COMPLETION_TOKENS = 2

type Reply = {
  readonly text: string
  readonly textDeltas?: readonly string[]
  readonly finish: 'stop' | 'length'
  readonly noUsage: boolean
}

/** A wire's answer: one JSON document, or the SSE frames of a stream in the order sent. */
type WireAnswer = { readonly json: unknown } | { readonly frames: readonly string[] }

type Answerer = (request: CapturedRequest, reply: Reply, streamed: boolean) => WireAnswer

function jsonObjectOf(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return isJsonObject(parsed) ? parsed : undefined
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
  return Array.isArray(tools) && tools.some((tool) => isJsonObject(tool) && tool.name === 'json')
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

const chatAnswer: Answerer = (request, { text, textDeltas, finish, noUsage }, streamed) => {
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
  const usageAsked = isJsonObject(streamOptions) && streamOptions.include_usage === true
  return {
    frames: [
      ...(textDeltas ?? [text]).map((content, i) =>
        frame({
          ...chunk,
          choices: [
            {
              index: 0,
              delta: i === 0 ? { role: 'assistant', content } : { content },
              finish_reason: null,
            },
          ],
        }),
      ),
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

function jsonResponse(body: unknown, status = 200, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': contentType } })
}

/**
 * A complete reply in `type`'s wire shape: JSON, or SSE when the request asked to stream. On
 * `anthropic`, a request carrying the adapter's `json` tool gets a `tool_use` of the parsed text.
 */
export function wireReply(
  type: WireType,
  request: CapturedRequest,
  options: WireReplyOptions = {},
): Response {
  const { reject } = options
  if (reject !== undefined) return jsonResponse(reject.body, reject.status, reject.contentType)
  if (options.toolCall !== undefined) {
    return toolCallReply(type, request, options.toolCall, options.noUsage !== true)
  }
  const reply: Reply = {
    text: options.text ?? 'ok',
    ...(options.textDeltas !== undefined ? { textDeltas: options.textDeltas } : {}),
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

type WireToolCall = ToolCallReplyOptions['toolCall']

// A tool step never streams (runProviderCall is generateText), so a tool-call reply is JSON only.
function toolCallReply(
  type: WireType,
  request: CapturedRequest,
  call: WireToolCall,
  withUsage: boolean,
): Response {
  if (asksToStream(type, request)) {
    throw new Error(`wire-fixtures: a ${type} tool-call reply is JSON only; this request streams`)
  }
  return jsonResponse(toolCallBody(type, request, call, withUsage))
}

// Ids fixed per tool name so a test can name what a replay carries: openai `rs-<name>` reasoning
// item (when encrypted reasoning is requested, as under `store: false`), google `sig-<name>`.
function toolCallBody(
  type: WireType,
  request: CapturedRequest,
  call: WireToolCall,
  withUsage: boolean,
): Record<string, unknown> {
  const model = String(request.body?.model ?? '')
  const args = JSON.stringify(call.input)
  switch (type) {
    case 'anthropic':
      return {
        type: 'message',
        id: 'msg-tool',
        role: 'assistant',
        model,
        content: [
          { type: 'tool_use', id: `toolu-${call.name}`, name: call.name, input: call.input },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        ...(withUsage ? { usage: { input_tokens: 10, output_tokens: 5 } } : {}),
      }
    case 'openai': {
      const include = request.body?.include
      const reasons = Array.isArray(include) && include.includes('reasoning.encrypted_content')
      return {
        id: 'resp-tool',
        object: 'response',
        created_at: 0,
        status: 'completed',
        model,
        output: [
          ...(reasons
            ? [
                {
                  type: 'reasoning',
                  id: `rs-${call.name}`,
                  encrypted_content: `enc-${call.name}`,
                  summary: [{ type: 'summary_text', text: `Calls ${call.name}.` }],
                },
              ]
            : []),
          {
            type: 'function_call',
            id: `fc-${call.name}`,
            call_id: `call-${call.name}`,
            name: call.name,
            arguments: args,
            status: 'completed',
          },
        ],
        ...(withUsage ? { usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } : {}),
      }
    }
    case 'google':
      return {
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  functionCall: { name: call.name, args: call.input },
                  thoughtSignature: `sig-${call.name}`,
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
        ...(withUsage
          ? {
              usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
            }
          : {}),
      }
    case 'openrouter':
    case 'nanogpt':
    case 'nvidia-nim':
    case 'openai-compatible':
      return {
        id: 'chatcmpl-tool',
        object: 'chat.completion',
        created: 0,
        model,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: `call-${call.name}`,
                  type: 'function',
                  function: { name: call.name, arguments: args },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        ...(withUsage
          ? { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }
          : {}),
      }
  }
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

/** Like `captureWire`, but an SSE reply releases one frame per `release()` call. */
export function captureSlowWire(type: WireType): {
  readonly fetch: typeof fetch
  readonly requests: CapturedRequest[]
  readonly release: () => void
} {
  const wire = captureWire(type)
  const encoder = new TextEncoder()
  let open = 0
  let credits = 0
  let wake: (() => void) | undefined
  // A release with no stream open is dropped: banked, it would let the next stream run ahead.
  const release = (): void => {
    if (open === 0) return
    credits += 1
    wake?.()
    wake = undefined
  }
  const nextCredit = async (): Promise<void> => {
    while (credits === 0) {
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
    credits -= 1
  }
  const slowFetch: typeof fetch = async (input, init) => {
    const signal = input instanceof Request ? input.signal : (init?.signal ?? undefined)
    const whole = await wire.fetch(input, init)
    if (!(whole.headers.get('content-type') ?? '').includes('text/event-stream')) return whole
    const frames = (await whole.text()).split(/(?<=\n\n)/).filter((frame) => frame.length > 0)
    let ended = false
    const end = (): void => {
      if (ended) return
      ended = true
      open -= 1
    }
    open += 1
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // As a fetch body ends on abort, so the capture's own read of the reply settles too.
        const abort = (): void => {
          end()
          controller.error(new DOMException('The operation was aborted.', 'AbortError'))
        }
        if (signal?.aborted === true) abort()
        else signal?.addEventListener('abort', abort, { once: true })
      },
      async pull(controller) {
        await nextCredit()
        if (ended) return
        const frame = frames.shift()
        if (frame === undefined) {
          end()
          controller.close()
        } else {
          controller.enqueue(encoder.encode(frame))
        }
      },
      cancel() {
        end()
      },
    })
    return new Response(body, { status: whole.status, headers: whole.headers })
  }
  return { fetch: slowFetch, requests: wire.requests, release }
}

/** Wraps `inner` as a browser fetch behaves: a clone's body lands a task late, abort errors it. */
export function withLaggingCopy(inner: typeof fetch): typeof fetch {
  const encoder = new TextEncoder()
  return async (input, init) => {
    const signal = input instanceof Request ? input.signal : (init?.signal ?? undefined)
    const whole = await inner(input, init)
    const text = await whole.text()
    const head = { status: whole.status, statusText: whole.statusText, headers: whole.headers }
    const laggingCopy = (): Response => {
      let landed = false
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const timer = setTimeout(() => {
            landed = true
            controller.enqueue(encoder.encode(text))
            controller.close()
          }, 0)
          signal?.addEventListener(
            'abort',
            () => {
              if (landed) return
              clearTimeout(timer)
              controller.error(new DOMException('The user aborted a request.', 'AbortError'))
            },
            { once: true },
          )
        },
      })
      return new Response(body, head)
    }
    const response = new Response(text, head)
    Object.defineProperty(response, 'clone', { value: laggingCopy })
    return response
  }
}
