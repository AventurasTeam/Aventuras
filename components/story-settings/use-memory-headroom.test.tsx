// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  type ModelProfile,
  type ProviderInstance,
  type StoryDefinition,
  type StoryEntry,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { NarrativeBaseline, NarrativeBaselineInput } from '@/lib/pipeline'
import type { RowCost, RowCosts } from '@/lib/retrieval'
import { entriesStore, generationStore, hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { HeadroomReadsContext, type HeadroomReads } from './headroom-reads'
import { toMemoryKnobsDraft, type MemoryKnobsDraft } from './memory-knobs'
import { useMemoryHeadroom, type MemoryHeadroomHookInput } from './use-memory-headroom'

// headroom-reads takes the app's bridge client at import; every read here is a stub.
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  db: {},
}))

const SETTINGS: StorySettings = STORY_SETTINGS_DEFAULTS
const DRAFT = toMemoryKnobsDraft(SETTINGS)
// The stub reads never look inside one; only its identity counts.
const DEFINITION = {} as StoryDefinition
const SHOWN: MemoryHeadroomHookInput = {
  branchId: 'br_1',
  settings: SETTINGS,
  definition: DEFINITION,
  leadId: 'char_kael',
  draft: DRAFT,
  active: true,
}

type Budgets = MemoryKnobsDraft['retrievalBudgets']
const draftWith = (budgets: Partial<Budgets>): MemoryKnobsDraft => ({
  ...DRAFT,
  retrievalBudgets: { ...DRAFT.retrievalBudgets, ...budgets },
})

// Each read in the order it started, held until its test lands it.
let estimates: { input: NarrativeBaselineInput; land: (value: NarrativeBaseline) => void }[] = []
let rowReads: { land: (value: RowCosts | null) => void }[] = []
const reads: HeadroomReads = {
  estimate: (input) =>
    new Promise((land) => {
      estimates.push({ input, land })
    }),
  rowCosts: () =>
    new Promise((land) => {
      rowReads.push({ land })
    }),
}

const landEstimate = (index: number, baselineTokens: number) =>
  act(async () => estimates[index].land({ status: 'ok', baselineTokens, bufferTokens: 0 }))
const landRows = (index: number, costs: RowCosts | null) =>
  act(async () => rowReads[index].land(costs))
const rest = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

function mount(over: Partial<MemoryHeadroomHookInput> = {}) {
  let props = { ...SHOWN, ...over }
  const hook = renderHook((input: MemoryHeadroomHookInput) => useMemoryHeadroom(input), {
    initialProps: props,
    wrapper: ({ children }: { children: ReactNode }) => (
      <HeadroomReadsContext.Provider value={reads}>{children}</HeadroomReadsContext.Provider>
    ),
  })
  const set = (next: Partial<MemoryHeadroomHookInput>) => {
    props = { ...props, ...next }
    hook.rerender(props)
  }
  const edit = (next: Partial<MemoryKnobsDraft>) => set({ draft: { ...props.draft, ...next } })
  const state = () => hook.result.current.state
  return {
    set,
    edit,
    budget: (next: Partial<Budgets>) =>
      edit({ retrievalBudgets: { ...props.draft.retrievalBudgets, ...next } }),
    state,
    /** The baseline as shown: with no provider stored the state is `unconfigured`, which has it. */
    figure: () => {
      const shown = state()
      return shown?.kind === 'unconfigured' ? shown.baseline : shown
    },
    warnings: () => hook.result.current.rowsWarnings,
    unmount: hook.unmount,
  }
}
type Line = ReturnType<typeof mount>

const TAIL: StoryEntry = {
  id: 'entry_tail',
  branchId: 'br_1',
  position: 1,
  kind: 'user_action',
  content: '',
  contentTokens: null,
  chapterId: null,
  metadata: null,
  createdAt: 1,
}

// A reversal's end bumps settleCount as a run's does, and needs no run staged.
const settleRun = () =>
  act(() => {
    generationStore.setReversalInProgress(true)
    generationStore.setReversalInProgress(false)
  })

const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov_local', modelId: 'seed/narrative' },
}

/** App Settings as stored, with the narrative model's window when one is given. */
async function storeNarrativeModel(window?: number): Promise<void> {
  const provider: ProviderInstance = {
    id: 'prov_local',
    type: 'openai-compatible',
    displayName: 'Local',
    apiKey: '',
    favoriteModelIds: [],
    ...(window === undefined ? {} : { contextWindowOverrides: { 'seed/narrative': window } }),
  }
  await act(async () => {
    const result = await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [provider],
      profiles: [NARRATIVE],
    }))
    expect(result).toEqual({ status: 'ok' })
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  resetAllStores()
  estimates = []
  rowReads = []
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('when the line reads', () => {
  it('reads nothing while hidden, once as it shows, and again each time it is back', async () => {
    const line = mount({ active: false })
    await rest(1000)
    expect(estimates).toHaveLength(0)
    expect(rowReads).toHaveLength(0)

    line.set({ active: true })
    expect(estimates).toHaveLength(1)
    expect(rowReads).toHaveLength(1)
    expect(line.figure()).toBe('loading')
    await landEstimate(0, 100)
    expect(line.figure()).toBe(100)

    line.set({ active: false })
    expect(line.figure()).toBe(100)
    line.set({ active: true })
    expect(estimates).toHaveLength(2)
    expect(rowReads).toHaveLength(2)
    expect(line.figure()).toBe(100)
  })

  it('takes a missing branch as a failed estimate, and reads nothing', async () => {
    const line = mount({ branchId: null })
    await rest(1000)
    expect(estimates).toHaveLength(0)
    expect(rowReads).toHaveLength(0)
    expect(line.figure()).toBe('error')
  })

  it('takes a definition it was not given as a failed estimate, holding the figure under it', async () => {
    const line = mount({ definition: null })
    await rest(1000)
    expect(estimates).toHaveLength(0)
    expect(rowReads).toHaveLength(0)
    expect(line.figure()).toBe('error')

    line.set({ definition: DEFINITION })
    expect(line.figure()).toBe('loading')
    await landEstimate(0, 100)
    line.set({ definition: null })
    expect(line.figure()).toBe('error')
    line.set({ definition: DEFINITION })
    expect(estimates).toHaveLength(2)
    expect(line.figure()).toBe(100)
  })

  it.each<[string, (line: Line) => void]>([
    ['another branch', (line) => line.set({ branchId: 'br_2' })],
    ['a new tail entry', () => act(() => entriesStore.hydrate('br_1', [TAIL]))],
    ['a run that ended', () => settleRun()],
    ['stored settings that changed', (line) => line.set({ settings: { ...SETTINGS } })],
    ['a definition that changed', (line) => line.set({ definition: {} as StoryDefinition })],
    ['another lead', (line) => line.set({ leadId: 'char_mira' })],
    ['a lead taken away', (line) => line.set({ leadId: null })],
  ])('reads both again, once and at once, for %s', async (_what, change) => {
    const line = mount()
    await landEstimate(0, 100)

    change(line)

    expect(estimates).toHaveLength(2)
    expect(rowReads).toHaveLength(2)
    await rest(1000)
    expect(estimates).toHaveLength(2)
    expect(rowReads).toHaveLength(2)
  })

  it('starts one estimate for the buffer edits of one rest, over the stored settings', async () => {
    const line = mount()
    await landEstimate(0, 100)
    line.edit({ partialChapterBuffer: 1 })
    await rest(100)
    line.edit({
      fullChapterInBuffer: true,
      partialChapterBuffer: 12,
      protectedBuffer: 3,
      classifierCadence: 9,
    })
    await rest(199)
    expect(estimates).toHaveLength(1)
    await rest(1)

    expect(estimates).toHaveLength(2)
    // BUFFER_KEYS alone: the cadence it was edited with is no part of the prompt.
    expect(estimates[1].input).toEqual({
      branchId: 'br_1',
      definition: DEFINITION,
      settings: {
        ...SETTINGS,
        fullChapterInBuffer: true,
        partialChapterBuffer: 12,
        protectedBuffer: 3,
      },
    })
    expect(line.figure()).toBe(100)
    expect(rowReads).toHaveLength(1)
  })

  it("starts one estimate for the draft's piggyback mode, and shows what it costs", async () => {
    const settings: StorySettings = { ...SETTINGS, piggybackMode: 'off' }
    const line = mount({ settings, draft: toMemoryKnobsDraft(settings) })
    await landEstimate(0, 100)

    line.edit({ piggybackMode: 'on' })
    await rest(199)
    expect(estimates).toHaveLength(1)
    await rest(1)
    expect(estimates).toHaveLength(2)
    expect(estimates[1].input.settings).toEqual({ ...settings, piggybackMode: 'on' })
    expect(line.figure()).toBe(100)
    await landEstimate(1, 400)
    expect(line.figure()).toBe(400)

    line.edit({ piggybackMode: 'off' })
    await rest(200)
    expect(estimates).toHaveLength(3)
    expect(estimates[2].input.settings).toEqual(settings)
    await landEstimate(2, 100)
    expect(line.figure()).toBe(100)
    expect(rowReads).toHaveLength(1)
  })

  it('starts none for an edit put back in time, and one for an edit put back later', async () => {
    const line = mount()
    line.edit({ partialChapterBuffer: 12 })
    await rest(199)
    line.edit({ partialChapterBuffer: DRAFT.partialChapterBuffer })
    await rest(1000)
    expect(estimates).toHaveLength(1)

    line.edit({ partialChapterBuffer: 12 })
    await rest(200)
    expect(estimates).toHaveLength(2)
    line.edit({ partialChapterBuffer: DRAFT.partialChapterBuffer })
    await rest(200)
    expect(estimates).toHaveLength(3)
  })

  it.each<[string, Partial<MemoryKnobsDraft>]>([
    ['an empty recent buffer', { partialChapterBuffer: null }],
    ['a recent buffer of 0', { partialChapterBuffer: 0 }],
    ['an empty protected buffer', { protectedBuffer: null }],
    ['a protected buffer below 0', { protectedBuffer: -1 }],
  ])('starts none over %s, holding the figure', async (_what, invalid) => {
    const line = mount()
    await landEstimate(0, 100)
    line.edit(invalid)
    await rest(1000)
    expect(estimates).toHaveLength(1)
    expect(line.figure()).toBe(100)

    line.edit(DRAFT)
    await rest(1000)
    expect(estimates).toHaveLength(1)
  })

  it('starts the estimate a run owed once the buffer is valid again', async () => {
    const line = mount()
    await landEstimate(0, 100)
    line.edit({ partialChapterBuffer: null })
    settleRun()
    expect(estimates).toHaveLength(1)

    line.edit({ partialChapterBuffer: DRAFT.partialChapterBuffer })

    expect(estimates).toHaveLength(2)
  })

  it('takes an edit still resting along with a refresh', async () => {
    const line = mount()
    line.edit({ protectedBuffer: 9 })
    await rest(50)

    settleRun()

    expect(estimates).toHaveLength(2)
    expect(estimates[1].input.settings.protectedBuffer).toBe(9)
    await rest(1000)
    expect(estimates).toHaveLength(2)
  })

  // Nothing starts on br_2, so unless leaving resets it, what last started still reads as br_1's.
  it('reads a branch it comes back to, though an invalid buffer let no estimate start between', async () => {
    const line = mount()
    await landEstimate(0, 100)
    line.edit({ partialChapterBuffer: null })
    line.set({ branchId: 'br_2' })
    line.set({ branchId: 'br_1' })
    expect(line.figure()).toBe('loading')
    expect(estimates).toHaveLength(1)

    line.edit({ partialChapterBuffer: DRAFT.partialChapterBuffer })

    expect(estimates).toHaveLength(2)
    await landEstimate(1, 300)
    expect(line.figure()).toBe(300)
  })
})

describe('what moves the state without a read', () => {
  it('follows a budget, the threshold, full mode and a window set in App Settings', async () => {
    await storeNarrativeModel()
    const line = mount()
    await landEstimate(0, 2000)
    expect(line.state()).toEqual({
      kind: 'unknownWindow',
      total: 5500,
      baseline: 2000,
      providerId: 'prov_local',
      modelId: 'seed/narrative',
    })

    await storeNarrativeModel(10_000)
    const known = { window: 10_000, remaining: 8000 }
    expect(line.state()).toEqual({ kind: 'fits', total: 5500, ...known })

    line.budget({ lore: 9000 })
    expect(line.state()).toEqual({ kind: 'over', total: 12_700, ...known, over: 4700 })
    line.budget({ lore: null })
    expect(line.state()).toBeNull()
    line.budget({ lore: 1800 })

    line.edit({ fullChapterInBuffer: true })
    expect(line.state()).toEqual({
      kind: 'peak',
      total: 5500,
      ...known,
      threshold: 24_000,
      remainingAtThreshold: 0,
      overAtThreshold: 21_500,
    })
    line.edit({ chapterTokenThreshold: 1000 })
    expect(line.state()).toEqual({ kind: 'fits', total: 5500, ...known })

    expect(estimates).toHaveLength(1)
    // Full mode is a buffer key too: its projection moved at once, and its own prompt comes next.
    await rest(200)
    expect(estimates).toHaveLength(2)
    expect(rowReads).toHaveLength(1)
  })

  // What a number field reports for text like "1,500".
  it('shows nothing over a budget that is no number, and has its figure back after', async () => {
    const line = mount()
    await landEstimate(0, 100)
    line.budget({ lore: Number.NaN })
    expect(line.state()).toBeNull()
    await rest(1000)
    line.budget({ lore: DRAFT.retrievalBudgets.lore })
    expect(line.figure()).toBe(100)
  })

  it("takes the window of the story's stored override", async () => {
    await storeNarrativeModel(10_000)
    const line = mount({
      settings: {
        ...SETTINGS,
        models: { narrative: { providerId: 'prov_local', modelId: 'story/override' } },
      },
    })
    expect(line.state()).toMatchObject({ kind: 'unknownWindow', modelId: 'story/override' })
  })
})

describe('which replies count', () => {
  it('drops one that a newer estimate has started after', async () => {
    const line = mount()
    settleRun()
    settleRun()
    expect(estimates).toHaveLength(3)

    await landEstimate(1, 200)
    expect(line.figure()).toBe('loading')
    await landEstimate(2, 300)
    expect(line.figure()).toBe(300)
    await landEstimate(0, 100)
    expect(line.figure()).toBe(300)
  })

  it('shows a failed estimate as one, until the next that lands', async () => {
    const line = mount()
    await act(async () => estimates[0].land({ status: 'error', detail: 'no encoder' }))
    expect(line.figure()).toBe('error')
    settleRun()
    await landEstimate(1, 100)
    expect(line.figure()).toBe(100)
  })

  it('puts a failed estimate in place of the figure before it', async () => {
    const line = mount()
    await landEstimate(0, 100)
    settleRun()
    expect(line.figure()).toBe(100)
    await act(async () => estimates[1].land({ status: 'error', detail: 'disk I/O error' }))
    expect(line.figure()).toBe('error')
  })

  it('shows no figure of another branch, nor an old one of its own', async () => {
    const line = mount()
    await landEstimate(0, 100)
    line.set({ branchId: 'br_2' })
    expect(line.figure()).toBe('loading')
    line.set({ branchId: 'br_3' })
    await landEstimate(1, 200)
    expect(line.figure()).toBe('loading')
    await landEstimate(2, 300)
    expect(line.figure()).toBe(300)

    line.set({ branchId: 'br_1' })
    expect(line.figure()).toBe('loading')
  })

  it('drops one that lands on a hidden line', async () => {
    const line = mount()
    line.set({ active: false })
    await landEstimate(0, 100)
    expect(line.figure()).toBe('loading')
  })

  it('takes a reply after the screen is gone quietly, and starts nothing more', async () => {
    const line = mount()
    line.edit({ protectedBuffer: 9 })
    line.unmount()
    await landEstimate(0, 100)
    await landRows(0, null)
    await rest(1000)
    expect(estimates).toHaveLength(1)
    expect(rowReads).toHaveLength(1)
  })
})

describe("the rows their budget can't seat", () => {
  let encoded: string[] = []
  const row = (name: string, tokens: number): RowCost => ({
    id: `row_${name}`,
    name,
    ceiling: tokens * 4,
    tokens: () => {
      encoded.push(name)
      return tokens
    },
  })
  const costsOf = (...entities: RowCost[]): RowCosts => ({
    entities,
    lore: [],
    happenings: [],
    threads: [],
    chapters: [],
  })
  const cast = () => costsOf(row('Jim Hawkins', 186), row('Ben Gunn', 40))
  const jimOver = (budget: number) => [
    { type: 'entities', budget, over: 1, rows: 2, largest: { name: 'Jim Hawkins', tokens: 186 } },
  ]
  const TIGHT = draftWith({ entities: 100 })

  beforeEach(() => {
    encoded = []
  })

  it('compares new costs at once, and edited budgets once, when they rest', async () => {
    const line = mount({ draft: TIGHT })
    expect(line.warnings()).toEqual([])
    await landRows(0, cast())
    expect(line.warnings()).toEqual(jimOver(100))

    encoded = []
    line.budget({ entities: 1 })
    await rest(100)
    line.budget({ entities: 150 })
    await rest(599)
    expect(encoded).toEqual([])
    expect(line.warnings()).toEqual(jimOver(100))
    await rest(1)
    expect(encoded).toEqual(['Jim Hawkins', 'Ben Gunn'])
    expect(line.warnings()).toEqual(jimOver(150))

    line.budget({ entities: 0 })
    await rest(600)
    expect(line.warnings()).toEqual([])
    expect(rowReads).toHaveLength(1)
  })

  it("compares nothing between the digits of a budget typed at a phone keyboard's pace", async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    encoded = []
    for (const typed of [null, 1, 15, 150]) {
      line.budget({ entities: typed })
      await rest(400)
      expect(line.warnings()).toEqual(jimOver(100))
    }
    expect(encoded).toEqual([])

    await rest(200)
    expect(line.warnings()).toEqual(jimOver(150))
  })

  it.each(['lore', 'happenings', 'threads', 'chapters'] as const)(
    'compares again when the %s budget is the one edited',
    async (type) => {
      const line = mount()
      await landRows(0, { ...costsOf(), [type]: [row('The Black Spot', 90)] })
      expect(line.warnings()).toEqual([])

      line.budget({ [type]: 50 })
      await rest(599)
      expect(line.warnings()).toEqual([])
      await rest(1)
      const largest = { name: 'The Black Spot', tokens: 90 }
      expect(line.warnings()).toEqual([{ type, budget: 50, over: 1, rows: 1, largest }])
    },
  )

  it('holds costs that land while an edit settles, and compares them once, with its last value', async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    settleRun()
    encoded = []

    line.budget({ entities: 1 })
    await rest(50)
    await landRows(1, cast())
    await rest(549)
    expect(encoded).toEqual([])
    expect(line.warnings()).toEqual(jimOver(100))
    line.budget({ entities: 150 })
    await rest(599)
    expect(encoded).toEqual([])
    expect(line.warnings()).toEqual(jimOver(100))

    await rest(1)
    expect(encoded).toEqual(['Jim Hawkins', 'Ben Gunn'])
    expect(line.warnings()).toEqual(jimOver(150))
  })

  it('holds the first costs too, for an edit made before they landed', async () => {
    const line = mount({ draft: TIGHT })
    line.budget({ entities: 150 })
    await rest(50)
    await landRows(0, cast())
    await rest(549)
    expect(encoded).toEqual([])
    expect(line.warnings()).toEqual([])

    await rest(1)
    expect(line.warnings()).toEqual(jimOver(150))
  })

  it('holds costs that land as the edit is made', async () => {
    const line = mount({ draft: TIGHT })
    await act(async () => {
      rowReads[0].land(cast())
      line.budget({ entities: 150 })
    })
    await rest(599)
    expect(encoded).toEqual([])

    await rest(1)
    expect(line.warnings()).toEqual(jimOver(150))
  })

  it('compares at once the costs that land after an edit settled, or beside one of another knob', async () => {
    const line = mount({ draft: TIGHT })
    line.budget({ entities: 150 })
    await rest(600)
    expect(line.warnings()).toEqual([])
    // A new budgets object with the same values, as a save hands back, is no edit.
    line.edit({
      classifierCadence: 9,
      retrievalBudgets: { ...TIGHT.retrievalBudgets, entities: 150 },
    })

    await landRows(0, cast())

    expect(line.warnings()).toEqual(jimOver(150))
  })

  it("never compares the branch it left, and the new one's costs when the edit settles", async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    encoded = []
    line.budget({ entities: 150 })
    await rest(50)

    line.set({ branchId: 'br_2' })
    expect(line.warnings()).toEqual([])
    await rest(50)
    await landRows(1, costsOf(row('Long John Silver', 300)))
    await rest(499)
    expect(encoded).toEqual([])
    expect(line.warnings()).toEqual([])

    await rest(1)
    expect(encoded).toEqual(['Long John Silver'])
    expect(line.warnings()).toEqual([
      {
        type: 'entities',
        budget: 150,
        over: 1,
        rows: 1,
        largest: { name: 'Long John Silver', tokens: 300 },
      },
    ])
  })

  it('compares nothing when an edit settles over no costs, nor once it is gone', async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    encoded = []
    line.budget({ entities: 150 })
    line.set({ branchId: null })
    await rest(600)
    expect(encoded).toEqual([])
    expect(line.warnings()).toEqual([])

    line.budget({ entities: 120 })
    line.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps a read that a buffer edit started an estimate over', async () => {
    const line = mount({ draft: TIGHT })
    line.edit({ protectedBuffer: 9 })
    await rest(200)
    expect(estimates).toHaveLength(2)
    expect(rowReads).toHaveLength(1)

    await landRows(0, cast())

    expect(line.warnings()).toEqual(jimOver(100))
  })

  it.each<[string, (line: Line) => void]>([
    ['a newer refresh', () => settleRun()],
    ['another branch', (line) => line.set({ branchId: 'br_2' })],
    ['a hidden line', (line) => line.set({ active: false })],
  ])('drops a read overtaken by %s', async (_what, change) => {
    const line = mount({ draft: TIGHT })
    change(line)
    await landRows(0, cast())
    expect(line.warnings()).toEqual([])
  })

  it('holds the warnings over a hide, until the read on its return lands', async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    line.set({ active: false })
    expect(line.warnings()).toEqual(jimOver(100))
    line.set({ active: true })
    expect(line.warnings()).toEqual(jimOver(100))
    await landRows(1, costsOf())
    expect(line.warnings()).toEqual([])
  })

  it('holds the warnings while it reads again, and drops them when that read fails', async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    settleRun()
    expect(line.warnings()).toEqual(jimOver(100))
    await landRows(1, null)
    expect(line.warnings()).toEqual([])

    // The rows from before the failure don't come back with an edit.
    line.budget({ entities: 90 })
    await rest(1000)
    expect(line.warnings()).toEqual([])
  })

  it('reads the rows again over an invalid buffer, which holds the estimate back', async () => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())
    line.edit({ protectedBuffer: null })
    settleRun()
    expect(estimates).toHaveLength(1)
    expect(rowReads).toHaveLength(2)

    await landRows(1, costsOf(row('Long John Silver', 300)))

    expect(line.warnings()).toMatchObject([{ largest: { name: 'Long John Silver' } }])
  })

  it.each<[string, Partial<MemoryHeadroomHookInput>]>([
    ['another branch', { branchId: 'br_2' }],
    ['no branch', { branchId: null }],
    ['no readable definition', { definition: null }],
  ])('clears for %s, and stays clear until a new read lands', async (_what, change) => {
    const line = mount({ draft: TIGHT })
    await landRows(0, cast())

    line.set(change)
    expect(line.warnings()).toEqual([])
    line.set({ branchId: 'br_1', definition: DEFINITION })
    expect(line.warnings()).toEqual([])

    await landRows(rowReads.length - 1, cast())
    expect(line.warnings()).toEqual(jimOver(100))
  })

  it('warns nothing and logs it when a row cannot be counted', async () => {
    const warned = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const uncountable: RowCost = {
      ...row('Jim Hawkins', 186),
      tokens: () => {
        throw new Error('no encoder')
      },
    }
    const line = mount({ draft: TIGHT })
    await landRows(0, costsOf(uncountable))
    expect(line.warnings()).toEqual([])
    const logged = ['app.row_costs_read_failed', { branchId: 'br_1', detail: 'no encoder' }]
    expect(warned.mock.calls).toEqual([logged])

    line.budget({ entities: 90 })
    await rest(600)
    expect(line.warnings()).toEqual([])
    expect(warned.mock.calls).toEqual([logged, logged])
  })
})
