import { createHash } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import {
  completionBody,
  contentFrame,
  CORS_HEADERS,
  errorBody,
  mockUsage,
  overflowBody,
  overflowCounts,
  readBody,
  roleFrame,
  SSE_HEADERS,
  stopFrames,
  toolStepBody,
  toolStepCompletionText,
  wantsStreamUsage,
  type FinishReason,
  type MockToolStep,
  type MockUsage,
  type OverflowShape,
} from '../../scripts/mock-llm/respond/wire'
import {
  matchShape,
  promptText,
  toolLaneKey,
  toolLaneOf,
  toolPromptText,
  toolTaskOf,
} from '../../scripts/mock-llm/routing'

/** The counter behind every usage the harness reports, for specs that assert a count. */
export { mockUsage }
/** A tool lane's key from its tool names: `requests[].agent` and `holdNextStructured` take it. */
export { toolLaneKey }

// A local OpenAI-compatible endpoint. The whole pipeline talks to one URL
// (POST …/chat/completions) but a turn fans out into calls with different
// shapes. The mock routes on the request:
//   - stream: true          → an SSE prose stream (the narrative call).
//   - carrying tools         → a tool step (MockToolStep) from the queue set for its
//     tool list and close task, else from the list's own (setToolSteps), since a
//     shared list serves several tasks; an empty `stop` step when none is queued.
//   - otherwise (structured) → a JSON chat completion, whose body is chosen by
//     matching the exact TypeScript block the app injects into the prompt
//     (schemaToTypeScriptBlock over the agent's zod schema). Each CALL SITE is
//     one STRUCTURED_SHAPES entry — an agent with more than one possible schema
//     (e.g. the classifier with/without suggestions) gets one entry per shape,
//     and call sites that share a schema (the wizard's generate/refine pairs)
//     are separated by a marker sliced out of their own template. Adding one is
//     mechanical and the match can't drift because both halves are derived from
//     the app's own renderer and its own prompt pack.
// Exercises the real transport (lib/ai/transport), unlike the __DEV__-gated
// stub provider. See docs/testing.md → Mock LLM.
//
// The shape registry is shared with the dev mock server (scripts/mock-llm).
// The default replies below are NOT: these are deliberately inert so a spec
// that never calls setStructured writes nothing, whereas the dev tool's
// defaults are chosen to make a hand-driven turn visibly do something.

export type MockRequest = {
  body: Record<string, unknown>
  streamed: boolean
  /** A structured call's matched shape, a tool call's lane key (`tools:a+b`), else null. */
  agent: string | null
  /** A tool call's close task, as its latest user message names it; else null. */
  task: string | null
}

/** A function step reads the call it answers, so it can name placeholders that prompt holds. */
export type MockToolStepReply = MockToolStep | ((request: MockRequest) => MockToolStep)

/** One row of an opt-in model list, in OpenRouter's `/models` shape; OpenAI-compatible reads it. */
export type MockCatalogModel = {
  id: string
  context_length?: number
  supported_parameters?: readonly string[]
}

// Exported so scripts/mock-llm/shapes.test.ts can assert every registered shape
// still has one and that each is schema-valid — a shape added to the shared
// registry without an entry here would otherwise serve `undefined` mid-suite.
export const EXAMPLES: Record<string, unknown> = {
  // No-op: empty scene, no time change — parses and applies cleanly.
  'per-turn-classifier': { sceneEntities: [], worldTimeDelta: 0 },
  // Silence is valid: the default reply must not write anything, so specs opt
  // in to graph writes via setStructured.
  'periodic-classifier': {
    happenings: [],
    relationships: [],
    statusFlips: [],
    newCharacters: [],
    newFactions: [],
    memberships: [],
    renames: [],
    placements: [],
    standings: [],
    newThreads: [],
    threadStatuses: [],
    knownAwareness: [],
  },
  // The same agent with the story's classifierMentionedPlaces on: the schema grows `newPlaces`,
  // so the injected TS block no longer matches the base entry. Inert for the same reason.
  'periodic-classifier-places': {
    happenings: [],
    relationships: [],
    statusFlips: [],
    newCharacters: [],
    newFactions: [],
    memberships: [],
    renames: [],
    placements: [],
    standings: [],
    newThreads: [],
    threadStatuses: [],
    knownAwareness: [],
    newPlaces: [],
  },
  // Same logical agent as per-turn-classifier, second reply shape: the
  // classifier's schema grows a `suggestions` field whenever the run asks for
  // chips (suggestionsEnabled AND at least one enabled category, and no chips
  // already in hand), which changes the injected TS block enough that it no
  // longer matches the base entry (see per-turn-piggyback.ts). Distinct name so
  // setStructured can target this shape without also overriding the base one.
  'per-turn-classifier-suggestions': { sceneEntities: [], worldTimeDelta: 0, suggestions: [] },
  // One resolvable chip, NOT zero: a refresh that resolves nothing is now a
  // run failure, so an empty default would fail any spec that reaches ⟳
  // without calling setStructured. cat1 is the first enabled category.
  'suggestion-refresh': { suggestions: [{ categoryRef: 'cat1', text: 'You press on.' }] },
  // Mock-shaped, like the wizard's below: a spec asserting on a chapter's title is visibly
  // reading a default it forgot to override with setStructured.
  'chapter-metadata': {
    title: 'Mock chapter',
    summary: 'Mock chapter summary.',
    theme: 'mock',
    keywords: ['mock'],
  },
  'chapter-metadata-part': { summary: 'Mock part summary.' },
  // Not the single call's default, so a spec can tell which call wrote the chapter row.
  'chapter-metadata-merge': {
    title: 'Mock merged chapter',
    summary: 'Mock merged chapter summary.',
    theme: 'mock',
    keywords: ['mock'],
  },
  // Names no candidate (a call's turn ids start at t1): the refined parse refuses it on every attempt
  // and the close takes its fallback end. A spec names a candidate with setStructured.
  'chapter-boundary': { end_entry_id: 't0', rationale: 'The mock names no candidate.' },

  // Wizard assist. Nothing here is written until the user imports it, so the
  // inertness rule the classifier defaults follow does not apply — and could
  // not be met anyway: the list schemas require at least one row. What these
  // are instead is minimal and unmistakably mock-shaped, so a spec asserting on
  // wizard content is obviously reading a default it forgot to override.
  // sceneEntities / currentLocationId stay empty: a fixture's placeholders are
  // allocated per call, so no shared default can name one.
  'wizard-genre': { label: 'Mock genre', promptBody: 'Mock genre body.' },
  'wizard-genre-refine': { label: 'Mock genre', promptBody: 'Mock genre body, revised.' },
  'wizard-tone': { label: 'Mock tone', promptBody: 'Mock tone body.' },
  'wizard-tone-refine': { label: 'Mock tone', promptBody: 'Mock tone body, revised.' },
  'wizard-setting': { setting: 'Mock setting.' },
  'wizard-setting-refine': { setting: 'Mock setting, revised.' },
  'wizard-lore': { lore: [{ title: 'Mock lore', body: 'Mock lore body.', category: '' }] },
  'wizard-cast': {
    entities: [
      { kind: 'character', name: 'Mock Character', description: 'Mock.', status: 'active' },
    ],
  },
  'wizard-opening': {
    prose: 'Mock opening.',
    sceneEntities: [],
    currentLocationId: null,
    worldTime: 0,
  },
  'wizard-opening-refine': {
    prose: 'Mock opening, revised.',
    sceneEntities: [],
    currentLocationId: null,
    worldTime: 0,
  },
  'wizard-title-chips': { titles: ['Mock Title'] },
  'wizard-description': { description: 'Mock description.' },
  'wizard-description-refine': { description: 'Mock description, revised.' },
}

export type MockLlm = {
  /** baseURL to seed as the provider endpoint (already includes /v1). */
  url: string
  /** Set the prose the next streaming (narrative) call returns. */
  setNarrative: (content: string) => void
  /**
   * Override a structured agent's reply (defaults to its schema-valid example). A value JSON can't
   * hold fails its call with a 400; the error rethrows from the release, or from close() unheld.
   */
  setStructured: (agentName: string, value: unknown) => void
  /** One-shot: the next narrative (streaming) call fails with HTTP 500. */
  failNextNarrative: () => void
  /**
   * One-shot: the next narrative call opens its SSE stream but holds it open (no
   * finish) until releaseNarrative() or a client abort — the deterministic
   * in-flight window the cancel test needs.
   */
  holdNextNarrative: () => void
  /** Finish any held narrative streams with the current narrative; a pending cut applies. */
  releaseNarrative: () => void
  /**
   * One-shot: the next call matching the `agentName` shape or tool lane key is recorded, then held
   * unanswered until releaseStructured() or a client abort.
   */
  holdNextStructured: (agentName: string) => void
  /** Answer every held call with its reply as set now; a held tool call takes its step here. */
  releaseStructured: () => void
  /** One-shot: the next stream to finish (held: at release) sends the narrative, then 'length'. */
  cutNextNarrative: () => void
  /**
   * One-shot: the next `agentName` call answered (held: at release) sends `raw`, then 'length'.
   * On a tool lane key it takes no queued step, so the retry gets it.
   */
  cutNextStructured: (agentName: string, raw: string) => void
  /** One-shot: the next narrative stream to report usage claims a tenth of its prompt tokens. */
  underReportNextUsage: () => void
  /** One-shot: the next narrative stream to report usage claims `tokens` prompt tokens. */
  reportNextPromptTokens: (tokens: number) => void
  /** One-shot: the next narrative call is rejected with an overflow 400 in `shape`. */
  overflowNextNarrative: (shape?: OverflowShape) => void
  /**
   * One-shot: the next call matching the `agentName` shape, or on that tool lane key, gets an
   * overflow 400 in `shape`; a tool lane's queued step stays for the next call.
   */
  overflowNextStructured: (agentName: string, shape?: OverflowShape) => void
  /**
   * Replace the tool lane's queue, or with `task` that close task's own on the lane; each answered
   * call takes the next step, none left: `stop`. A call whose task has a queue of its own never
   * takes from the lane's, even once its own is spent.
   * A step that throws or can't be serialized fails its call with a 400; the error rethrows from
   * the release, or from close() for an unheld call. close() also rejects while the queue holds
   * steps, unless this call passed `mayEndEarly` for a task that may stop before taking them. A
   * held call the app drops (cancel, interrupt, teardown) takes no step, so a spec that cancels or
   * leaves a scripted call held sets it.
   */
  setToolSteps: (
    tools: readonly string[],
    steps: readonly MockToolStepReply[],
    opts?: { mayEndEarly?: boolean; task?: string },
  ) => void
  /**
   * From now on `GET …/models` answers `{ data: models }` and `GET …/key` answers 200, until a
   * `serveModelCatalog` call. `/models` 404s until either catalog opt-in and `/key` until this one,
   * so a launch refresh stores nothing. Neither is recorded in `requests`. NanoGPT's key check,
   * `GET /personalized/v1/models`, stays 404 after either opt-in, so its Test fails.
   */
  serveOpenRouterCatalog: (models: readonly MockCatalogModel[]) => void
  /**
   * From now on `GET …/models` answers `{ data: models }`, which the OpenRouter and the
   * OpenAI-compatible parsers both read; 404 until either catalog opt-in. `GET …/key` answers 404
   * after it, and NanoGPT's key check as well. Not recorded in `requests`.
   */
  serveModelCatalog: (models: readonly MockCatalogModel[]) => void
  /**
   * From now on `POST …/embeddings` answers OpenAI's embeddings shape: one `dim`-length vector per
   * input, in input order, the same text always the same vector. 404 before it.
   */
  serveEmbeddings: (opts: { dim: number }) => void
  /**
   * One-shot: the next served embeddings request is recorded, then answered with `status` (500 by
   * default). The AI SDK retries a 5xx on its own unless the call sets `maxRetries: 0`.
   */
  failNextEmbeddings: (status?: number) => void
  /** Every served embeddings request, in order; chat calls stay in `requests`. */
  readonly embeddingRequests: readonly { model: string; input: string[] }[]
  /** Every completion request received, in order. */
  readonly requests: readonly MockRequest[]
  /**
   * Answers every held call, then stops. Rejects with a scripted reply's throw, else with every
   * tool queue still holding steps that wasn't set `mayEndEarly`; either is reported once.
   */
  close: () => Promise<void>
}

// A tool queue's key, and the name close() reports it by.
const queueKey = (lane: string, task: string | null): string =>
  task === null ? lane : `${lane} for ${task}`

// No thrown message: the app's classifier reads overflow and capability keywords anywhere in a body.
const SCRIPT_THREW = 'mock harness: a scripted reply threw'

const DEFAULT_NARRATIVE =
  'The blade rasps free of its sheath. Somewhere in the drowned city, a bell answers, and the rain leans closer to listen.'

// Split so a held stream can send the role frame alone, then the tail at release.
function narrativeTail(content: string, finishReason: FinishReason, usage?: MockUsage): string {
  return contentFrame(content) + stopFrames(finishReason, usage)
}

function narrativeSse(content: string, finishReason: FinishReason, usage?: MockUsage): string {
  return roleFrame() + narrativeTail(content, finishReason, usage)
}

// Seeded from the text's hash, so one text always gets one vector. No component is 0, so no vector
// is all zeros, which the app's L2 normalization can't scale.
function mockEmbedding(text: string, dim: number): number[] {
  let state = createHash('sha256').update(text).digest().readUInt32LE(0)
  return Array.from({ length: dim }, () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 0x8000_0000 - 1 || 0.5
  })
}

/** A recorded request's prompt as the mock matched it: every message's text, in order. */
export function promptOf(request: MockRequest): string {
  return promptText(request.body)
}

export async function startMockLlm(): Promise<MockLlm> {
  let narrative = DEFAULT_NARRATIVE
  const overrides = new Map<string, unknown>()
  const requests: MockRequest[] = []
  let failNarrativeNext = false
  let holdNarrativeNext = false
  // Streams held open (hold mode), each with the request it answers: tracked so release/close can
  // finish them and a client abort can drop them — an unfinished socket would hang server.close().
  const heldResponses = new Map<ServerResponse, Record<string, unknown>>()
  let holdStructuredNext: string | null = null
  // res → its answer, run at release so it reads the replies set by then; a client abort drops it.
  const heldStructured = new Map<ServerResponse, () => void>()
  let cutNarrativeNext = false
  // Shape name → the raw reply its next answered call sends.
  const cutStructured = new Map<string, string>()
  let underReportNext = false
  let reportPromptNext: number | null = null
  let overflowNarrativeNext: OverflowShape | null = null
  // Shape name → the overflow shape its next call is rejected with.
  const overflowStructured = new Map<string, OverflowShape>()
  // queueKey → the steps its next answered calls take, in order.
  const toolSteps = new Map<string, MockToolStepReply[]>()
  // Queues whose task may stop before its last step: close() leaves their steps unreported.
  const mayEndEarly = new Set<string>()
  // An unheld call's throw has no caller to reach, so close() rethrows the first one.
  let unheldThrow: { error: unknown } | undefined
  // Null until a spec opts in: /models and /key stay 404, as every non-chat path is.
  let servedCatalog: readonly MockCatalogModel[] | null = null
  // Only `serveOpenRouterCatalog` turns this on: an OpenAI-compatible server has no /key route.
  let serveKeyCheck = false
  let embeddingDim: number | null = null
  let failEmbeddingsNext: number | null = null
  const embeddingRequests: { model: string; input: string[] }[] = []

  // Spent by the next stream to finish, so a held stream released later takes it.
  const narrativeFinish = (): FinishReason => {
    if (!cutNarrativeNext) return 'stop'
    cutNarrativeNext = false
    return 'length'
  }

  // Spent by the next stream that reports usage, so a held one released later takes it.
  const narrativeUsage = (body: Record<string, unknown>): MockUsage | undefined => {
    if (!wantsStreamUsage(body)) return undefined
    const usage = mockUsage(promptText(body), narrative)
    let prompt: number
    if (reportPromptNext !== null) {
      prompt = reportPromptNext
      reportPromptNext = null
    } else if (underReportNext) {
      underReportNext = false
      prompt = Math.max(1, Math.floor(usage.prompt_tokens / 10))
    } else {
      return usage
    }
    return { ...usage, prompt_tokens: prompt, total_tokens: prompt + usage.completion_tokens }
  }

  const finishHeldNarratives = (): void => {
    const held = [...heldResponses]
    heldResponses.clear()
    for (const [res, body] of held) {
      res.end(narrativeTail(narrative, narrativeFinish(), narrativeUsage(body)))
    }
  }

  // The renderer fetches cross-origin (its own origin → this server), which
  // triggers a CORS preflight; answer it and tag every response, so the call
  // isn't blocked in dev (http origin) the way it would be without headers.
  const cors = CORS_HEADERS

  const catalogBody = (url: string | undefined): string | null => {
    if (servedCatalog === null) return null
    const path = new URL(url ?? '/', 'http://mock.local').pathname
    // NanoGPT's key check: serving the list here would pass its Test with any key.
    if (path.endsWith('/personalized/v1/models')) return null
    if (path.endsWith('/models')) return JSON.stringify({ data: servedCatalog })
    if (serveKeyCheck && path.endsWith('/key')) return JSON.stringify({ data: { label: 'mock' } })
    return null
  }

  const answerEmbeddings = (
    res: ServerResponse,
    body: Record<string, unknown>,
    dim: number,
  ): void => {
    const input = Array.isArray(body.input) ? body.input.map(String) : [String(body.input)]
    const model = String(body.model)
    embeddingRequests.push({ model, input })
    if (failEmbeddingsNext !== null) {
      const status = failEmbeddingsNext
      failEmbeddingsNext = null
      res.writeHead(status, { ...cors, 'content-type': 'application/json' })
      res.end(errorBody('mock injected embeddings failure'))
      return
    }
    const promptTokens = mockUsage(input.join('\n'), '').prompt_tokens
    res.writeHead(200, { ...cors, 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        object: 'list',
        model,
        data: input.map((text, index) => ({
          object: 'embedding',
          index,
          embedding: mockEmbedding(text, dim),
        })),
        usage: { prompt_tokens: promptTokens, total_tokens: promptTokens },
      }),
    )
  }

  // A server refuses an overlong prompt before generating, so nothing streams.
  const rejectOverflow = (res: ServerResponse, shape: OverflowShape, prompt: string): void => {
    res.writeHead(400, { ...cors, 'content-type': 'application/json' })
    res.end(overflowBody(shape, overflowCounts(prompt)))
  }

  const structuredBody = (agentName: string | null, prompt: string): string => {
    if (agentName === null) return completionBody('{}', 'stop', mockUsage(prompt, '{}'))
    const cut = cutStructured.get(agentName)
    cutStructured.delete(agentName)
    const content = cut ?? JSON.stringify(overrides.get(agentName) ?? EXAMPLES[agentName])
    return completionBody(
      content,
      cut !== undefined ? 'length' : 'stop',
      mockUsage(prompt, content),
    )
  }

  // A cut takes no queued step, so the retry after it gets that step.
  const nextToolStep = (lane: string, request: MockRequest): MockToolStep => {
    const cut = cutStructured.get(lane)
    if (cut !== undefined) {
      cutStructured.delete(lane)
      return { text: cut, finishReason: 'length' }
    }
    // `??`, so a task's spent queue still answers for it: a task that runs on must not take a
    // step the list holds for another.
    const queue = toolSteps.get(queueKey(lane, request.task)) ?? toolSteps.get(lane)
    const reply = queue?.shift()
    if (reply === undefined) return {}
    return typeof reply === 'function' ? reply(request) : reply
  }

  const toolBody = (lane: string, request: MockRequest, prompt: string): string => {
    const step = nextToolStep(lane, request)
    return toolStepBody(step, mockUsage(prompt, toolStepCompletionText(step)))
  }

  // Built before any header goes out, so a throw (a value JSON can't hold) still ends the response.
  const respond = (res: ServerResponse, build: () => string): void => {
    let replyBody: string
    try {
      replyBody = build()
    } catch (error) {
      // Answered first so the client fails at once instead of waiting out its bound.
      res.writeHead(400, { ...cors, 'content-type': 'application/json' })
      res.end(errorBody(SCRIPT_THREW, 'mock_harness_error'))
      throw error
    }
    res.writeHead(200, { ...cors, 'content-type': 'application/json' })
    res.end(replyBody)
  }

  const respondUnheld = (res: ServerResponse, build: () => string): void => {
    try {
      respond(res, build)
    } catch (error) {
      unheldThrow ??= { error }
    }
  }

  // `key` is the call's shape or tool lane; null for a structured call no shape matched.
  const answerCall = (
    res: ServerResponse,
    key: string | null,
    prompt: string,
    build: () => string,
  ): void => {
    if (key === null) {
      respondUnheld(res, build)
      return
    }
    const overflow = overflowStructured.get(key)
    if (overflow !== undefined) {
      overflowStructured.delete(key)
      rejectOverflow(res, overflow, prompt)
      return
    }
    if (key === holdStructuredNext) {
      holdStructuredNext = null
      heldStructured.set(res, () => respond(res, build))
      res.on('close', () => heldStructured.delete(res))
      return
    }
    respondUnheld(res, build)
  }

  // Every held call is answered even if one throws; the first throw surfaces after.
  const releaseHeldStructured = (): void => {
    const held = [...heldStructured.values()]
    heldStructured.clear()
    let thrown: { error: unknown } | undefined
    for (const answer of held) {
      try {
        answer()
      } catch (error) {
        thrown ??= { error }
      }
    }
    if (thrown !== undefined) throw thrown.error
  }

  // Cleared as it reports, so a second close() reports nothing twice.
  const unspentSteps = (): Error | undefined => {
    const left = [...toolSteps]
      .filter(([queue, steps]) => steps.length > 0 && !mayEndEarly.has(queue))
      .map(([queue, steps]) => `${queue} (${steps.length} left)`)
    toolSteps.clear()
    return left.length === 0
      ? undefined
      : new Error(`mock harness: scripted tool steps left unspent: ${left.join(', ')}`)
  }

  const server = createServer((req, res) => {
    void (async () => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors).end()
        return
      }
      const catalog = req.method === 'GET' ? catalogBody(req.url) : null
      if (catalog !== null) {
        res.writeHead(200, { ...cors, 'content-type': 'application/json' })
        res.end(catalog)
        return
      }
      const post = req.method === 'POST'
      // Null off the embeddings route, or until a spec serves it: /embeddings answers 404.
      const servedDim = post && req.url?.endsWith('/embeddings') === true ? embeddingDim : null
      if (servedDim === null && !(post && req.url?.endsWith('/chat/completions') === true)) {
        res.writeHead(404, cors).end()
        return
      }
      const raw = await readBody(req)
      let body: Record<string, unknown>
      try {
        body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>
      } catch {
        // Unanswered, the client hangs on a rejection no spec would see.
        res.writeHead(400, { ...cors, 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'mock got an unreadable body' } }))
        return
      }
      if (servedDim !== null) {
        answerEmbeddings(res, body, servedDim)
        return
      }
      const streamed = body.stream === true

      if (streamed) {
        requests.push({ body, streamed, agent: null, task: null })
        if (overflowNarrativeNext !== null) {
          const shape = overflowNarrativeNext
          overflowNarrativeNext = null
          rejectOverflow(res, shape, promptText(body))
          return
        }
        if (failNarrativeNext) {
          failNarrativeNext = false
          res.writeHead(500, { ...cors, 'content-type': 'application/json' })
          res.end(
            JSON.stringify({ error: { message: 'mock injected failure', type: 'server_error' } }),
          )
          return
        }
        res.writeHead(200, SSE_HEADERS)
        if (holdNarrativeNext) {
          holdNarrativeNext = false
          // Open the stream but don't finish it: the run stays in-flight
          // (isGenerating) until release or the client aborts on cancel.
          res.write(roleFrame())
          heldResponses.set(res, body)
          res.on('close', () => heldResponses.delete(res))
          return
        }
        res.end(narrativeSse(narrative, narrativeFinish(), narrativeUsage(body)))
        return
      }

      const lane = toolLaneOf(body)
      if (lane !== null) {
        const request: MockRequest = { body, streamed, agent: lane, task: toolTaskOf(body) }
        requests.push(request)
        const prompt = toolPromptText(body)
        answerCall(res, lane, prompt, () => toolBody(lane, request, prompt))
        return
      }

      const text = promptText(body)
      const agent = matchShape(null, text)?.name ?? null
      requests.push({ body, streamed, agent, task: null })
      answerCall(res, agent, text, () => structuredBody(agent, text))
    })()
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${port}/v1`,
    setNarrative: (content) => {
      narrative = content
    },
    setStructured: (agentName, value) => {
      overrides.set(agentName, value)
    },
    failNextNarrative: () => {
      failNarrativeNext = true
    },
    holdNextNarrative: () => {
      holdNarrativeNext = true
    },
    releaseNarrative: finishHeldNarratives,
    holdNextStructured: (agentName) => {
      holdStructuredNext = agentName
    },
    releaseStructured: releaseHeldStructured,
    cutNextNarrative: () => {
      cutNarrativeNext = true
    },
    cutNextStructured: (agentName, raw) => {
      cutStructured.set(agentName, raw)
    },
    underReportNextUsage: () => {
      underReportNext = true
    },
    reportNextPromptTokens: (tokens) => {
      reportPromptNext = tokens
    },
    overflowNextNarrative: (shape = 'llamacpp') => {
      overflowNarrativeNext = shape
    },
    overflowNextStructured: (agentName, shape = 'llamacpp') => {
      overflowStructured.set(agentName, shape)
    },
    setToolSteps: (tools, steps, opts) => {
      const key = queueKey(toolLaneKey(tools), opts?.task ?? null)
      toolSteps.set(key, [...steps])
      if (opts?.mayEndEarly === true) mayEndEarly.add(key)
      else mayEndEarly.delete(key)
    },
    serveOpenRouterCatalog: (models) => {
      servedCatalog = [...models]
      serveKeyCheck = true
    },
    serveModelCatalog: (models) => {
      servedCatalog = [...models]
      serveKeyCheck = false
    },
    serveEmbeddings: ({ dim }) => {
      // A dimension the app can't store would fail far from this call.
      if (!Number.isInteger(dim) || dim < 1) {
        throw new Error(`mock harness: bad embedding dim ${dim}`)
      }
      embeddingDim = dim
    },
    failNextEmbeddings: (status = 500) => {
      failEmbeddingsNext = status
    },
    embeddingRequests,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        // An unheld throw kept earlier came before any held throw here; surfaced once.
        let thrown = unheldThrow
        unheldThrow = undefined
        // Finish held calls first, else an open socket hangs server.close().
        try {
          finishHeldNarratives()
          releaseHeldStructured()
        } catch (error) {
          thrown ??= { error }
        }
        // After the release, which takes a held call's step; a script's throw explains more.
        const unspent = unspentSteps()
        if (unspent !== undefined) thrown ??= { error: unspent }
        server.close(() => (thrown === undefined ? resolve() : reject(thrown.error)))
      }),
  }
}
