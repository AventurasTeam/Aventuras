// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { SummaryRegenResult } from '@/lib/actions'
import type { ResolveFailureKind } from '@/lib/ai'
import { logger } from '@/lib/diagnostics'
import type { BlockedBy, ConfigResolverError } from '@/lib/pipeline'
import { toast } from '@/lib/toast'

import { FAILED_PROVIDER_ID, FAILURE_REASONS } from './__tests__/failure-reasons'
import { schemaMissDetail } from './__tests__/schema-miss'
import { runSummaryRegen, summaryRegenNotice, type SummaryRegenNotice } from './run-summary-regen'

// The run-blocker table's module also holds a hook on expo-router, which the unit project can't load.
vi.mock('expo-router', () => ({ useRouter: () => ({}) }))
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => () => {} }))

const actions = vi.hoisted(() => ({ start: vi.fn() }))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  startChapterSummaryRegen: actions.start,
}))

const FAILED = "Couldn't regenerate chapter 2's summary."
const START_FAILED = "Couldn't start the summary regeneration."
const BUSY = 'Unavailable while generating.'
const HELD = "A re-run couldn't be undone. Restart the app to restore its chapter's close."

const RESOLVER_LINE: Record<ResolveFailureKind, string> = {
  'no-profile-assigned':
    'Summary regeneration failed: the lore management agent has no profile assigned.',
  'profile-missing':
    "Summary regeneration failed: the lore management agent's assigned profile is missing.",
  'no-model-selected':
    "Summary regeneration failed: the lore management agent's profile has no model selected.",
  'provider-missing':
    "Summary regeneration failed: the lore management model's provider is missing.",
  'override-provider-missing':
    "Summary regeneration failed: this story's lore management model override names a provider that no longer exists.",
}

const PROVIDER_PAGE = [
  '503 Service Unavailable: the model is overloaded, try again in 20 seconds',
  '<html>',
  '  <body>upstream connect error or disconnect/reset before headers</body>',
  '</html>',
].join('\n')

function resolverError(failure: ResolveFailureKind): ConfigResolverError {
  return { kind: 'config-resolver', target: 'lore-mgmt', phaseName: 'chapter-metadata', failure }
}

const TOOLS_OFF: ConfigResolverError = {
  kind: 'config-resolver',
  target: 'lore-mgmt',
  phaseName: 'chapter-metadata',
  failure: 'tool-calling-off',
  modelId: 'gemma-4-26b',
}

const providerFailure = (detail: string): SummaryRegenResult => ({
  outcome: 'failed',
  error: { kind: 'provider', reason: 'network', detail },
})

const SCHEMA_MISS = await schemaMissDetail()

type Row = [string, SummaryRegenResult, SummaryRegenNotice['severity'], string]

const ENDS: Row[] = [
  ['updated', { outcome: 'updated' }, 'success', 'Chapter 2 summary regenerated.'],
  ['unchanged', { outcome: 'unchanged' }, 'info', 'Chapter 2 summary unchanged.'],
  [
    'cancelled',
    { outcome: 'aborted' },
    'info',
    'Summary regeneration cancelled. Chapter 2 is as it was.',
  ],
  [
    'failed, with its reason',
    providerFailure('socket hang up'),
    'warning',
    "Couldn't regenerate chapter 2's summary (socket hang up).",
  ],
  [
    'failed on a many-line provider body, with its first line alone',
    providerFailure(PROVIDER_PAGE),
    'warning',
    "Couldn't regenerate chapter 2's summary (503 Service Unavailable: the model is overloaded, try again in 20 seconds).",
  ],
  ['failed with an empty reason', providerFailure(''), 'warning', FAILED],
  ['failed with a blank first line', providerFailure('  \n<html>'), 'warning', FAILED],
  [
    'failed on a reply that missed the schema',
    { outcome: 'failed', error: { kind: 'phase-logic', detail: SCHEMA_MISS } },
    'warning',
    "Couldn't regenerate chapter 2's summary (the reply doesn't fit its schema: summary: expected string, received undefined; theme: expected string, received undefined; keywords: expected array, received undefined).",
  ],
  [
    'failed with punctuation for a first line, above a line of words',
    providerFailure('---\nthe model is overloaded'),
    'warning',
    FAILED,
  ],
  [
    'failed with a reason in Japanese',
    providerFailure('モデルが混み合っています'),
    'warning',
    "Couldn't regenerate chapter 2's summary (モデルが混み合っています).",
  ],
  [
    'failed with a bare status code',
    providerFailure('503'),
    'warning',
    "Couldn't regenerate chapter 2's summary (503).",
  ],
  // No phase of the run asks for tool calling, so it has no line of its own.
  ['failed as tool-calling-off', { outcome: 'failed', error: TOOLS_OFF }, 'warning', FAILED],
]

const REFUSALS: [BlockedBy, string][] = [
  ['story-busy', BUSY],
  ['per-turn', BUSY],
  ['periodic-classifier', BUSY],
  ['chapter-close', BUSY],
  ['chapter-summary-regen', BUSY],
  ['suggestion-refresh', BUSY],
  ['rerun-held', HELD],
  ['branch-not-open', START_FAILED],
  ['reversal', START_FAILED],
]

describe('summaryRegenNotice', () => {
  it.each(ENDS)('speaks for a run that %s', (_name, result, severity, message) => {
    expect(summaryRegenNotice(result, 2)).toStrictEqual({ severity, message })
  })

  it.each(FAILURE_REASONS)('gives the reason for %s', (_name, error, reason) => {
    expect(summaryRegenNotice({ outcome: 'failed', error }, 2)).toStrictEqual({
      severity: 'warning',
      message: reason === null ? FAILED : `Couldn't regenerate chapter 2's summary (${reason}).`,
    })
  })

  it('names no provider by its id, whatever failed', () => {
    for (const [, error] of FAILURE_REASONS)
      expect(summaryRegenNotice({ outcome: 'failed', error }, 2).message).not.toContain(
        FAILED_PROVIDER_ID,
      )
  })

  it.each(Object.entries(RESOLVER_LINE) as [ResolveFailureKind, string][])(
    'names the lore management issue for %s: an error before the run, a warning during it',
    (failure, message) => {
      const error = resolverError(failure)
      expect(summaryRegenNotice({ outcome: 'preflight-failed', error }, 2)).toStrictEqual({
        severity: 'error',
        message,
      })
      expect(summaryRegenNotice({ outcome: 'failed', error }, 2)).toStrictEqual({
        severity: 'warning',
        message,
      })
    },
  )

  it.each(REFUSALS)('gives a start refused by %s its remedy', (blockedBy, message) => {
    expect(summaryRegenNotice({ outcome: 'rejected', blockedBy }, 2)).toStrictEqual({
      severity: 'error',
      message,
    })
  })
})

const SEVERITIES = ['success', 'info', 'warning', 'error'] as const

// Every argument of every toast, so an action on one would show.
const shown = () =>
  SEVERITIES.flatMap((severity) =>
    vi.mocked(toast[severity]).mock.calls.map((args) => [severity, ...args]),
  )

const run = () => runSummaryRegen({ branchId: 'br_1', chapterId: 'chap_2', chapterNumber: 2 })

describe('runSummaryRegen', () => {
  let logWarn: MockInstance<typeof logger.warn>
  let logError: MockInstance<typeof logger.error>

  beforeEach(() => {
    actions.start.mockReset()
    for (const severity of SEVERITIES) vi.spyOn(toast, severity).mockReturnValue('')
    logWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    logError = vi.spyOn(logger, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts the chapter over the app database', async () => {
    actions.start.mockResolvedValue({ outcome: 'updated' })
    await run()
    expect(actions.start).toHaveBeenCalledExactlyOnceWith('br_1', 'chap_2', {
      db: expect.anything(),
      runInTransaction: expect.any(Function),
    })
  })

  it.each(ENDS)(
    'toasts a run that %s once, with no action and no log',
    async (_name, result, severity, message) => {
      actions.start.mockResolvedValue(result)
      await run()
      expect(shown()).toEqual([[severity, message]])
      expect(logWarn).not.toHaveBeenCalled()
      expect(logError).not.toHaveBeenCalled()
    },
  )

  it.each<[string, SummaryRegenResult, string, string]>([
    ['a refusal', { outcome: 'rejected', blockedBy: 'story-busy' }, 'story-busy', BUSY],
    [
      'a failed pre-flight',
      { outcome: 'preflight-failed', error: resolverError('no-model-selected') },
      'no-model-selected',
      RESOLVER_LINE['no-model-selected'],
    ],
  ])('toasts %s and logs its code', async (_name, result, code, message) => {
    actions.start.mockResolvedValue(result)
    await run()
    expect(shown()).toEqual([['error', message]])
    expect(logWarn).toHaveBeenCalledExactlyOnceWith('app.summary_regen_start_refused', {
      branchId: 'br_1',
      chapterId: 'chap_2',
      code,
    })
    expect(logError).not.toHaveBeenCalled()
  })

  it('logs a start that throws once, toasts that it failed, and never rejects', async () => {
    actions.start.mockRejectedValue(new Error('SQLITE_FULL'))
    await expect(run()).resolves.toBeUndefined()
    expect(logError).toHaveBeenCalledExactlyOnceWith('app.summary_regen_start_threw', {
      branchId: 'br_1',
      chapterId: 'chap_2',
      error: 'SQLITE_FULL',
    })
    expect(logWarn).not.toHaveBeenCalled()
    expect(shown()).toEqual([['error', START_FAILED]])
  })
})
