// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { DrizzleQueryError } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MANUAL_CLOSE_REFUSAL, type OwedCloseRun } from '@/lib/actions'
import { describeContextWindow, describeReplyCutOff, type StoryOverrideTarget } from '@/lib/ai'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import {
  APP_SETTINGS_DEFAULTS,
  entryMetadataSchema,
  type StorySettings,
  type SystemFailureMeta,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'
import {
  CHAPTER_CLOSE_KIND,
  CLASSIFIER_HELD,
  EMPTY_REPLY,
  toPipelineError,
  type PipelineError,
  type RejectedStart,
  type TxResult,
} from '@/lib/pipeline'
import {
  appSettingsStore,
  embedderSwapStore,
  generationStore,
  hydrateAppSettings,
  type RunState,
} from '@/lib/stores'
import { toast } from '@/lib/toast'

import { cutOffActionOf } from './cut-off-copy'
import type { PassRefusal } from './send-run'
import {
  closeResolvedEntry,
  type CloseResolvedArm,
  describeCloseFailure,
  describePassFailure,
  describeTurnFailure,
  dismissSystemEntry,
  isRunBlocker,
  passResolvedEntry,
  profileFixHref,
  profileFixSlot,
  retryCloseEntry,
  retryPassEntry,
  retryRefusalText,
  runFixAction,
  toCloseFailureMeta,
  toPassFailureMeta,
  toSystemFailureMeta,
  useConfigFixAction,
  useEmbedderFixAction,
  useProfileFixAction,
  useSystemEntryActions,
} from './system-entry-actions'

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }))
// Reuses a Story Settings already on the stack; use-surface-navigate.test.tsx pins how.
const surface = vi.hoisted(() => ({ navigate: vi.fn<(path: string) => void>() }))

vi.mock('expo-router', () => ({ useRouter: () => router }))
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => surface.navigate }))

beforeEach(() => {
  appSettingsStore.__reset()
  embedderSwapStore.__reset()
  generationStore.__reset()
  surface.navigate.mockReset()
  router.push.mockReset()
})

afterEach(cleanup)

// A run in flight on the story: the state in which a story-leave guard would hold a push.
function inFlightRun(storyId: string): RunState {
  return {
    runId: `run_${storyId}`,
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    actionId: 'act_1',
    storyId,
    branchId: 'br_1',
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: new Promise<void>(() => {}),
    resolveTerminal: () => {},
    interruptible: null,
    beforeTurn: false,
  }
}

// App Settings' chain as `Set window`'s fallback reads it at the press: a model per slot.
async function storeModelChain(): Promise<void> {
  const model = (modelId: string) => ({ providerId: 'prov_local', modelId })
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [
      {
        id: 'prov_local',
        type: 'openai-compatible',
        displayName: 'Local',
        apiKey: '',
        favoriteModelIds: [],
      },
    ],
    profiles: [
      {
        id: 'prof_narrative',
        kind: 'narrative',
        name: 'Narrative',
        modelRef: model('seed/narrative'),
      },
      {
        id: 'prof_classifier',
        kind: 'agent',
        name: 'Classifier',
        modelRef: model('seed/classifier'),
      },
      { id: 'prof_lore', kind: 'agent', name: 'Lore', modelRef: model('seed/lore') },
    ],
    assignments: { classifier: 'prof_classifier', 'lore-mgmt': 'prof_lore' },
  }))
  expect(result).toEqual({ status: 'ok' })
}

const EMBEDDER_INIT: PipelineError = {
  kind: 'embedder',
  reason: 'init',
  detail: 'no model',
  staleCount: 3,
}

const CUT_FIELDS = {
  cause: 'max-output',
  outputTokens: 4100,
  reasoningTokens: 3900,
  maxOutput: 4096,
  window: null,
  providerId: 'prov_local',
  modelId: 'qwen3-32b',
  fromOverride: false,
} as const

// A narrative reply cut before any prose: the turn failed, and Retry resends the held input.
const TURN_CUT = {
  kind: 'reply-cut-off',
  target: 'narrative',
  ...CUT_FIELDS,
} satisfies PipelineError

// A pass reply cut on a server whose profile sets no limit: the server's own default stopped it.
const PASS_CUT = {
  kind: 'reply-cut-off',
  target: 'classifier',
  ...CUT_FIELDS,
  cause: 'unknown',
  reasoningTokens: null,
  maxOutput: null,
} satisfies PipelineError

const EMPTY_REPLY_FILTERED = {
  kind: 'phase-logic',
  subsystem: EMPTY_REPLY,
  detail: 'the model returned no text (finish reason: content-filter)',
} satisfies PipelineError

// A close's metadata call cut at the lore management profile's max output.
const CLOSE_CUT = {
  kind: 'reply-cut-off',
  target: 'lore-mgmt',
  ...CUT_FIELDS,
} satisfies PipelineError

const CLOSE_UNASSIGNED = {
  kind: 'config-resolver',
  failure: 'no-profile-assigned',
  target: 'lore-mgmt',
  phaseName: 'metadata',
} satisfies PipelineError

// A close's pre-flight found lore-mgmt's model flagged off for tool calling.
const CLOSE_TOOLS_OFF = {
  kind: 'config-resolver',
  failure: 'tool-calling-off',
  target: 'lore-mgmt',
  phaseName: 'agent',
  modelId: 'gemma-4-26b',
} satisfies PipelineError

const CLOSE_HINTED = {
  kind: 'provider',
  reason: 'unknown',
  detail: "400: 'tool_choice' is not supported",
  possibleCapabilityMismatch: { capability: 'toolCalling', matched: 'tool_choice' },
  fromOverride: false,
} satisfies PipelineError

const OVERFLOW_MESSAGE =
  'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it'

const CLOSE_OVERFLOW = {
  kind: 'context-window',
  target: 'lore-mgmt',
  detectedBy: 'provider',
  estimate: 71_234,
  window: null,
  windowSource: 'unknown',
  providerId: 'prov_local',
  modelId: 'llama3.1:70b',
  detail: OVERFLOW_MESSAGE,
} satisfies PipelineError

const CLOSE_GENERIC = "Chapter close failed, so your turn didn't start. Retry it, or send again."

describe('describeTurnFailure', () => {
  it('renders embedder-specific copy with the stale row count', () => {
    const out = describeTurnFailure(EMBEDDER_INIT)
    expect(out.content).toBe(t('reader:systemEntry.failure.embed'))
    expect(out.detail).toBe('init: no model (3 rows)')
  })

  // Only a sync-stage failure past the dirty-set load carries a count; config
  // unresolved, dim unknown, a failed load and both query-embed branches all
  // report null. Rendering that absence as a number is the "(null rows)" bug.
  it('drops the magnitude when staleCount is null', () => {
    const out = describeTurnFailure({
      kind: 'embedder',
      reason: 'call',
      detail: 'provider 503',
      staleCount: null,
    })
    expect(out.content).toBe(t('reader:systemEntry.failure.embed'))
    expect(out.detail).toBe('call: provider 503')
  })

  // No path emits zero today (sync.ts short-circuits an empty dirty set to ok),
  // but the field is declared `number | null` — this pins the guard to that
  // contract, so a `staleCount &&` regression can't slip through reading 0 as absent.
  it('renders a zero count rather than treating it as absent', () => {
    const out = describeTurnFailure({
      kind: 'embedder',
      reason: 'call',
      detail: 'drained',
      staleCount: 0,
    })
    expect(out.detail).toBe('call: drained (0 rows)')
  })

  it('still renders provider copy for a provider failure', () => {
    const out = describeTurnFailure({ kind: 'provider', reason: 'auth', detail: '401' })
    expect(out.content).toBe(t('reader:systemEntry.failure.llmCall'))
    expect(out.detail).toBe('auth: 401')
  })

  it('still renders config-resolver copy for a resolver failure', () => {
    const out = describeTurnFailure({
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'narrative',
      phaseName: 'narrative',
    })
    expect(out.content).toBe(t('reader:systemEntry.failure.noProfileAssigned'))
  })

  it('falls back to the generic message for an unrecognised kind', () => {
    const out = describeTurnFailure({ kind: 'orchestrator', detail: 'blocked by per-turn' })
    expect(out.content).toBe(t('reader:systemEntry.failureMessage'))
  })

  // The app-default chain is healthy in this state; copy naming it sends the user
  // to App Settings to look for a fault that is on the story.
  it('names the story override, not the app default, when the override provider is gone', () => {
    const out = describeTurnFailure({
      kind: 'config-resolver',
      failure: 'override-provider-missing',
      target: 'narrative',
      phaseName: 'narrative',
    })
    const key = 'reader:systemEntry.failure.overrideProviderMissing'
    expect(out.content).toBe(t(key))
    // `t` echoes a missing key, which would make the line above pass vacuously.
    expect(hasCopy(key)).toBe(true)
    expect(out.content).not.toBe(t('reader:systemEntry.failure.providerMissing'))
  })

  it('names the limit a reply was cut off at before any story text', () => {
    const out = describeTurnFailure(TURN_CUT)
    expect(out.content).toBe(
      "The reply was cut off at the narrative profile's 4,096-token max output before any story text; reasoning used 3,900 of them. Raise the max output, then Retry.",
    )
    expect(out.detail).toBe(describeReplyCutOff(TURN_CUT))
    expect(out.detail).toContain('max-output')
  })

  // A moderation stop likely repeats on Retry, so the finish reason must reach the entry.
  it('says the model returned no text for an empty reply, keeping the finish reason', () => {
    expect(describeTurnFailure(EMPTY_REPLY_FILTERED)).toEqual({
      content: 'The model returned no text. Nothing was committed; Retry resends your turn.',
      detail: 'the model returned no text (finish reason: content-filter)',
    })
  })

  it('keeps the generic copy for any other phase-logic failure', () => {
    expect(
      describeTurnFailure({
        kind: 'phase-logic',
        subsystem: 'suggestions-unusable',
        detail: 'bad block',
      }),
    ).toEqual({ content: t('reader:systemEntry.failureMessage'), detail: 'bad block' })
  })
})

describe('toSystemFailureMeta', () => {
  it("persists the embedder kind and the branch's detail line", () => {
    const meta = toSystemFailureMeta(EMBEDDER_INIT, undefined)
    expect(meta).toEqual({ kind: 'embedder', detail: 'init: no model (3 rows)' })
  })

  // SystemFailureMeta.kind is an open z.string(); the round trip is what proves
  // 'embedder' survives a restart without narrowing the schema.
  it('round-trips through the persisted metadata schema', () => {
    const meta = toSystemFailureMeta(EMBEDDER_INIT, {
      content: 'I open the door',
      composerMode: 'do',
    })
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })
    expect(parsed.systemFailure).toEqual(meta)
  })

  it("persists a cut-off's cause and its diagnostic line", () => {
    const submission = { content: 'I open the door', composerMode: 'do' }
    const meta = toSystemFailureMeta(TURN_CUT, submission)
    expect(meta).toEqual({
      kind: 'reply-cut-off',
      failure: 'max-output',
      detail: describeReplyCutOff(TURN_CUT),
      target: 'narrative',
      modelRef: { providerId: 'prov_local', modelId: 'qwen3-32b' },
      submission,
    })
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })
    expect(parsed.systemFailure).toEqual(meta)
  })

  // data-model.md → Prompt sections: a turn refused over its window keeps the refused prompt by
  // section, for its Details.
  it("keeps a refused turn's prompt by section, through the persisted schema", () => {
    const promptSections = { instructions: 1800, history: 38_000, other: 30 }
    const meta = toSystemFailureMeta(
      {
        kind: 'context-window',
        target: 'narrative',
        detectedBy: 'check',
        estimate: 41_000,
        window: 32_768,
        windowSource: 'configured',
        providerId: 'prov_local',
        modelId: 'llama3.1:70b',
        promptSections,
      },
      { content: 'I open the door', composerMode: 'do' },
    )
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })

    expect(meta.promptSections).toEqual(promptSections)
    expect(parsed.systemFailure?.promptSections).toEqual(promptSections)
  })

  it('writes no sections for a window refusal that carries none', () => {
    expect(toSystemFailureMeta(CLOSE_OVERFLOW, undefined)).not.toHaveProperty('promptSections')
  })

  it("persists an empty reply's finish reason as its detail", () => {
    const submission = { content: 'I open the door', composerMode: 'do' }
    expect(toSystemFailureMeta(EMPTY_REPLY_FILTERED, submission)).toEqual({
      kind: 'phase-logic',
      detail: 'the model returned no text (finish reason: content-filter)',
      submission,
    })
  })
})

describe('describePassFailure', () => {
  // The quote shows whether text is kept, so the held copy never mentions it.
  it('names the hold, with no detail line', () => {
    const key = 'reader:systemEntry.failure.memoryHeld'
    expect(hasCopy(key)).toBe(true)
    expect(describePassFailure({ held: true })).toEqual({ content: t(key) })
  })

  it.each([
    ['no-profile-assigned', 'reader:systemEntry.failure.memoryNoProfileAssigned'],
    ['profile-missing', 'reader:systemEntry.failure.memoryProfileMissing'],
    ['provider-missing', 'reader:systemEntry.failure.memoryProviderMissing'],
    ['override-provider-missing', 'reader:systemEntry.failure.memoryOverrideProviderMissing'],
  ] as const)('names the classifier for a %s resolver failure', (failure, key) => {
    const out = describePassFailure({
      held: false,
      error: {
        kind: 'config-resolver',
        failure,
        target: 'classifier',
        phaseName: 'classify',
      },
    })
    expect(hasCopy(key)).toBe(true)
    expect(out).toEqual({ content: t(key) })
  })

  it('gives a provider failure the pass copy with its reason and detail', () => {
    expect(hasCopy('reader:systemEntry.failure.memory')).toBe(true)
    expect(
      describePassFailure({
        held: false,
        error: {
          kind: 'provider',
          reason: 'timeout',
          detail: 'classifier: timeout after 600000ms',
        },
      }),
    ).toEqual({
      content: t('reader:systemEntry.failure.memory'),
      detail: 'timeout: classifier: timeout after 600000ms',
    })
  })

  it('carries any other cause in the detail line', () => {
    expect(
      describePassFailure({ held: false, error: { kind: 'phase-logic', detail: 'window read' } }),
    ).toEqual({ content: t('reader:systemEntry.failure.memory'), detail: 'window read' })
  })

  it('takes a failed pass only with its error (checked by tsc)', () => {
    // @ts-expect-error a failed run always carries its PipelineError
    const loose: PassRefusal = { held: false, error: undefined }
    expect(loose.held).toBe(false)
  })

  // The turn copy names the narrative agent; a pass's failure must not send the user there.
  it('never borrows the turn failure copy', () => {
    const config = {
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'classifier',
      phaseName: 'classify',
    } as const
    expect(describePassFailure({ held: false, error: config }).content).not.toBe(
      describeTurnFailure(config).content,
    )
    expect(
      describePassFailure({
        held: false,
        error: { kind: 'provider', reason: 'auth', detail: 'Unauthorized' },
      }).content,
    ).not.toBe(t('reader:systemEntry.failure.llmCall'))
  })

  it("names the limit a cut pass reply hit, in the pass's own words", () => {
    expect(describePassFailure({ held: false, error: PASS_CUT })).toEqual({
      content:
        "Memory update failed, so your turn didn't start. The server stopped the update's reply at its own limit. Setting a max output on the classifier profile overrides it.",
      detail: describeReplyCutOff(PASS_CUT),
    })
  })
})

describe('toPassFailureMeta', () => {
  const SUBMISSION = { content: 'I wait.', composerMode: 'free' }

  it('marks a held refusal and keeps a carried submission', () => {
    expect(toPassFailureMeta({ held: true }, SUBMISSION)).toEqual({
      kind: 'orchestrator',
      submission: SUBMISSION,
      pass: 'held',
    })
  })

  it("keeps a resolver failure's kind and failure, which pick its fix row", () => {
    expect(
      toPassFailureMeta(
        {
          held: false,
          error: {
            kind: 'config-resolver',
            failure: 'no-profile-assigned',
            target: 'classifier',
            phaseName: 'classify',
          },
        },
        undefined,
      ),
    ).toEqual({
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'classifier',
      pass: 'failed',
    })
  })

  it('persists a provider failure with its detail line, and no submission the composer took', () => {
    expect(
      toPassFailureMeta(
        {
          held: false,
          error: {
            kind: 'provider',
            reason: 'timeout',
            detail: 'classifier: timeout after 600000ms',
          },
        },
        undefined,
      ),
    ).toEqual({
      kind: 'provider',
      detail: 'timeout: classifier: timeout after 600000ms',
      pass: 'failed',
    })
  })

  it('round-trips through the persisted metadata schema, marker included', () => {
    const meta = toPassFailureMeta(
      {
        held: false,
        error: {
          kind: 'config-resolver',
          failure: 'profile-missing',
          target: 'classifier',
          phaseName: 'classify',
        },
      },
      SUBMISSION,
    )
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })
    expect(parsed.systemFailure).toEqual(meta)
    expect(parsed.systemFailure?.pass).toBe('failed')
  })

  it("persists a cut pass's cause beside the failed marker", () => {
    expect(toPassFailureMeta({ held: false, error: PASS_CUT }, undefined)).toEqual({
      kind: 'reply-cut-off',
      failure: 'unknown',
      detail: describeReplyCutOff(PASS_CUT),
      target: 'classifier',
      modelRef: { providerId: 'prov_local', modelId: 'qwen3-32b' },
      pass: 'failed',
    })
  })
})

describe('passResolvedEntry', () => {
  const SUBMISSION = { content: 'I wait.', composerMode: 'free' }

  it('keeps the text under the resolved marker, through the persisted schema', () => {
    const { failure } = passResolvedEntry(SUBMISSION)
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: failure,
    })
    expect(parsed.systemFailure).toEqual({
      kind: 'orchestrator',
      submission: SUBMISSION,
      pass: 'resolved',
    })
  })

  it('says why the text is kept here', () => {
    const key = 'reader:systemEntry.passResolvedTextKept'
    expect(hasCopy(key)).toBe(true)
    expect(passResolvedEntry(SUBMISSION).content).toBe(t(key))
  })
})

// reader-composer.md → Transient pipeline failures: the **Chapter close failed** row.
describe('describeCloseFailure', () => {
  it('gives a provider failure the close copy with its reason and detail', () => {
    expect(hasCopy('reader:systemEntry.failure.close')).toBe(true)
    expect(
      describeCloseFailure({
        kind: 'provider',
        reason: 'network',
        detail: 'lore-mgmt: connect ECONNREFUSED',
      }),
    ).toEqual({ content: CLOSE_GENERIC, detail: 'network: lore-mgmt: connect ECONNREFUSED' })
  })

  it("gives a rejection naming tool calling the close's hedged hint", () => {
    expect(describeCloseFailure(CLOSE_HINTED)).toEqual({
      content:
        "Chapter close failed, so your turn didn't start. The provider rejected the close's request. Its message mentions `tool_choice`. That can mean this model doesn't support tool calling. The provider may also have rejected the request for another reason.",
      detail: "unknown: 400: 'tool_choice' is not supported",
    })
  })

  it('names the lore management agent for a resolver failure', () => {
    expect(describeCloseFailure(CLOSE_UNASSIGNED)).toEqual({
      content: 'Chapter close failed: the lore management agent has no profile assigned.',
    })
  })

  it("names the model a close's pre-flight found flagged off for tool calling", () => {
    expect(describeCloseFailure(CLOSE_TOOLS_OFF)).toEqual({
      content:
        "Chapter close can't run: its model, gemma-4-26b, is marked as unable to call tools, which the close needs. Pick another model for chapter close, or set this story's own on its Models tab.",
      detail: undefined,
    })
  })

  it("names the limit a cut close reply hit, in the close's own words", () => {
    expect(describeCloseFailure(CLOSE_CUT)).toEqual({
      content:
        "Chapter close failed, so your turn didn't start. The close's reply was cut off at the lore management profile's 4,096-token max output. Raise it, then Retry.",
      detail: describeReplyCutOff(CLOSE_CUT),
    })
  })

  it("gives a close prompt the provider rejected the close's window copy", () => {
    expect(describeCloseFailure(CLOSE_OVERFLOW)).toEqual({
      content: `Chapter close failed, so your turn didn't start. The provider rejected the close's prompt; its message suggests it exceeded the model's context window: “${OVERFLOW_MESSAGE}”. Our estimate: about 71,300 tokens. Raise the window if the model allows more, or switch the lore management agent to a model with a larger one.`,
      detail: describeContextWindow(CLOSE_OVERFLOW),
    })
  })

  it('carries any other cause in the detail line', () => {
    expect(
      describeCloseFailure({ kind: 'phase-logic', detail: 'chapter-close: no close range' }),
    ).toEqual({ content: CLOSE_GENERIC, detail: 'chapter-close: no close range' })
  })

  // The pass's copy names the classifier; a close's failure must not send the user there.
  it('never borrows the pass copy', () => {
    expect(describeCloseFailure(CLOSE_UNASSIGNED).content).not.toBe(
      describePassFailure({ held: false, error: CLOSE_UNASSIGNED }).content,
    )
    expect(
      describeCloseFailure({ kind: 'provider', reason: 'auth', detail: 'Unauthorized' }).content,
    ).not.toBe(t('reader:systemEntry.failure.memory'))
  })
})

describe('toCloseFailureMeta', () => {
  const SUBMISSION = { content: 'I wait.', composerMode: 'free' }

  it("keeps a resolver failure's kind and failure beside the failed marker", () => {
    expect(toCloseFailureMeta(CLOSE_UNASSIGNED, undefined)).toEqual({
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'lore-mgmt',
      close: 'failed',
    })
  })

  it("keeps the can't-call-tools failure and its slot, through the persisted schema", () => {
    const meta = toCloseFailureMeta(CLOSE_TOOLS_OFF, undefined)
    expect(meta).toEqual({
      kind: 'config-resolver',
      failure: 'tool-calling-off',
      target: 'lore-mgmt',
      close: 'failed',
    })
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })
    expect(parsed.systemFailure).toEqual(meta)
  })

  it("persists a hinted provider failure's capability and its detail line", () => {
    expect(toCloseFailureMeta(CLOSE_HINTED, undefined)).toEqual({
      kind: 'provider',
      failure: 'toolCalling',
      detail: "unknown: 400: 'tool_choice' is not supported",
      close: 'failed',
    })
  })

  it('round-trips through the persisted metadata schema, submission and marker included', () => {
    const meta = toCloseFailureMeta(CLOSE_CUT, SUBMISSION)
    expect(meta).toEqual({
      kind: 'reply-cut-off',
      failure: 'max-output',
      detail: describeReplyCutOff(CLOSE_CUT),
      target: 'lore-mgmt',
      modelRef: { providerId: 'prov_local', modelId: 'qwen3-32b' },
      submission: SUBMISSION,
      close: 'failed',
    })
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })
    expect(parsed.systemFailure).toEqual(meta)
  })
})

// data-model.md → Entry metadata shape: a window or cut-off failure keeps the model that failed,
// so `Set window` lands on it after a restart or a reassignment (C9).
describe('the model a failure names', () => {
  const QWEN = { providerId: 'prov_local', modelId: 'qwen3-32b' }
  const LLAMA = { providerId: 'prov_local', modelId: 'llama3.1:70b' }

  // Every builder behind a failure entry: the turn's, the pass's and the close's.
  function metasOf(error: PipelineError): SystemFailureMeta[] {
    return [
      toSystemFailureMeta(error, undefined),
      toPassFailureMeta({ held: false, error }, undefined),
      toCloseFailureMeta(error, undefined),
    ]
  }

  it.each(['max-output', 'window', 'unknown', 'interrupted', 'content-filter'] as const)(
    'writes modelRef on a %s cut-off, on turn, pass and close entries',
    (cause) => {
      for (const meta of metasOf({ ...TURN_CUT, cause })) expect(meta.modelRef).toEqual(QWEN)
    },
  )

  it('writes modelRef on a context-window failure, on turn, pass and close entries', () => {
    for (const meta of metasOf(CLOSE_OVERFLOW)) expect(meta.modelRef).toEqual(LLAMA)
  })

  // A resolver failure can name a model (`tool-calling-off`), but no window routes from it.
  it.each([
    ['provider', CLOSE_HINTED],
    ['config-resolver', CLOSE_UNASSIGNED],
    ['config-resolver naming a model', CLOSE_TOOLS_OFF],
    ['embedder', EMBEDDER_INIT],
  ] as const)('writes none on a %s failure', (_kind, error) => {
    for (const meta of metasOf(error)) expect(meta).not.toHaveProperty('modelRef')
  })

  it('round-trips modelRef through the persisted metadata schema', () => {
    for (const meta of metasOf(CLOSE_OVERFLOW)) {
      const parsed = entryMetadataSchema.parse({
        sceneEntities: [],
        currentLocationId: null,
        worldTime: 0,
        systemFailure: meta,
      })
      expect(parsed.systemFailure).toEqual(meta)
    }
  })
})

describe('closeResolvedEntry', () => {
  const SUBMISSION = { content: 'I wait.', composerMode: 'free' }

  it('keeps the text under the resolved close marker, through the persisted schema', () => {
    const { failure } = closeResolvedEntry(SUBMISSION, 'closed')
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: failure,
    })
    expect(parsed.systemFailure).toEqual({
      kind: 'orchestrator',
      submission: SUBMISSION,
      close: 'resolved',
    })
  })

  it('says the chapter closed, and why the text is kept here', () => {
    expect(hasCopy('reader:systemEntry.closeResolvedTextKept')).toBe(true)
    expect(closeResolvedEntry(SUBMISSION, 'closed').content).toBe(
      "Chapter closed. The composer couldn't take your text back, so it's kept here.",
    )
  })

  it('says nothing is left to close, and why the text is kept here', () => {
    expect(hasCopy('reader:systemEntry.closeNothingOwedTextKept')).toBe(true)
    expect(closeResolvedEntry(SUBMISSION, 'nothing-owed').content).toBe(
      "Nothing left to close. The composer couldn't take your text back, so it's kept here.",
    )
  })

  it.each(['closed', 'nothing-owed'] as const)(
    'marks the %s arm resolved, with no Retry',
    (arm) => {
      expect(closeResolvedEntry(SUBMISSION, arm).failure).toEqual({
        kind: 'orchestrator',
        submission: SUBMISSION,
        close: 'resolved',
      })
    },
  )
})

describe('isRunBlocker', () => {
  it.each([
    'per-turn',
    'periodic-classifier',
    'chapter-close',
    'chapter-summary-regen',
    'suggestion-refresh',
    'translation-retry',
    'story-busy',
  ] as const)('reads %s as a run to wait out', (blockedBy) => {
    expect(isRunBlocker(blockedBy)).toBe(true)
  })

  it.each([
    'reversal',
    'rerun-held',
    'classifier-held',
    'chapter-close-rerun',
    'branch-not-open',
    'embedder-swap',
    'invalid-end',
    'lead-missing',
  ] as const)('leaves %s to its own copy', (blockedBy) => {
    expect(isRunBlocker(blockedBy)).toBe(false)
  })
})

describe('retryRefusalText', () => {
  it.each(['reader:systemEntry.passRetryBlocked', 'reader:systemEntry.closeRetryBlocked'] as const)(
    'says to wait out a summary regeneration in place of %s',
    (ownLine) => {
      expect(retryRefusalText('chapter-summary-regen', ownLine)).toBe(
        'Unavailable while generating.',
      )
    },
  )
})

describe('retryPassEntry', () => {
  const ran = { runId: 'run_pass', actionId: 'act_pass' }

  function harness(result: TxResult | RejectedStart | Error, heldAfter = false) {
    const calls: string[] = []
    const rewrite = vi.fn(async (_refusal: PassRefusal) => {
      calls.push('rewrite')
    })
    const committed = vi.fn(async () => {
      calls.push('committed')
    })
    const notify = vi.fn((_message: string) => {
      calls.push('notify')
    })
    const runPass = vi.fn(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
    )
    const held = vi.fn(async () => heldAfter)
    return { calls, rewrite, notify, runPass, deps: { runPass, held, committed, rewrite, notify } }
  }

  it('settles the entry once the pass commits, sending nothing', async () => {
    const h = harness({ ...ran, outcome: 'completed' })
    await retryPassEntry(h.deps)
    expect(h.runPass).toHaveBeenCalledTimes(1)
    expect(h.calls).toEqual(['committed'])
  })

  it('rewrites the entry with the new cause when the pass fails again', async () => {
    const error: PipelineError = {
      kind: 'provider',
      reason: 'network',
      detail: 'classifier: ECONNREFUSED',
    }
    const h = harness({ ...ran, outcome: 'failed', error })
    await retryPassEntry(h.deps)
    expect(h.calls).toEqual(['rewrite'])
    expect(h.rewrite).toHaveBeenCalledWith({ held: false, error })
  })

  // A cancel during the pass's writes, or a failed write, whose reversal didn't commit.
  it('rewrites the entry as held when the failed pass left its branch held', async () => {
    const error: PipelineError = { kind: 'orchestrator', detail: 'reverse-replay failed: locked' }
    const h = harness({ ...ran, outcome: 'failed', error }, true)
    await retryPassEntry(h.deps)
    expect(h.calls).toEqual(['rewrite'])
    expect(h.rewrite).toHaveBeenCalledWith({ held: true })
  })

  it('rewrites the entry as held when the branch is held running', async () => {
    const h = harness({ outcome: 'rejected', blockedBy: CLASSIFIER_HELD })
    await retryPassEntry(h.deps)
    expect(h.calls).toEqual(['rewrite'])
    expect(h.rewrite).toHaveBeenCalledWith({ held: true })
  })

  it("rewrites the entry with a failed query's cause, never its SQL or parameters", async () => {
    const h = harness(
      new DrizzleQueryError(
        'insert into "story_entries" ("content") values (?)',
        ['Mira waits.'],
        new Error('database is locked'),
      ),
    )
    await retryPassEntry(h.deps)
    expect(h.rewrite).toHaveBeenCalledExactlyOnceWith({
      held: false,
      error: { kind: 'orchestrator', detail: 'database is locked' },
    })
  })

  it.each(['periodic-classifier', 'suggestion-refresh'] as const)(
    'leaves the entry and says to wait when a %s run refused the pass',
    async (blockedBy) => {
      const h = harness({ outcome: 'rejected', blockedBy })
      await retryPassEntry(h.deps)
      expect(h.calls).toEqual(['notify'])
      expect(h.notify).toHaveBeenCalledWith('Unavailable while generating.')
    },
  )

  it('names no refusal code when the pass could not start for another reason, but logs it', async () => {
    const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
    const h = harness({ outcome: 'rejected', blockedBy: 'branch-not-open' })
    await retryPassEntry(h.deps)
    expect(h.calls).toEqual(['notify'])
    expect(h.notify).toHaveBeenCalledWith("Memory update couldn't start.")
    expect(debug).toHaveBeenCalledWith('reader.pass_retry_rejected', {
      blockedBy: 'branch-not-open',
    })
    debug.mockRestore()
  })

  it('leaves the entry alone when the pass is cancelled', async () => {
    const h = harness({ ...ran, outcome: 'aborted' })
    await retryPassEntry(h.deps)
    expect(h.calls).toEqual([])
  })

  it('rewrites the entry as a failed pass when the pass throws', async () => {
    const h = harness(new Error('marker insert failed'))
    await retryPassEntry(h.deps)
    expect(h.calls).toEqual(['rewrite'])
    expect(h.rewrite).toHaveBeenCalledWith({
      held: false,
      error: { kind: 'orchestrator', detail: 'marker insert failed' },
    })
  })

  // The pass committed, so its failure copy would be wrong: the throw goes to the caller.
  it('lets a throw from the settle through without rewriting the entry', async () => {
    const h = harness({ ...ran, outcome: 'completed' })
    const committed = vi.fn(() => Promise.reject(new Error('reload failed')))
    await expect(retryPassEntry({ ...h.deps, committed })).rejects.toThrow('reload failed')
    expect(h.rewrite).not.toHaveBeenCalled()
  })
})

describe('retryCloseEntry', () => {
  const closeRan = { runId: 'run_close', actionId: 'act_close' }
  const passRan = { runId: 'run_pass', actionId: 'act_pass' }

  const ended = (kind: string, result: TxResult, cancelled = false): OwedCloseRun => ({
    outcome: 'ran',
    end: result.outcome === 'completed' ? { kind, result, cancelled } : { kind, result },
  })

  function harness(run: OwedCloseRun | Error, heldAfter = false, closePick?: string) {
    const calls: string[] = []
    const rewriteClose = vi.fn(async (_error: PipelineError, _closePick?: string) => {
      calls.push('rewriteClose')
    })
    const rewritePass = vi.fn(async (_refusal: PassRefusal) => {
      calls.push('rewritePass')
    })
    const committed = vi.fn(async (_arm: CloseResolvedArm) => {
      calls.push('committed')
    })
    const notify = vi.fn((_message: string) => {
      calls.push('notify')
    })
    const runClose = vi.fn(() =>
      run instanceof Error ? Promise.reject(run) : Promise.resolve(run),
    )
    const runPicked = vi.fn((_endEntryId: string) =>
      run instanceof Error ? Promise.reject(run) : Promise.resolve(run),
    )
    const held = vi.fn(async () => heldAfter)
    return {
      calls,
      rewriteClose,
      rewritePass,
      notify,
      runClose,
      runPicked,
      held,
      committed,
      deps: { runClose, closePick, runPicked, held, committed, rewriteClose, rewritePass, notify },
    }
  }

  it("rewrites the entry with a failed query's cause, never its SQL or parameters", async () => {
    const h = harness(
      new DrizzleQueryError(
        'insert into "story_entries" ("content") values (?)',
        ['Mira waits.'],
        new Error('database is locked'),
      ),
    )
    await retryCloseEntry(h.deps)
    expect(h.rewriteClose).toHaveBeenCalledExactlyOnceWith(
      { kind: 'orchestrator', detail: 'database is locked' },
      undefined,
    )
  })

  it('settles the entry once the close commits', async () => {
    const h = harness(ended(CHAPTER_CLOSE_KIND, { ...closeRan, outcome: 'completed' }))
    await retryCloseEntry(h.deps)
    expect(h.runClose).toHaveBeenCalledTimes(1)
    expect(h.calls).toEqual(['committed'])
    expect(h.committed).toHaveBeenCalledWith('closed')
  })

  // The close committed before the Cancel landed, so its chapter stands.
  it('settles the entry when a late Cancel found the close committed', async () => {
    const h = harness(ended(CHAPTER_CLOSE_KIND, { ...closeRan, outcome: 'completed' }, true))
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['committed'])
    expect(h.committed).toHaveBeenCalledWith('closed')
  })

  it('settles the entry when no close is owed any more', async () => {
    const h = harness({ outcome: 'nothing-owed' })
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['committed'])
    expect(h.committed).toHaveBeenCalledWith('nothing-owed')
  })

  it("rewrites the close entry with the close's new cause", async () => {
    const error: PipelineError = {
      kind: 'provider',
      reason: 'network',
      detail: 'lore-mgmt: ECONNREFUSED',
    }
    const h = harness(ended(CHAPTER_CLOSE_KIND, { ...closeRan, outcome: 'failed', error }))
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['rewriteClose'])
    expect(h.rewriteClose).toHaveBeenCalledWith(error)
    expect(h.held).not.toHaveBeenCalled()
  })

  // The failed pass is what runs next (chapter-close.md → Failure modes), so the entry names it.
  it('rewrites a failed catch-up pass as a memory entry', async () => {
    const error: PipelineError = { kind: 'phase-logic', detail: 'window read' }
    const h = harness(ended(PERIODIC_CLASSIFIER_KIND, { ...passRan, outcome: 'failed', error }))
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['rewritePass'])
    expect(h.rewritePass).toHaveBeenCalledWith({ held: false, error })
  })

  it('rewrites a failed catch-up pass as held when it left its branch held', async () => {
    const error: PipelineError = { kind: 'orchestrator', detail: 'reverse-replay failed: locked' }
    const h = harness(
      ended(PERIODIC_CLASSIFIER_KIND, { ...passRan, outcome: 'failed', error }),
      true,
    )
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['rewritePass'])
    expect(h.rewritePass).toHaveBeenCalledWith({ held: true })
  })

  it.each([
    ['the close', CHAPTER_CLOSE_KIND, closeRan],
    ['a catch-up pass', PERIODIC_CLASSIFIER_KIND, passRan],
  ] as const)('leaves the entry alone when %s is cancelled', async (_label, kind, ran) => {
    const h = harness(ended(kind, { ...ran, outcome: 'aborted' }))
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual([])
  })

  // The pass committed and chained nothing, so the close never ran: a Cancel after its last phase,
  // or an open story that left the branch.
  it.each([
    ['a late Cancel', true],
    ['the story left the branch', false],
  ] as const)(
    'leaves the entry when the chain ended on a committed pass after %s',
    async (_label, cancelled) => {
      const h = harness(
        ended(PERIODIC_CLASSIFIER_KIND, { ...passRan, outcome: 'completed' }, cancelled),
      )
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual([])
    },
  )

  it('rewrites the entry as a held memory entry when the branch is held running', async () => {
    const h = harness({ outcome: 'rejected', blockedBy: CLASSIFIER_HELD })
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['rewritePass'])
    expect(h.rewritePass).toHaveBeenCalledWith({ held: true })
  })

  it.each([['story-busy'], ['per-turn'], ['chapter-close']] as const)(
    'leaves the entry and says to wait when %s refused the close',
    async (blockedBy) => {
      const h = harness({ outcome: 'rejected', blockedBy })
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual(['notify'])
      expect(h.notify).toHaveBeenCalledWith('Unavailable while generating.')
    },
  )

  it('says to wait for the embedder switch when a pending swap refused the close', async () => {
    const h = harness({ outcome: 'rejected', blockedBy: 'embedder-swap' })
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['notify'])
    expect(h.notify).toHaveBeenCalledWith('Unavailable while the embedder switch finishes.')
  })

  it.each([['branch-not-open'], ['reversal']] as const)(
    'names no refusal code, nor generation, when %s refused the close, but logs it',
    async (blockedBy) => {
      const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
      const h = harness({ outcome: 'rejected', blockedBy })
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual(['notify'])
      expect(h.notify).toHaveBeenCalledWith("Chapter close can't start yet.")
      expect(debug).toHaveBeenCalledWith('reader.close_retry_rejected', { blockedBy })
      debug.mockRestore()
    },
  )

  it('rewrites the close entry when the run throws', async () => {
    const h = harness(new Error('marker insert failed'))
    await retryCloseEntry(h.deps)
    expect(h.calls).toEqual(['rewriteClose'])
    expect(h.rewriteClose).toHaveBeenCalledWith(
      { kind: 'orchestrator', detail: 'marker insert failed' },
      undefined,
    )
  })

  // The close committed, so its failure copy would be wrong: the throw goes to the caller.
  it('lets a throw from the settle through without rewriting the entry', async () => {
    const h = harness(ended(CHAPTER_CLOSE_KIND, { ...closeRan, outcome: 'completed' }))
    const committed = vi.fn(() => Promise.reject(new Error('reload failed')))
    await expect(retryCloseEntry({ ...h.deps, committed })).rejects.toThrow('reload failed')
    expect(h.rewriteClose).not.toHaveBeenCalled()
    expect(h.rewritePass).not.toHaveBeenCalled()
  })

  describe("a failed click's entry", () => {
    const PICK = 'entry_65'
    const TOOLS_OFF: PipelineError = {
      kind: 'config-resolver',
      failure: 'tool-calling-off',
      target: 'lore-mgmt',
      phaseName: 'agent',
      modelId: 'gemma-4-26b',
    }

    it('restarts its pick through the manual start, not the owed close', async () => {
      const h = harness(
        ended(CHAPTER_CLOSE_KIND, { ...closeRan, outcome: 'completed' }),
        false,
        PICK,
      )
      await retryCloseEntry(h.deps)
      expect(h.runPicked).toHaveBeenCalledExactlyOnceWith(PICK)
      expect(h.runClose).not.toHaveBeenCalled()
      expect(h.committed).toHaveBeenCalledWith('closed')
    })

    it('runs the owed close for an entry holding no pick', async () => {
      const h = harness({ outcome: 'nothing-owed' })
      await retryCloseEntry(h.deps)
      expect(h.runClose).toHaveBeenCalledOnce()
      expect(h.runPicked).not.toHaveBeenCalled()
    })

    it('rewrites a throw from the restart, keeping the pick', async () => {
      const h = harness(new Error('bridge closed'), false, PICK)
      await retryCloseEntry(h.deps)
      expect(h.rewriteClose).toHaveBeenCalledExactlyOnceWith(
        { kind: 'orchestrator', detail: 'bridge closed' },
        PICK,
      )
    })

    it('rewrites a pre-flight that fails again, keeping the pick', async () => {
      const h = harness({ outcome: 'preflight-failed', error: TOOLS_OFF }, false, PICK)
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual(['rewriteClose'])
      expect(h.rewriteClose).toHaveBeenCalledExactlyOnceWith(TOOLS_OFF, PICK)
    })

    // The start wrote the pick as the branch's pendingClose, which the owed close's Retry serves.
    it('rewrites a failed run of the pick without it', async () => {
      const error: PipelineError = { kind: 'provider', reason: 'network', detail: 'ECONNRESET' }
      const h = harness(
        ended(CHAPTER_CLOSE_KIND, { ...closeRan, outcome: 'failed', error }),
        false,
        PICK,
      )
      await retryCloseEntry(h.deps)
      expect(h.rewriteClose).toHaveBeenCalledExactlyOnceWith(error)
    })

    // Closed into a chapter or deleted since, the pick leaves no close owed.
    it('settles as nothing left to close when the pick can no longer end a chapter', async () => {
      const h = harness(
        { outcome: 'rejected', blockedBy: MANUAL_CLOSE_REFUSAL.invalidEnd },
        false,
        PICK,
      )
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual(['committed'])
      expect(h.committed).toHaveBeenCalledExactlyOnceWith('nothing-owed')
    })

    it('leaves the entry and says so when a busy story refused the restart', async () => {
      const h = harness({ outcome: 'rejected', blockedBy: MANUAL_CLOSE_REFUSAL.busy }, false, PICK)
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual(['notify'])
      expect(h.notify).toHaveBeenCalledWith('Unavailable while generating.')
    })

    it('keeps the refusal arm for an invalid end on an entry holding no pick', async () => {
      const h = harness({ outcome: 'rejected', blockedBy: MANUAL_CLOSE_REFUSAL.invalidEnd })
      await retryCloseEntry(h.deps)
      expect(h.calls).toEqual(['notify'])
      expect(h.notify).toHaveBeenCalledWith("Chapter close can't start yet.")
    })
  })
})

describe('dismissSystemEntry', () => {
  const SUBMISSION: SystemFailureMeta['submission'] = {
    content: 'the unsent turn',
    composerMode: 'free',
  }

  function harness(
    over: {
      beginDispatch?: () => boolean
      clear?: () => Promise<void>
      stillOnBranch?: () => boolean
    } = {},
  ) {
    const order: string[] = []
    const endDispatch = vi.fn(() => {
      order.push('endDispatch')
    })
    const handBack = vi.fn<(s: SystemFailureMeta['submission']) => void>(() => {
      order.push('handBack')
    })
    return {
      order,
      handBack,
      endDispatch,
      deps: {
        branchId: 'branch_a',
        submission: SUBMISSION,
        beginDispatch: over.beginDispatch ?? ((): boolean => true),
        endDispatch,
        clear:
          over.clear ??
          ((): Promise<void> => {
            order.push('clear')
            return Promise.resolve()
          }),
        stillOnBranch: over.stillOnBranch ?? ((): boolean => true),
        handBack,
      },
    }
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the draft only once the entry holding it is gone', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const h = harness()

    await dismissSystemEntry(h.deps)

    expect(h.order).toEqual(['clear', 'handBack', 'endDispatch'])
    expect(h.handBack).toHaveBeenCalledWith(SUBMISSION)
    expect(warn).not.toHaveBeenCalled()
  })

  // Gated as a dispatch: a Retry or Send under the delete would run beside the hand-back.
  it('does nothing while another dispatch holds the gate', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const h = harness({ beginDispatch: () => false })

    await dismissSystemEntry(h.deps)

    expect(h.order).toEqual([])
    expect(warn).toHaveBeenCalledWith('reader.system_entry_dismiss_suppressed', {
      branchId: 'branch_a',
    })
  })

  // The notice and its Retry survive a rejected clear, so a copy in the composer
  // beside them is the same turn queued to send twice.
  it('leaves the draft with the entry when the clear rejects, and says so', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
    const h = harness({
      clear: () => {
        h.order.push('clear')
        return Promise.reject(new Error('db gone'))
      },
    })

    await expect(dismissSystemEntry(h.deps)).resolves.toBeUndefined()

    expect(h.handBack).not.toHaveBeenCalled()
    expect(h.order).toEqual(['clear', 'endDispatch'])
    expect(toasted).toHaveBeenCalledExactlyOnceWith(t('reader:systemEntry.dismissFailed'))
    expect(logged).toHaveBeenCalledWith('reader.system_entry_dismiss_failed', {
      branchId: 'branch_a',
      error: 'db gone',
    })
  })

  it('toasts nothing when the dismiss lands', async () => {
    const toasted = vi.spyOn(toast, 'error').mockReturnValue('')

    await dismissSystemEntry(harness().deps)

    expect(toasted).not.toHaveBeenCalled()
  })

  // One composer serves every branch, so the text can't follow the user; the log records the loss.
  it('drops the hand-back with a warning when the branch changed under the awaits', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const h = harness({ stillOnBranch: () => false })

    await dismissSystemEntry(h.deps)

    expect(h.handBack).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith('reader.handback_skipped_left_branch', {
      branchId: 'branch_a',
      source: 'dismiss',
    })
  })

  it('warns of nothing off-branch when the entry held no text', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const h = harness({ stillOnBranch: () => false })

    await dismissSystemEntry({ ...h.deps, submission: undefined })

    expect(warn).not.toHaveBeenCalled()
  })

  it('warns of nothing off-branch when the entry held blank text', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const h = harness({ stillOnBranch: () => false })

    await dismissSystemEntry({ ...h.deps, submission: { content: ' \n ', composerMode: 'free' } })

    expect(warn).not.toHaveBeenCalled()
  })
})

// The reader document fires the fix; a throw that reached it would re-reject there, unlogged.
describe('runFixAction', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const refused = () => {
    throw new Error('navigation refused')
  }
  const runAtOnce = (proceed: () => void) => proceed()

  it('settles a fix that throws, logging it with a toast', () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const toasted = vi.spyOn(toast, 'error').mockReturnValue('')

    expect(() =>
      runFixAction({ onPress: refused }, runAtOnce, { branchId: 'branch_a' }),
    ).not.toThrow()

    expect(hasCopy('reader:systemEntry.fixFailed')).toBe(true)
    expect(toasted).toHaveBeenCalledExactlyOnceWith(t('reader:systemEntry.fixFailed'))
    expect(logged).toHaveBeenCalledExactlyOnceWith('reader.fix_failed', {
      branchId: 'branch_a',
      error: 'navigation refused',
    })
  })

  it('settles a fix that throws once the guard lets it through', () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
    let held: (() => void) | undefined

    runFixAction({ onPress: refused }, (proceed) => (held = proceed), { branchId: 'branch_a' })
    expect(toasted).not.toHaveBeenCalled()

    expect(() => held?.()).not.toThrow()
    expect(toasted).toHaveBeenCalledOnce()
    expect(logged).toHaveBeenCalledOnce()
  })

  it('settles a guard that throws, logging it with a toast', () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
    const onPress = vi.fn()

    expect(() => runFixAction({ onPress }, refused, { branchId: 'branch_a' })).not.toThrow()

    expect(onPress).not.toHaveBeenCalled()
    expect(toasted).toHaveBeenCalledOnce()
    expect(logged).toHaveBeenCalledOnce()
  })

  it('runs a fix through the guard, toasting nothing', () => {
    const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
    const onPress = vi.fn()

    runFixAction({ onPress }, runAtOnce, { branchId: 'branch_a' })

    expect(onPress).toHaveBeenCalledOnce()
    expect(toasted).not.toHaveBeenCalled()
  })
})

describe('useEmbedderFixAction', () => {
  it('routes to the Memory panel and opens the swap dialog', () => {
    const { result } = renderHook(() => useEmbedderFixAction('story_1'))
    expect(result.current?.label).toBe(t('reader:systemEntry.switchEmbedder'))

    act(() => result.current?.onPress())

    expect(surface.navigate).toHaveBeenCalledWith('/story-settings/story_1?tab=memory')
    expect(embedderSwapStore.getState().dialog).toEqual({ storyId: 'story_1' })
  })

  it('drops the action when no story is resolved', () => {
    const { result } = renderHook(() => useEmbedderFixAction(null))
    expect(result.current).toBeUndefined()
  })
})

describe('profileFixHref', () => {
  it.each([
    ['narrative', '/settings?tab=profiles&slot=narrative'],
    ['classifier', '/settings?tab=profiles&slot=classifier'],
    ['suggestion', '/settings?tab=profiles&slot=suggestion'],
    ['lore-mgmt', '/settings?tab=profiles&slot=lore-mgmt'],
    // No Assignments row, so the tab with no landing.
    ['translation', '/settings?tab=profiles'],
    ['retrieval', '/settings?tab=profiles'],
  ] as const)('links the %s slot to %s', (slot, href) => {
    expect(profileFixHref(slot)).toBe(href)
  })
})

describe('useConfigFixAction', () => {
  const MODEL = { providerId: 'prov_local', modelId: 'qwen3-32b' }

  function fixFor(
    failure: string | undefined,
    slot: StoryOverrideTarget,
    storyId: string | null = 'story_1',
    models?: StorySettings['models'],
  ) {
    return renderHook(() => useConfigFixAction(failure, storyId, slot, models)).result.current
  }

  it('offers nothing without a failure', () => {
    expect(fixFor(undefined, 'narrative')).toBeUndefined()
  })

  it("sends a broken override to the story's row for the slot, where it can be cleared", () => {
    const fix = fixFor('override-provider-missing', 'classifier')
    expect(fix?.label).toBe('Fix story override')

    act(() => fix?.onPress())

    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=classifier',
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  it('drops the override action when no story is resolved', () => {
    expect(fixFor('override-provider-missing', 'classifier', null)).toBeUndefined()
  })

  // R8, amended: a missing provider is fixed on the slot's profile.
  it("reads Fix profile for a missing provider and pushes the slot's profile", () => {
    const fix = fixFor('provider-missing', 'lore-mgmt')
    expect(fix?.label).toBe('Fix profile')

    act(() => fix?.onPress())

    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=lore-mgmt')
    expect(surface.navigate).not.toHaveBeenCalled()
  })

  // An unknown value, such as a kind a newer build wrote, takes `Fix profile`.
  it('gives an unrecognised persisted failure Fix profile to the slot, following an override', () => {
    const plain = fixFor('from-a-newer-build', 'classifier')
    expect(plain?.label).toBe('Fix profile')
    act(() => plain?.onPress())
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=classifier')

    const overridden = fixFor('from-a-newer-build', 'classifier', 'story_1', { classifier: MODEL })
    expect(overridden?.label).toBe('Fix story override')
    act(() => overridden?.onPress())
    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=classifier',
    )
  })

  // C4: App Settings opens above the story and Story Settings is no leave: no guard holds a press.
  it('pushes App Settings on the first press while a run on the story is in flight', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const fix = fixFor('profile-missing', 'narrative')

    act(() => fix?.onPress())

    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=narrative')
  })

  it("navigates to the story's row on the first press while a run on the story is in flight", () => {
    generationStore.startRun(inFlightRun('story_1'))
    const fix = fixFor('override-provider-missing', 'narrative')

    act(() => fix?.onPress())

    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=narrative',
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  // generation-pipeline.md → Cut-off replies → Whose setting it was: every `Fix profile`.
  it.each(['profile-missing', 'no-model-selected', 'provider-missing', 'tool-calling-off'])(
    "follows the story's override of the slot on %s",
    (failure) => {
      const fix = fixFor(failure, 'lore-mgmt', 'story_1', { 'lore-mgmt': MODEL })
      expect(fix?.label).toBe('Fix story override')

      act(() => fix?.onPress())

      expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
        '/story-settings/story_1?tab=models&slot=lore-mgmt',
      )
      expect(router.push).not.toHaveBeenCalled()
    },
  )

  it("keeps Fix profile with only another slot's override, or no story to route to", () => {
    expect(fixFor('profile-missing', 'classifier', 'story_1', { narrative: MODEL })?.label).toBe(
      'Fix profile',
    )
    expect(fixFor('profile-missing', 'classifier', null, { classifier: MODEL })?.label).toBe(
      'Fix profile',
    )
  })

  it("leaves Assign profile on the slot's profile under an override", () => {
    const fix = fixFor('no-profile-assigned', 'suggestion', 'story_1', { suggestion: MODEL })
    expect(fix?.label).toBe('Assign profile')

    act(() => fix?.onPress())

    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=suggestion')
    expect(surface.navigate).not.toHaveBeenCalled()
  })
})

describe('useProfileFixAction', () => {
  const MODEL = { providerId: 'prov_local', modelId: 'qwen3-32b' }

  it('offers nothing when disabled', () => {
    const { result } = renderHook(() => useProfileFixAction(false, 'narrative', 'story_1', {}))
    expect(result.current).toBeUndefined()
  })

  it("pushes the slot's profile on the first press while a run on the story is in flight", () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() => useProfileFixAction(true, 'classifier', 'story_1', {}))
    expect(result.current?.label).toBe('Fix profile')

    act(() => result.current?.onPress())

    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=classifier')
    expect(surface.navigate).not.toHaveBeenCalled()
  })

  // Translation has no Assignments row.
  it('opens the Profiles tab for a slot with no Assignments row', () => {
    const { result } = renderHook(() => useProfileFixAction(true, 'translation', 'story_1', {}))

    act(() => result.current?.onPress())

    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles')
  })

  // Every reader row takes this action: a fresh identity per render re-renders them all per chunk.
  it('keeps its identity across renders with unchanged inputs', () => {
    const { result, rerender } = renderHook(() =>
      useProfileFixAction(true, 'narrative', 'story_1', {}),
    )
    const first = result.current
    rerender()
    expect(result.current).toBe(first)
  })

  it("reads Fix story override and opens the slot's row on the first press while a run is in flight", () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() =>
      useProfileFixAction(true, 'narrative', 'story_1', { narrative: MODEL }),
    )
    expect(result.current?.label).toBe('Fix story override')

    act(() => result.current?.onPress())

    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=narrative',
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  it("stays Fix profile with only another slot's override, or no story to route to", () => {
    const other = renderHook(() =>
      useProfileFixAction(true, 'narrative', 'story_1', { classifier: MODEL }),
    )
    expect(other.result.current?.label).toBe('Fix profile')
    const noStory = renderHook(() =>
      useProfileFixAction(true, 'narrative', null, { narrative: MODEL }),
    )
    expect(noStory.result.current?.label).toBe('Fix profile')
  })

  // The reader hands a fresh models object per update; the action keys on the slot's override.
  it('keeps its identity across a fresh models object while the override stays, and changes when it goes', () => {
    const initialProps: { models: StorySettings['models'] } = { models: { narrative: MODEL } }
    const { result, rerender } = renderHook(
      ({ models }) => useProfileFixAction(true, 'narrative', 'story_1', models),
      { initialProps },
    )
    const first = result.current
    rerender({ models: { narrative: { ...MODEL } } })
    expect(result.current).toBe(first)
    rerender({ models: {} })
    expect(result.current?.label).toBe('Fix profile')
  })
})

describe('profileFixSlot', () => {
  it.each([
    {
      entry: 'a turn entry',
      failure: { kind: 'reply-cut-off', failure: 'max-output' },
      slot: 'narrative',
    },
    { entry: 'no entry', failure: undefined, slot: 'narrative' },
    {
      entry: 'a pass entry',
      failure: { kind: 'provider', failure: 'reasoning', pass: 'failed' },
      slot: 'classifier',
    },
    {
      entry: 'a close entry',
      failure: { kind: 'reply-cut-off', failure: 'unknown', close: 'failed' },
      slot: 'lore-mgmt',
    },
  ] as const)('reads $entry as the $slot slot', ({ failure, slot }) => {
    expect(profileFixSlot(failure)).toBe(slot)
  })

  // A turn entry can carry the classifier's pre-flight failure: only the persisted target says so.
  it('takes the target the error named over the entry it sits on', () => {
    expect(
      profileFixSlot({ kind: 'config-resolver', failure: 'profile-missing', target: 'classifier' }),
    ).toBe('classifier')
  })

  it('falls back to the entry for a target with no story slot', () => {
    expect(
      profileFixSlot({
        kind: 'config-resolver',
        failure: 'profile-missing',
        target: 'wizard-assist',
      }),
    ).toBe('narrative')
    expect(
      profileFixSlot({ kind: 'reply-cut-off', target: 'from-a-newer-build', pass: 'failed' }),
    ).toBe('classifier')
  })

  // generation-pipeline.md → Cut-off replies → Whose setting it was: a hint's fix follows the slot
  // its call resolved, which a turn entry can't tell by itself.
  it('takes the target a hinted provider error named, through the persisted schema', () => {
    const meta = toSystemFailureMeta(
      {
        kind: 'provider',
        reason: 'unknown',
        detail: 'Bad Request: json_schema is not supported',
        possibleCapabilityMismatch: { capability: 'structuredOutput', matched: 'json_schema' },
        fromOverride: false,
        target: 'suggestion',
      },
      undefined,
    )
    expect(meta).toEqual({
      kind: 'provider',
      failure: 'structuredOutput',
      detail: 'unknown: Bad Request: json_schema is not supported',
      target: 'suggestion',
    })
    const parsed = entryMetadataSchema.parse({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      systemFailure: meta,
    })
    expect(profileFixSlot(parsed.systemFailure)).toBe('suggestion')
  })

  it("keeps the slot a hinted call resolved, from the call's error to its entry", () => {
    const error = toPipelineError(
      {
        tier: 'provider',
        reason: 'unknown',
        detail: 'thinking is not supported',
        possibleCapabilityMismatch: { capability: 'reasoning', matched: 'thinking' },
        fromOverride: false,
      },
      'lore-mgmt',
    )
    expect(profileFixSlot(toSystemFailureMeta(error, undefined))).toBe('lore-mgmt')
    expect(profileFixSlot(toPassFailureMeta({ held: false, error }, undefined))).toBe('lore-mgmt')
  })
})

// Criteria 13 and 14: each reader row's link, by the slot the failure names (C6).
describe('the fix-action table', () => {
  const MODEL = { providerId: 'prov_local', modelId: 'qwen3-32b' }

  function pressFix(failure: SystemFailureMeta, models: StorySettings['models'] = {}) {
    const { fixAction } = renderHook(() =>
      useSystemEntryActions(failure, () => {}, 'story_1', models),
    ).result.current
    act(() => fixAction?.onPress())
    return fixAction?.label
  }

  describe.each([
    {
      slot: 'narrative',
      models: { narrative: MODEL },
      profile: '/settings?tab=profiles&slot=narrative',
      override: '/story-settings/story_1?tab=models&slot=narrative',
    },
    {
      slot: 'classifier',
      models: { classifier: MODEL },
      profile: '/settings?tab=profiles&slot=classifier',
      override: '/story-settings/story_1?tab=models&slot=classifier',
    },
    {
      slot: 'lore-mgmt',
      models: { 'lore-mgmt': MODEL },
      profile: '/settings?tab=profiles&slot=lore-mgmt',
      override: '/story-settings/story_1?tab=models&slot=lore-mgmt',
    },
  ] as const)('a failure naming $slot', ({ slot, models, profile, override }) => {
    const resolver = (failure: string): SystemFailureMeta => ({
      kind: 'config-resolver',
      failure,
      target: slot,
    })

    it.each(['profile-missing', 'provider-missing', 'no-model-selected', 'tool-calling-off'])(
      "pushes Fix profile to the slot's profile on %s",
      (failure) => {
        expect(pressFix(resolver(failure))).toBe('Fix profile')
        expect(router.push).toHaveBeenCalledExactlyOnceWith(profile)
        expect(surface.navigate).not.toHaveBeenCalled()
      },
    )

    it.each(['profile-missing', 'provider-missing', 'no-model-selected', 'tool-calling-off'])(
      "navigates Fix story override to the slot's row on %s when the story overrides it",
      (failure) => {
        expect(pressFix(resolver(failure), models)).toBe('Fix story override')
        expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(override)
        expect(router.push).not.toHaveBeenCalled()
      },
    )

    it("pushes Assign profile to the slot's profile, override or not", () => {
      expect(pressFix(resolver('no-profile-assigned'), models)).toBe('Assign profile')
      expect(router.push).toHaveBeenCalledExactlyOnceWith(profile)
      expect(surface.navigate).not.toHaveBeenCalled()
    })

    it("navigates a broken override's Fix story override to the slot's row", () => {
      expect(pressFix(resolver('override-provider-missing'))).toBe('Fix story override')
      expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(override)
      expect(router.push).not.toHaveBeenCalled()
    })
  })

  it.each([
    [
      "a turn's",
      { kind: 'config-resolver', failure: 'provider-missing' },
      '/settings?tab=profiles&slot=narrative',
    ],
    [
      "a pass's",
      { kind: 'config-resolver', failure: 'provider-missing', pass: 'failed' },
      '/settings?tab=profiles&slot=classifier',
    ],
    [
      "a close's",
      { kind: 'config-resolver', failure: 'provider-missing', close: 'failed' },
      '/settings?tab=profiles&slot=lore-mgmt',
    ],
  ] as const)(
    'pushes Fix profile for %s entry with no target to its slot',
    (_entry, failure, href) => {
      expect(pressFix(failure)).toBe('Fix profile')
      expect(router.push).toHaveBeenCalledExactlyOnceWith(href)
    },
  )

  it.each([
    [
      "a turn's cut-off",
      toSystemFailureMeta(TURN_CUT, undefined),
      '/settings?tab=profiles&slot=narrative',
    ],
    [
      "a pass's cut-off",
      toPassFailureMeta({ held: false, error: PASS_CUT }, undefined),
      '/settings?tab=profiles&slot=classifier',
    ],
    [
      "a close's cut-off",
      toCloseFailureMeta(CLOSE_CUT, undefined),
      '/settings?tab=profiles&slot=lore-mgmt',
    ],
    [
      "a close's tool-calling hint",
      toCloseFailureMeta(CLOSE_HINTED, undefined),
      '/settings?tab=profiles&slot=lore-mgmt',
    ],
    [
      'a hint on the suggestion call',
      toSystemFailureMeta(
        toPipelineError(
          {
            tier: 'provider',
            reason: 'unknown',
            detail: 'json_schema is not supported',
            possibleCapabilityMismatch: { capability: 'structuredOutput', matched: 'json_schema' },
            fromOverride: false,
          },
          'suggestion',
        ),
        undefined,
      ),
      '/settings?tab=profiles&slot=suggestion',
    ],
  ] as const)("pushes %s's Fix profile to its slot's profile", (_label, failure, href) => {
    expect(pressFix(failure)).toBe('Fix profile')
    expect(router.push).toHaveBeenCalledExactlyOnceWith(href)
  })

  // Translation and retrieval have no Assignments row, so a profile fix opens the tab.
  it('pushes the Profiles tab for a missing provider on the translation slot', () => {
    const failure = { kind: 'config-resolver', failure: 'provider-missing', target: 'translation' }
    expect(pressFix(failure)).toBe('Fix profile')
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles')
  })

  it('navigates to the translation row when the story overrides it', () => {
    const failure = { kind: 'config-resolver', failure: 'provider-missing', target: 'translation' }
    expect(pressFix(failure, { translation: MODEL })).toBe('Fix story override')
    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=translation',
    )
  })

  it('pushes the Profiles tab for an unassigned retrieval slot', () => {
    const failure = { kind: 'config-resolver', failure: 'no-profile-assigned', target: 'retrieval' }
    expect(pressFix(failure)).toBe('Assign profile')
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles')
  })
})

// Criteria 15 and 16: the strip and cut-off notice, driven as reader-composer/[branchId].tsx does.
describe("the reader's strip and notice", () => {
  const MODEL = { providerId: 'prov_local', modelId: 'qwen3-32b' }
  const noWindow = async () => {}

  it("links the suggestion strip's config failure to the suggestion slot", () => {
    const { result } = renderHook(() =>
      useConfigFixAction('profile-missing', 'story_1', 'suggestion', {}),
    )
    act(() => result.current?.onPress())
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=suggestion')
  })

  it("follows the story's suggestion override from the strip", () => {
    const { result } = renderHook(() =>
      useConfigFixAction('profile-missing', 'story_1', 'suggestion', { suggestion: MODEL }),
    )
    expect(result.current?.label).toBe('Fix story override')
    act(() => result.current?.onPress())
    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=suggestion',
    )
  })

  it("links the cut-off notice's fix to the narrative slot", () => {
    const { result } = renderHook(() => useProfileFixAction(true, 'narrative', 'story_1', {}))
    const action = cutOffActionOf({ cause: 'max-output', limit: 4096 }, noWindow, result.current)
    act(() => action?.onPress())
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=narrative')
  })

  it("follows the story's narrative override from the notice", () => {
    const { result } = renderHook(() =>
      useProfileFixAction(true, 'narrative', 'story_1', { narrative: MODEL }),
    )
    const action = cutOffActionOf({ cause: 'max-output', limit: 4096 }, noWindow, result.current)
    expect(action?.label).toBe('Fix story override')
    act(() => action?.onPress())
    expect(surface.navigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_1?tab=models&slot=narrative',
    )
  })

  // An unknown cut keeps Fix profile, with and without the max output it fell short of.
  it.each([
    ['with no max output', { cause: 'unknown' }],
    ['short of a max output', { cause: 'unknown', maxOutput: 4096 }],
  ] as const)('offers Fix profile on an unknown cut notice %s', (_label, mark) => {
    const { result } = renderHook(() => useProfileFixAction(true, 'narrative', 'story_1', {}))
    expect(cutOffActionOf(mark, noWindow, result.current)?.label).toBe('Fix profile')
  })

  it.each([
    ['with no max output', null],
    ['short of a max output', 4096],
  ] as const)('offers Fix profile on an unknown cut failure entry %s', (_label, maxOutput) => {
    const failure = toSystemFailureMeta(
      { ...TURN_CUT, cause: 'unknown', reasoningTokens: null, maxOutput },
      undefined,
    )
    const { fixAction } = renderHook(() => useSystemEntryActions(failure, () => {}, 'story_1', {}))
      .result.current
    expect(fixAction?.label).toBe('Fix profile')
    act(() => fixAction?.onPress())
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/settings?tab=profiles&slot=narrative')
  })

  it.each(['interrupted', 'content-filter'] as const)('offers no fix on a %s notice', (cause) => {
    const { result } = renderHook(() => useProfileFixAction(true, 'narrative', 'story_1', {}))
    expect(cutOffActionOf({ cause }, noWindow, result.current)).toBeUndefined()
  })

  it.each(['interrupted', 'content-filter'] as const)('offers no fix on a %s entry', (cause) => {
    const { fixAction } = renderHook(() =>
      useSystemEntryActions({ kind: 'reply-cut-off', failure: cause }, () => {}, 'story_1', {}),
    ).result.current
    expect(fixAction).toBeUndefined()
  })

  it('offers Set window, never Fix profile, on a window cut notice', () => {
    const { result } = renderHook(() => useProfileFixAction(true, 'narrative', 'story_1', {}))
    expect(cutOffActionOf({ cause: 'window', limit: 65536 }, noWindow, result.current)?.label).toBe(
      'Set window',
    )
  })
})

describe('useSystemEntryActions', () => {
  const onRetry = () => {}

  function actionsFor(
    failure: SystemFailureMeta | undefined,
    storyId: string | null = 'story_1',
    models: StorySettings['models'] = {},
  ) {
    return renderHook(() => useSystemEntryActions(failure, onRetry, storyId, models)).result.current
  }

  it('offers Switch embedder for an embedder failure', () => {
    expect(actionsFor({ kind: 'embedder' }).fixAction?.label).toBe(
      t('reader:systemEntry.switchEmbedder'),
    )
  })

  it('still offers the config fix for a resolver failure', () => {
    expect(
      actionsFor({ kind: 'config-resolver', failure: 'profile-missing' }).fixAction?.label,
    ).toBe(t('reader:systemEntry.fixProfile'))
  })

  it('offers no fix action for a provider failure', () => {
    expect(actionsFor({ kind: 'provider' }).fixAction).toBeUndefined()
  })

  // A held branch can't run a pass: its entry offers Dismiss alone.
  it('offers no Retry on a held pass entry', () => {
    expect(actionsFor({ kind: 'orchestrator', pass: 'held' }).onRetry).toBeUndefined()
  })

  // Its pass has run; the entry only holds a text the composer couldn't take back.
  it('offers Dismiss alone on a resolved pass entry', () => {
    const actions = actionsFor(
      passResolvedEntry({ content: 'I wade in.', composerMode: 'free' }).failure,
    )
    expect(actions.onRetry).toBeUndefined()
    expect(actions.fixAction).toBeUndefined()
  })

  it('keeps Retry on a failed pass entry and on a turn failure', () => {
    expect(actionsFor({ kind: 'provider', pass: 'failed' }).onRetry).toBe(onRetry)
    expect(actionsFor({ kind: 'provider' }).onRetry).toBe(onRetry)
  })

  it("keeps a failed pass's config fix beside its Retry", () => {
    const actions = actionsFor({
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      pass: 'failed',
    })
    expect(actions.fixAction?.label).toBe(t('reader:systemEntry.assignProfile'))
    expect(actions.onRetry).toBe(onRetry)
  })

  // A fix precedes Retry on every row (reader-composer.md → Transient pipeline failures).
  it("keeps a failed close's config fix beside its Retry", () => {
    const actions = actionsFor(toCloseFailureMeta(CLOSE_UNASSIGNED, undefined))
    expect(actions.fixAction?.label).toBe('Assign profile')
    expect(actions.onRetry).toBe(onRetry)
  })

  // Retry left nothing owed; the entry only holds a text the composer couldn't take back.
  it('offers Dismiss alone on a resolved close entry', () => {
    const actions = actionsFor(
      closeResolvedEntry({ content: 'I wade in.', composerMode: 'free' }, 'nothing-owed').failure,
    )
    expect(actions.onRetry).toBeUndefined()
    expect(actions.fixAction).toBeUndefined()
  })

  it('keeps Retry on a failed close entry', () => {
    expect(
      actionsFor(
        toCloseFailureMeta(
          { kind: 'provider', reason: 'network', detail: 'fetch failed' },
          undefined,
        ),
      ).onRetry,
    ).toBe(onRetry)
  })

  it("keeps a cut close's Fix profile beside its Retry", () => {
    const actions = actionsFor(toCloseFailureMeta(CLOSE_CUT, undefined))
    expect(actions.fixAction?.label).toBe('Fix profile')
    expect(actions.onRetry).toBe(onRetry)
  })

  // The card adds Dismiss to every system entry, so Fix profile · Retry · Dismiss is these two.
  it("offers Fix profile beside Retry on a close entry whose model can't call tools", () => {
    const actions = actionsFor(toCloseFailureMeta(CLOSE_TOOLS_OFF, undefined))
    expect(actions.fixAction?.label).toBe('Fix profile')
    expect(actions.onRetry).toBe(onRetry)

    act(() => actions.fixAction?.onPress())

    expect(router.push).toHaveBeenCalledWith('/settings?tab=profiles&slot=lore-mgmt')
  })

  it("reads Fix story override on the can't-call-tools entry when the story overrides lore-mgmt", () => {
    const actions = actionsFor(toCloseFailureMeta(CLOSE_TOOLS_OFF, undefined), 'story_1', {
      'lore-mgmt': { providerId: 'prov_local', modelId: 'qwen3-32b' },
    })
    expect(actions.fixAction?.label).toBe('Fix story override')

    act(() => actions.fixAction?.onPress())

    expect(surface.navigate).toHaveBeenCalledWith(
      '/story-settings/story_1?tab=models&slot=lore-mgmt',
    )
    expect(router.push).not.toHaveBeenCalled()
  })

  it('offers Fix profile beside Retry on a close entry whose rejection hinted at tool calling', () => {
    const actions = actionsFor(toCloseFailureMeta(CLOSE_HINTED, undefined))
    expect(actions.fixAction?.label).toBe('Fix profile')
    expect(actions.onRetry).toBe(onRetry)
  })

  it('offers Set window beside Retry on a close window entry', () => {
    const actions = actionsFor(toCloseFailureMeta(CLOSE_OVERFLOW, undefined))
    expect(actions.fixAction?.label).toBe(t('reader:systemEntry.setWindow'))
    expect(actions.onRetry).toBe(onRetry)
  })

  it('offers no fix action for an embedder failure with no story resolved', () => {
    expect(actionsFor({ kind: 'embedder' }, null).fixAction).toBeUndefined()
  })

  it('threads the story through so an override failure can offer its own fix', () => {
    expect(
      actionsFor({ kind: 'config-resolver', failure: 'override-provider-missing' }).fixAction
        ?.label,
    ).toBe(t('reader:systemEntry.fixOverride'))
    expect(
      actionsFor({ kind: 'config-resolver', failure: 'override-provider-missing' }, null).fixAction,
    ).toBeUndefined()
  })

  it('pushes the config fix to App Settings while a run on the story is in flight', () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() =>
      useSystemEntryActions(
        { kind: 'config-resolver', failure: 'profile-missing' },
        onRetry,
        'story_1',
        {},
      ),
    )
    act(() => result.current.fixAction?.onPress())
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/settings?tab=profiles&slot=narrative')
  })

  it.each(['max-output', 'unknown'])(
    'offers Fix profile beside Retry for a cut-off with cause %s',
    (cause) => {
      const actions = actionsFor({ kind: 'reply-cut-off', failure: cause })
      expect(actions.fixAction?.label).toBe('Fix profile')
      expect(actions.onRetry).toBe(onRetry)
    },
  )

  it('offers Set window beside Retry for a cut-off at the window', () => {
    const actions = actionsFor({ kind: 'reply-cut-off', failure: 'window' })
    expect(actions.fixAction?.label).toBe(t('reader:systemEntry.setWindow'))
    expect(actions.onRetry).toBe(onRetry)
  })

  it("keeps a cut pass's Fix profile beside its Retry", () => {
    const actions = actionsFor({ kind: 'reply-cut-off', failure: 'max-output', pass: 'failed' })
    expect(actions.fixAction?.label).toBe('Fix profile')
    expect(actions.onRetry).toBe(onRetry)
  })

  it("pushes a cut-off's Fix profile to App Settings while a run on the story is in flight", () => {
    generationStore.startRun(inFlightRun('story_1'))
    const { result } = renderHook(() =>
      useSystemEntryActions({ kind: 'reply-cut-off', failure: 'unknown' }, onRetry, 'story_1', {}),
    )
    act(() => result.current.fixAction?.onPress())
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/settings?tab=profiles&slot=narrative')
  })

  // generation-pipeline.md → Cut-off replies → Whose setting it was: every Fix profile follows the
  // story's override for the entry's slot as it stands now.
  describe('when the story overrides the slot', () => {
    const MODEL = { providerId: 'prov_local', modelId: 'qwen3-32b' }

    it.each([
      [
        "a turn's cut-off",
        toSystemFailureMeta(TURN_CUT, undefined),
        { narrative: MODEL },
        '/story-settings/story_1?tab=models&slot=narrative',
      ],
      [
        "a pass's cut-off",
        toPassFailureMeta({ held: false, error: PASS_CUT }, undefined),
        { classifier: MODEL },
        '/story-settings/story_1?tab=models&slot=classifier',
      ],
      [
        "a close's cut-off",
        toCloseFailureMeta(CLOSE_CUT, undefined),
        { 'lore-mgmt': MODEL },
        '/story-settings/story_1?tab=models&slot=lore-mgmt',
      ],
      [
        "a close's tool-calling hint",
        toCloseFailureMeta(CLOSE_HINTED, undefined),
        { 'lore-mgmt': MODEL },
        '/story-settings/story_1?tab=models&slot=lore-mgmt',
      ],
    ] as const)('offers Fix story override on %s', (_label, failure, models, href) => {
      const actions = actionsFor(failure, 'story_1', models)
      expect(actions.fixAction?.label).toBe('Fix story override')
      expect(actions.onRetry).toBe(onRetry)
      act(() => actions.fixAction?.onPress())
      expect(surface.navigate).toHaveBeenCalledWith(href)
    })

    it("stays Fix profile when only another slot's override exists", () => {
      const pass = toPassFailureMeta({ held: false, error: PASS_CUT }, undefined)
      expect(actionsFor(pass, 'story_1', { narrative: MODEL }).fixAction?.label).toBe('Fix profile')
      const close = toCloseFailureMeta(CLOSE_CUT, undefined)
      expect(actionsFor(close, 'story_1', { classifier: MODEL }).fixAction?.label).toBe(
        'Fix profile',
      )
    })

    // The entry's copy keeps whose setting it was; the action goes where the setting lives now.
    it('routes to an override added after the failure, and away from one removed since', () => {
      const fromProfile = toSystemFailureMeta(TURN_CUT, undefined)
      expect(actionsFor(fromProfile, 'story_1', { narrative: MODEL }).fixAction?.label).toBe(
        'Fix story override',
      )
      const fromOverride = toSystemFailureMeta({ ...TURN_CUT, fromOverride: true }, undefined)
      expect(actionsFor(fromOverride, 'story_1', {}).fixAction?.label).toBe('Fix profile')
    })

    it("routes a resolver failure's Fix profile by the target it named, not the entry", () => {
      const classifierOnTurn = toSystemFailureMeta(
        {
          kind: 'config-resolver',
          failure: 'profile-missing',
          target: 'classifier',
          phaseName: 'piggyback-fallback-classifier',
        },
        undefined,
      )
      expect(actionsFor(classifierOnTurn, 'story_1', { classifier: MODEL }).fixAction?.label).toBe(
        'Fix story override',
      )
      expect(actionsFor(classifierOnTurn, 'story_1', { narrative: MODEL }).fixAction?.label).toBe(
        'Fix profile',
      )
    })

    it('routes an entry written before the target by its pass, close or narrative', () => {
      const legacy = { kind: 'config-resolver', failure: 'profile-missing' }
      expect(actionsFor(legacy, 'story_1', { narrative: MODEL }).fixAction?.label).toBe(
        'Fix story override',
      )
      expect(
        actionsFor({ ...legacy, close: 'failed' }, 'story_1', { 'lore-mgmt': MODEL }).fixAction
          ?.label,
      ).toBe('Fix story override')
    })

    // The window's remedy names a model, not whose settings the call ran on.
    it('offers Set window, never Fix story override, for a window cut-off under an override', async () => {
      await storeModelChain()
      const legacy = actionsFor({ kind: 'reply-cut-off', failure: 'window' }, 'story_1', {
        narrative: MODEL,
      })
      expect(legacy.fixAction?.label).toBe(t('reader:systemEntry.setWindow'))
      act(() => legacy.fixAction?.onPress())
      expect(router.push).toHaveBeenLastCalledWith(
        '/settings?tab=providers&providerId=prov_local&modelId=qwen3-32b&edit=window',
      )
      const persisted = actionsFor(
        {
          kind: 'reply-cut-off',
          failure: 'window',
          modelRef: { providerId: 'prov_local', modelId: 'llama3.1:70b' },
        },
        'story_1',
        { narrative: MODEL },
      )
      act(() => persisted.fixAction?.onPress())
      expect(router.push).toHaveBeenLastCalledWith(
        '/settings?tab=providers&providerId=prov_local&modelId=llama3.1%3A70b&edit=window',
      )
      expect(surface.navigate).not.toHaveBeenCalled()
    })
  })

  // reader-composer.md → Transient pipeline failures: `Set window` opens the failing model's window
  // editor, from the model the entry persisted, else its slot's model as it stands at the press.
  describe('Set window', () => {
    const SET_WINDOW = t('reader:systemEntry.setWindow')
    const LLAMA = { modelId: 'llama3.1:70b' } as const
    const windowHref = (encodedModelId: string) =>
      `/settings?tab=providers&providerId=prov_local&modelId=${encodedModelId}&edit=window`

    beforeEach(async () => {
      await storeModelChain()
    })

    it.each([
      [
        "a turn's window entry",
        toSystemFailureMeta({ ...CLOSE_OVERFLOW, target: 'narrative' }, undefined),
      ],
      [
        "a pass's window entry",
        toPassFailureMeta(
          { held: false, error: { ...CLOSE_OVERFLOW, target: 'classifier' } },
          undefined,
        ),
      ],
      ["a close's window entry", toCloseFailureMeta(CLOSE_OVERFLOW, undefined)],
      [
        "a turn's window cut",
        toSystemFailureMeta({ ...TURN_CUT, ...LLAMA, cause: 'window', window: 65_536 }, undefined),
      ],
      [
        "a pass's window cut",
        toPassFailureMeta(
          { held: false, error: { ...PASS_CUT, ...LLAMA, cause: 'window', window: 65_536 } },
          undefined,
        ),
      ],
      [
        "a close's window cut",
        toCloseFailureMeta({ ...CLOSE_CUT, ...LLAMA, cause: 'window', window: 65_536 }, undefined),
      ],
    ] as const)(
      'offers Set window beside Retry on %s, to the model it names',
      (_label, failure) => {
        const actions = actionsFor(failure)
        expect(actions.fixAction?.label).toBe(SET_WINDOW)
        expect(actions.onRetry).toBe(onRetry)
        act(() => actions.fixAction?.onPress())
        expect(router.push).toHaveBeenCalledTimes(1)
        expect(router.push).toHaveBeenCalledWith(windowHref('llama3.1%3A70b'))
      },
    )

    it('keeps Fix profile on a max-output cut, though it names its model', () => {
      const failure = toSystemFailureMeta(TURN_CUT, undefined)
      expect(failure.modelRef).toEqual({ providerId: 'prov_local', modelId: 'qwen3-32b' })
      expect(actionsFor(failure).fixAction?.label).toBe('Fix profile')
    })

    it.each([
      [
        'a turn entry',
        { kind: 'context-window', failure: 'check', target: 'narrative' },
        'seed%2Fnarrative',
      ],
      [
        'a pass entry',
        { kind: 'context-window', failure: 'provider', target: 'classifier', pass: 'failed' },
        'seed%2Fclassifier',
      ],
      [
        'a close entry that named no target',
        { kind: 'reply-cut-off', failure: 'window', close: 'failed' },
        'seed%2Flore',
      ],
    ] as const)("pushes the slot's current model for %s written without one", (_l, failure, id) => {
      const actions = actionsFor(failure)
      act(() => actions.fixAction?.onPress())
      expect(router.push).toHaveBeenCalledWith(windowHref(id))
    })

    it("follows the story's override of the slot", () => {
      const actions = actionsFor(
        { kind: 'context-window', failure: 'check', target: 'narrative' },
        'story_1',
        { narrative: { providerId: 'prov_local', modelId: 'story/override' } },
      )
      expect(actions.fixAction?.label).toBe(SET_WINDOW)
      act(() => actions.fixAction?.onPress())
      expect(router.push).toHaveBeenCalledWith(windowHref('story%2Foverride'))
      expect(surface.navigate).not.toHaveBeenCalled()
    })

    it('opens the Providers tab when the slot resolves to nothing', () => {
      appSettingsStore.__reset()
      const failure = { kind: 'context-window', failure: 'check', target: 'narrative' }
      const actions = actionsFor(failure)
      act(() => actions.fixAction?.onPress())
      expect(router.push).toHaveBeenCalledWith('/settings?tab=providers')
    })

    // The slot's model as it stands when pressed, not when the entry rendered.
    it('reads the slot at the press', async () => {
      appSettingsStore.__reset()
      const actions = actionsFor({ kind: 'context-window', failure: 'check', target: 'narrative' })
      await storeModelChain()
      act(() => actions.fixAction?.onPress())
      expect(router.push).toHaveBeenCalledWith(windowHref('seed%2Fnarrative'))
    })

    it('pushes with no story-leave guard while a run on the story is in flight', () => {
      generationStore.startRun(inFlightRun('story_1'))
      const actions = actionsFor(toCloseFailureMeta(CLOSE_OVERFLOW, undefined))
      act(() => actions.fixAction?.onPress())
      expect(router.push).toHaveBeenCalledTimes(1)
      expect(router.push).toHaveBeenCalledWith(windowHref('llama3.1%3A70b'))
    })

    // The reader awaits the press across the document's bridge, where a rejection lands unlogged
    // (reader-document.md → Bridge contract).
    describe('a press that fails', () => {
      afterEach(() => {
        vi.restoreAllMocks()
      })

      function refusePush() {
        router.push.mockImplementation(() => {
          throw new Error('navigation refused')
        })
      }

      it('settles a push that throws, logging it with a toast', async () => {
        const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
        const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
        refusePush()
        const actions = actionsFor(toCloseFailureMeta(CLOSE_OVERFLOW, undefined))

        await expect((async () => actions.fixAction?.onPress())()).resolves.toBeUndefined()

        expect(router.push).toHaveBeenCalledTimes(1)
        expect(toasted).toHaveBeenCalledExactlyOnceWith(t('reader:systemEntry.setWindowFailed'))
        expect(logged).toHaveBeenCalledExactlyOnceWith('reader.set_window_failed', {
          storyId: 'story_1',
          error: 'navigation refused',
        })
      })

      // The reader runs the press inside its edit guard, which may run it after a Save or Discard.
      it('settles a push that throws when a guard runs the press later', () => {
        const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
        const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
        refusePush()
        const actions = actionsFor(toCloseFailureMeta(CLOSE_OVERFLOW, undefined))
        let held: () => void = () => {
          throw new Error('The guard holds no press')
        }
        const guard = (proceed: () => void) => {
          held = proceed
        }
        guard(() => actions.fixAction?.onPress())
        expect(router.push).not.toHaveBeenCalled()

        expect(() => held()).not.toThrow()

        expect(toasted).toHaveBeenCalledExactlyOnceWith(t('reader:systemEntry.setWindowFailed'))
        expect(logged).toHaveBeenCalledExactlyOnceWith('reader.set_window_failed', {
          storyId: 'story_1',
          error: 'navigation refused',
        })
      })

      // encodeURIComponent throws on a lone UTF-16 surrogate.
      it('settles a model id its link cannot encode, pushing nothing', () => {
        const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
        const toasted = vi.spyOn(toast, 'error').mockReturnValue('')
        const actions = actionsFor({
          kind: 'context-window',
          failure: 'check',
          target: 'narrative',
          modelRef: { providerId: 'prov_local', modelId: '\ud800' },
        })

        expect(() => actions.fixAction?.onPress()).not.toThrow()

        expect(router.push).not.toHaveBeenCalled()
        expect(toasted).toHaveBeenCalledExactlyOnceWith(t('reader:systemEntry.setWindowFailed'))
        expect(logged).toHaveBeenCalledExactlyOnceWith('reader.set_window_failed', {
          storyId: 'story_1',
          error: 'URI malformed',
        })
      })
    })
  })
})

// reader-composer.md → Transient pipeline failures.
describe('window and capability-hint entries', () => {
  const onRetry = () => {}
  const SUBMISSION = { content: 'I open the door', composerMode: 'do' }
  const LLAMACPP_MESSAGE =
    'request (71834 tokens) exceeds the available context size (65536 tokens), try increasing it'

  const TURN_WINDOW = {
    kind: 'context-window',
    target: 'narrative',
    detectedBy: 'check',
    estimate: 71_234,
    window: 65_536,
    windowSource: 'configured',
    providerId: 'prov_local',
    modelId: 'llama3.1:70b',
  } satisfies PipelineError

  const PASS_OVERFLOW = {
    kind: 'context-window',
    target: 'classifier',
    detectedBy: 'provider',
    estimate: 71_234,
    window: null,
    windowSource: 'unknown',
    providerId: 'prov_local',
    modelId: 'llama3.1:70b',
    detail: LLAMACPP_MESSAGE,
  } satisfies PipelineError

  const TURN_HINTED = {
    kind: 'provider',
    reason: 'network',
    detail: "400: 'thinking' is not supported for this model",
    possibleCapabilityMismatch: { capability: 'reasoning', matched: 'thinking' },
    fromOverride: false,
  } satisfies PipelineError

  const PASS_HINTED = {
    kind: 'provider',
    reason: 'unknown',
    detail: 'Bad Request: json_schema is not supported',
    possibleCapabilityMismatch: { capability: 'structuredOutput', matched: 'json_schema' },
    fromOverride: false,
  } satisfies PipelineError

  const TURN_WINDOW_COPY =
    "This prompt is about 71,300 tokens; llama3.1:70b's context window is 65,536 (set by you). Nothing was sent. Shorten the prompt in Story Settings (memory budgets, history buffer), raise the window if the model allows more, or switch to a model with a larger one."
  const PASS_OVERFLOW_COPY = `Memory update failed, so your turn didn't start. The provider rejected the update's prompt; its message suggests it exceeded the model's context window: “${LLAMACPP_MESSAGE}”. Our estimate: about 71,300 tokens. Raise the window if the model allows more, or switch the classifier to a model with a larger one.`
  const TURN_REASONING_HINT =
    "The provider rejected the request. Its message mentions `thinking`. That can mean this model doesn't support reasoning: check the profile's reasoning setting and the model's 🧠 badge. The provider may also have rejected the request for another reason."
  const PASS_STRUCTURED_HINT =
    "Memory update failed, so your turn didn't start. The provider rejected the update's request. Its message mentions `json_schema`. That can mean this model doesn't support structured output: check the profile's structured-output setting and the model's badge. The provider may also have rejected the request for another reason."

  function actionsFor(failure: SystemFailureMeta, models: StorySettings['models'] = {}) {
    return renderHook(() => useSystemEntryActions(failure, onRetry, 'story_1', models)).result
      .current
  }

  describe('describeTurnFailure', () => {
    it("gives a refused prompt the window copy and keeps the window's diagnostic line", () => {
      expect(describeTurnFailure(TURN_WINDOW)).toEqual({
        content: TURN_WINDOW_COPY,
        detail: describeContextWindow(TURN_WINDOW),
      })
    })

    it('gives a rejection naming a capability the hedged hint, keeping its reason and detail', () => {
      expect(describeTurnFailure(TURN_HINTED)).toEqual({
        content: TURN_REASONING_HINT,
        detail: "network: 400: 'thinking' is not supported for this model",
      })
    })
  })

  describe('describePassFailure', () => {
    it("gives a pass prompt the provider rejected the pass's window copy", () => {
      expect(describePassFailure({ held: false, error: PASS_OVERFLOW })).toEqual({
        content: PASS_OVERFLOW_COPY,
        detail: describeContextWindow(PASS_OVERFLOW),
      })
    })

    it("gives a pass rejection naming a capability the pass's hedged hint", () => {
      expect(describePassFailure({ held: false, error: PASS_HINTED })).toEqual({
        content: PASS_STRUCTURED_HINT,
        detail: 'unknown: Bad Request: json_schema is not supported',
      })
    })
  })

  describe('the persisted fix tag', () => {
    it('stores how a window failure was detected, its diagnostic line and the held text', () => {
      const meta = toSystemFailureMeta(TURN_WINDOW, SUBMISSION)
      expect(meta).toEqual({
        kind: 'context-window',
        failure: 'check',
        detail: describeContextWindow(TURN_WINDOW),
        target: 'narrative',
        modelRef: { providerId: 'prov_local', modelId: 'llama3.1:70b' },
        submission: SUBMISSION,
      })
      const parsed = entryMetadataSchema.parse({
        sceneEntities: [],
        currentLocationId: null,
        worldTime: 0,
        systemFailure: meta,
      })
      expect(parsed.systemFailure).toEqual(meta)
    })

    it("stores a pass overflow's detection beside the failed marker", () => {
      expect(toPassFailureMeta({ held: false, error: PASS_OVERFLOW }, undefined)).toEqual({
        kind: 'context-window',
        failure: 'provider',
        detail: describeContextWindow(PASS_OVERFLOW),
        target: 'classifier',
        modelRef: { providerId: 'prov_local', modelId: 'llama3.1:70b' },
        pass: 'failed',
      })
    })

    it("stores a provider hint's capability", () => {
      expect(toSystemFailureMeta(TURN_HINTED, undefined)).toEqual({
        kind: 'provider',
        failure: 'reasoning',
        detail: "network: 400: 'thinking' is not supported for this model",
      })
      expect(toPassFailureMeta({ held: false, error: PASS_HINTED }, undefined)).toEqual({
        kind: 'provider',
        failure: 'structuredOutput',
        detail: 'unknown: Bad Request: json_schema is not supported',
        pass: 'failed',
      })
    })

    it('stores no tag for a provider failure without a hint', () => {
      expect(
        toSystemFailureMeta({ kind: 'provider', reason: 'auth', detail: '401' }, undefined),
      ).toEqual({ kind: 'provider', detail: 'auth: 401' })
    })
  })

  describe('useSystemEntryActions', () => {
    // Fed through the meta builders, so the tag written and the tag read must agree.
    it('offers Fix profile beside Retry on a turn entry whose rejection hinted at a capability', () => {
      const actions = actionsFor(toSystemFailureMeta(TURN_HINTED, SUBMISSION))
      expect(actions.fixAction?.label).toBe('Fix profile')
      expect(actions.onRetry).toBe(onRetry)
    })

    it('offers Fix profile beside Retry on a failed pass entry whose rejection hinted at a capability', () => {
      const actions = actionsFor(toPassFailureMeta({ held: false, error: PASS_HINTED }, undefined))
      expect(actions.fixAction?.label).toBe('Fix profile')
      expect(actions.onRetry).toBe(onRetry)
    })

    it("pushes a hint's Fix profile straight to App Settings", () => {
      const { result } = renderHook(() =>
        useSystemEntryActions(toSystemFailureMeta(TURN_HINTED, undefined), onRetry, 'story_1', {}),
      )
      act(() => result.current.fixAction?.onPress())
      expect(router.push).toHaveBeenCalledTimes(1)
      expect(router.push).toHaveBeenCalledWith('/settings?tab=profiles&slot=narrative')
    })

    it('offers Set window beside Retry on a window entry, turn or pass', () => {
      const turn = actionsFor(toSystemFailureMeta(TURN_WINDOW, SUBMISSION))
      expect(turn.fixAction?.label).toBe(t('reader:systemEntry.setWindow'))
      expect(turn.onRetry).toBe(onRetry)
      const pass = actionsFor(toPassFailureMeta({ held: false, error: PASS_OVERFLOW }, undefined))
      expect(pass.fixAction?.label).toBe(t('reader:systemEntry.setWindow'))
      expect(pass.onRetry).toBe(onRetry)
    })

    it('offers no fix action for a provider entry whose tag is no capability', () => {
      expect(
        actionsFor({ kind: 'provider', failure: 'from-a-newer-build' }).fixAction,
      ).toBeUndefined()
    })

    it('offers Fix story override on a hinted turn or pass entry when the story overrides its slot', () => {
      const model = { providerId: 'prov_local', modelId: 'qwen3-32b' }
      expect(
        actionsFor(toSystemFailureMeta(TURN_HINTED, SUBMISSION), { narrative: model }).fixAction
          ?.label,
      ).toBe('Fix story override')
      expect(
        actionsFor(toPassFailureMeta({ held: false, error: PASS_HINTED }, undefined), {
          classifier: model,
        }).fixAction?.label,
      ).toBe('Fix story override')
    })
  })

  // generation-pipeline.md → Fatal error categories: under the story's override the hint names the
  // override's setting, on each entry that words one.
  describe("a hint from a call on the story's override", () => {
    const OVERRIDE_REASONING =
      "check this story's override's reasoning setting and the model's 🧠 badge"
    const OVERRIDE_STRUCTURED =
      "check this story's override's structured-output setting and the model's badge"

    it("names the override's setting on the turn, pass and close entries", () => {
      expect(describeTurnFailure({ ...TURN_HINTED, fromOverride: true }).content).toContain(
        OVERRIDE_REASONING,
      )
      expect(
        describePassFailure({ held: false, error: { ...PASS_HINTED, fromOverride: true } }).content,
      ).toContain(OVERRIDE_STRUCTURED)
      expect(describeCloseFailure({ ...PASS_HINTED, fromOverride: true }).content).toContain(
        OVERRIDE_STRUCTURED,
      )
    })

    it("names the profile's setting when the call ran on the profile", () => {
      expect(describeTurnFailure({ ...TURN_HINTED, fromOverride: false }).content).toBe(
        TURN_REASONING_HINT,
      )
      expect(describeTurnFailure(TURN_HINTED).content).toBe(TURN_REASONING_HINT)
    })
  })
})

// reader-composer.md → Error surface: a profile with no model selected offers Fix profile.
describe('a profile with no model selected', () => {
  const unset = (
    target: 'narrative' | 'classifier' | 'lore-mgmt',
    phaseName: string,
  ): PipelineError => ({
    kind: 'config-resolver',
    failure: 'no-model-selected',
    target,
    phaseName,
  })

  const fixOf = (meta: SystemFailureMeta) =>
    renderHook(() => useSystemEntryActions(meta, () => {}, 'story_1', {})).result.current.fixAction

  it("words a turn's entry and offers Fix profile, which opens App Settings", () => {
    const error = unset('narrative', 'narrative')
    expect(describeTurnFailure(error).content).toBe(
      "The narrative agent's profile has no model selected.",
    )
    const fix = fixOf(toSystemFailureMeta(error, undefined))
    expect(fix?.label).toBe('Fix profile')
    act(() => fix?.onPress())
    expect(router.push).toHaveBeenCalledWith('/settings?tab=profiles&slot=narrative')
  })

  it("words a pass's entry in the classifier's terms and offers Fix profile", () => {
    const refusal = { held: false, error: unset('classifier', 'classify') } as const
    expect(describePassFailure(refusal).content).toBe(
      "Memory update failed: the classifier agent's profile has no model selected.",
    )
    expect(fixOf(toPassFailureMeta(refusal, undefined))?.label).toBe('Fix profile')
  })

  it("words a close's entry in the lore management agent's terms and offers Fix profile", () => {
    const error = unset('lore-mgmt', 'metadata')
    expect(describeCloseFailure(error).content).toBe(
      "Chapter close failed: the lore management agent's profile has no model selected.",
    )
    expect(fixOf(toCloseFailureMeta(error, undefined))?.label).toBe('Fix profile')
  })
})
