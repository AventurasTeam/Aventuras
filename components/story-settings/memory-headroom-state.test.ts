import { describe, expect, it } from 'vitest'

import { modelConfigOf, resolveModel, type ResolveModelConfig } from '@/lib/ai'
import {
  STORY_SETTINGS_DEFAULTS,
  type ModelProfile,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import type { NarrativeBaseline } from '@/lib/pipeline'
import type { RowCost, RowCosts } from '@/lib/retrieval'

import {
  budgetRowsWarnings,
  headroomWindowOf,
  memoryHeadroomState,
  type HeadroomWindow,
  type MemoryHeadroomInput,
} from './memory-headroom-state'

// ── The window ────────────────────────────────────────────────────────────

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'm-detected', capabilities: { contextWindow: 65_536 } },
    { id: 'm-both', capabilities: { contextWindow: 65_536 } },
  ],
  contextWindowOverrides: { 'm-both': 16_384 },
}

const PROFILE: ModelProfile = { id: 'prof_narrative', kind: 'narrative', name: 'Narrative' }

const profileOn = (modelId: string): ModelProfile => ({
  ...PROFILE,
  modelRef: { providerId: 'prov_local', modelId },
})

const chainOn = (modelId: string) => ({
  providers: [LOCAL],
  profiles: [profileOn(modelId)],
  assignments: {},
})

const overriddenBy = (providerId: string, modelId: string): StorySettings => ({
  ...STORY_SETTINGS_DEFAULTS,
  models: { narrative: { providerId, modelId } },
})

describe('headroomWindowOf', () => {
  it.each([
    ['the detected figure', 'm-detected', 65_536],
    ['the configured figure over the detected one', 'm-both', 16_384],
  ])('reads %s', (_what, modelId, tokens) => {
    expect(headroomWindowOf(chainOn(modelId))).toEqual({ status: 'known', tokens })
  })

  it('names the model whose window nobody knows', () => {
    expect(headroomWindowOf(chainOn('m-unlisted'))).toEqual({
      status: 'unknown',
      providerId: 'prov_local',
      modelId: 'm-unlisted',
    })
  })

  it("takes the story's stored override, else the narrative profile", () => {
    const app = chainOn('m-detected')
    expect(headroomWindowOf(modelConfigOf(app, overriddenBy('prov_local', 'm-both')))).toEqual({
      status: 'known',
      tokens: 16_384,
    })
    expect(headroomWindowOf(modelConfigOf(app, STORY_SETTINGS_DEFAULTS))).toEqual({
      status: 'known',
      tokens: 65_536,
    })
  })

  // Every failure the narrative target can resolve to.
  const FAILURES: readonly [string, ResolveModelConfig][] = [
    ['no-profile-assigned', { ...chainOn('m-both'), profiles: [] }],
    ['no-model-selected', { ...chainOn('m-both'), profiles: [PROFILE] }],
    ['provider-missing', { ...chainOn('m-both'), providers: [] }],
    [
      'override-provider-missing',
      modelConfigOf(chainOn('m-both'), overriddenBy('prov_gone', 'm-both')),
    ],
  ]

  it.each(FAILURES)('is unconfigured over %s', (kind, config) => {
    expect(resolveModel('narrative', config)).toMatchObject({ ok: false, kind })
    expect(headroomWindowOf(config)).toEqual({ status: 'unconfigured' })
  })
})

// ── The states ────────────────────────────────────────────────────────────

const WINDOW = 32_768
const KNOWN: HeadroomWindow = { status: 'known', tokens: WINDOW }
const UNKNOWN: HeadroomWindow = { status: 'unknown', providerId: 'prov_local', modelId: 'm' }
const UNCONFIGURED: HeadroomWindow = { status: 'unconfigured' }

// 4,000 in all.
const BUDGETS = { entities: 1000, lore: 1000, happenings: 1000, threads: 500, chapters: 500 }
const TOTAL = 4000
const DRAFT: MemoryHeadroomInput['draft'] = {
  retrievalBudgets: BUDGETS,
  fullChapterInBuffer: false,
  chapterTokenThreshold: 24_000,
}
const fullMode = (chapterTokenThreshold: number | null): MemoryHeadroomInput['draft'] => ({
  ...DRAFT,
  fullChapterInBuffer: true,
  chapterTokenThreshold,
})

const ok = (baselineTokens: number, bufferTokens = 0): NarrativeBaseline => ({
  status: 'ok',
  baselineTokens,
  bufferTokens,
})
const FAILED: NarrativeBaseline = { status: 'error', detail: 'no such table: entities' }

const stateOf = (over: Partial<MemoryHeadroomInput> = {}) =>
  memoryHeadroomState({ draft: DRAFT, estimate: ok(10_050, 2000), window: KNOWN, ...over })

describe('memoryHeadroomState', () => {
  it('fits, with what is left rounded down', () => {
    // 32,768 less 10,050 is 22,718.
    expect(stateOf()).toEqual({ kind: 'fits', total: TOTAL, window: WINDOW, remaining: 22_700 })
  })

  it('is over from the first token the budgets pass what is left', () => {
    expect(stateOf({ estimate: ok(WINDOW - TOTAL) })).toEqual({
      kind: 'fits',
      total: TOTAL,
      window: WINDOW,
      remaining: 4000,
    })
    expect(stateOf({ estimate: ok(WINDOW - TOTAL + 1) })).toEqual({
      kind: 'over',
      total: TOTAL,
      window: WINDOW,
      remaining: 3900,
      over: 1,
    })
  })

  it.each([
    // 1,768 left, 2,232 over.
    ['rounds what is left down and what is over up', 31_000, 1700, 2300],
    // 950 left, 3,050 over.
    ['shows a figure under 1,000 as it is', 31_818, 950, 3100],
  ])('over: %s', (_what, baselineTokens, remaining, over) => {
    expect(stateOf({ estimate: ok(baselineTokens) })).toEqual({
      kind: 'over',
      total: TOTAL,
      window: WINDOW,
      remaining,
      over,
    })
  })

  it.each([
    ['fills the window', WINDOW, 32_800],
    ['is past it', 40_001, 40_100],
  ])('baselineOver when the prompt alone %s', (_what, baselineTokens, baseline) => {
    expect(stateOf({ estimate: ok(baselineTokens) })).toEqual({
      kind: 'baselineOver',
      total: TOTAL,
      window: WINDOW,
      baseline,
    })
  })

  // The prompt less its history is 8,050.
  it.each([
    ['as it is under 1,000', 24_000, { remainingAtThreshold: 718, overAtThreshold: 3300 }],
    ['rounded from 1,000', 22_000, { remainingAtThreshold: 2700, overAtThreshold: 1300 }],
    ['a token short', 20_719, { remainingAtThreshold: 3900, overAtThreshold: 1 }],
    ['never below 0', 48_000, { remainingAtThreshold: 0, overAtThreshold: 27_300 }],
  ])('peak shows what is left and what is over at the threshold: %s', (_what, threshold, then) => {
    expect(stateOf({ draft: fullMode(threshold) })).toEqual({
      kind: 'peak',
      total: TOTAL,
      window: WINDOW,
      remaining: 22_700,
      threshold,
      ...then,
    })
  })

  it('peak counts no less than the threshold when a pack renders less than the buffer', () => {
    expect(stateOf({ draft: fullMode(30_000), estimate: ok(1500, 2000) })).toEqual({
      kind: 'peak',
      total: TOTAL,
      window: WINDOW,
      remaining: 31_200,
      threshold: 30_000,
      // 2,768, where 500 less than nothing would leave 3,268.
      remainingAtThreshold: 2700,
      overAtThreshold: 1300,
    })
  })

  it.each([
    ['the budgets just fit at the threshold', fullMode(20_718), ok(10_050, 2000)],
    ['full mode is off', DRAFT, ok(10_050, 2000)],
    ['the threshold is empty', fullMode(null), ok(10_050, 2000)],
    ['the threshold is 0', fullMode(0), ok(10_050, 2000)],
    ['the threshold is a fraction', fullMode(24_000.5), ok(10_050, 2000)],
    ['the buffer is at the threshold already', fullMode(30_000), ok(1000, 30_000)],
    ['the buffer is past the threshold', fullMode(29_500), ok(1000, 30_000)],
  ])('is no peak when %s', (_what, draft, estimate) => {
    expect(stateOf({ draft, estimate })?.kind).toBe('fits')
  })

  it('is over before it is a peak', () => {
    expect(stateOf({ draft: fullMode(24_000), estimate: ok(29_000, 2000) })).toEqual({
      kind: 'over',
      total: TOTAL,
      window: WINDOW,
      remaining: 3700,
      over: 232,
    })
  })

  it('is loading before the first estimate lands', () => {
    expect(stateOf({ estimate: null })).toEqual({ kind: 'loading', total: TOTAL })
  })

  it.each([
    ['fit the window', WINDOW, null],
    ['fill it', TOTAL, null],
    ['alone pass it', TOTAL - 1, TOTAL - 1],
  ])('error, when the budgets %s', (_what, tokens, overWindow) => {
    expect(stateOf({ estimate: FAILED, window: { status: 'known', tokens } })).toEqual({
      kind: 'error',
      total: TOTAL,
      overWindow,
    })
  })

  it.each<[string, NarrativeBaseline | null, number | 'loading' | 'error']>([
    ['the figure, rounded up', ok(10_050), 10_100],
    ['its loading', null, 'loading'],
    ['its failure', FAILED, 'error'],
  ])('with no window to compare, carries the baseline: %s', (_what, estimate, baseline) => {
    expect(stateOf({ estimate, window: UNKNOWN })).toEqual({
      kind: 'unknownWindow',
      total: TOTAL,
      baseline,
      providerId: 'prov_local',
      modelId: 'm',
    })
    expect(stateOf({ estimate, window: UNCONFIGURED })).toEqual({
      kind: 'unconfigured',
      total: TOTAL,
      baseline,
    })
  })

  it.each([null, -1, 1.5])('is null while a budget is %s, whatever the window', (chapters) => {
    const draft = { ...DRAFT, retrievalBudgets: { ...BUDGETS, chapters } }
    for (const window of [KNOWN, UNKNOWN, UNCONFIGURED]) {
      expect(stateOf({ draft, window })).toBeNull()
    }
  })

  it("reads nothing of a Models tab's draft that comes beside the Memory one", () => {
    const draft = {
      ...DRAFT,
      models: { narrative: { providerId: 'prov_other', modelId: 'm-other' } },
    }
    for (const window of [KNOWN, UNKNOWN, UNCONFIGURED]) {
      expect(stateOf({ draft, window })).toEqual(stateOf({ window }))
    }
  })
})

// ── The rows no budget can seat ───────────────────────────────────────────

const row = (name: string, tokens: number): RowCost => ({
  id: `row_${name}`,
  name,
  ceiling: tokens * 4,
  tokens: () => tokens,
})

const NO_ROWS: RowCosts = { entities: [], lore: [], happenings: [], threads: [], chapters: [] }

describe('budgetRowsWarnings', () => {
  it('names each type with a row over its budget, in the order of the inputs', () => {
    const costs: RowCosts = {
      chapters: [row('The Sea Cook', 186)],
      threads: [row('Find the map', 40)],
      happenings: [row('The apple barrel', 900)],
      lore: [],
      entities: [row('Ben Gunn', 1210), row('Jim Hawkins', 1370), row('Silver', 300)],
    }
    const budgets = { entities: 1200, lore: 1800, happenings: 900, threads: 39, chapters: 100 }

    expect(budgetRowsWarnings(costs, budgets)).toEqual([
      {
        type: 'entities',
        budget: 1200,
        over: 2,
        rows: 3,
        // Rounded up: shown as 1,300 it would read as nearer the budget than it is.
        largest: { name: 'Jim Hawkins', tokens: 1400 },
      },
      {
        type: 'threads',
        budget: 39,
        over: 1,
        rows: 1,
        largest: { name: 'Find the map', tokens: 40 },
      },
      {
        type: 'chapters',
        budget: 100,
        over: 1,
        rows: 1,
        largest: { name: 'The Sea Cook', tokens: 186 },
      },
    ])
  })

  it('puts a name with a line break in it on one line', () => {
    const costs = { ...NO_ROWS, lore: [row('The black spot,\n  as pirates tell it ', 500)] }
    expect(budgetRowsWarnings(costs, { ...BUDGETS, lore: 100 })[0].largest.name).toBe(
      'The black spot, as pirates tell it',
    )
  })

  it.each([null, -1, 1.5, 0])('warns nothing at a budget of %s', (entities) => {
    const costs = { ...NO_ROWS, entities: [row('Jim Hawkins', 1370)] }
    expect(budgetRowsWarnings(costs, { ...BUDGETS, entities })).toEqual([])
  })
})
