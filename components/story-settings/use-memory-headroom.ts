import { useContext, useEffect, useRef, useState } from 'react'

import { useBranchTailId } from '@/hooks/use-branch-tail-id'
import { modelConfigOf } from '@/lib/ai'
import type { StoryDefinition, StorySettings } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { NarrativeBaseline } from '@/lib/pipeline'
import type { RowCosts } from '@/lib/retrieval'
import { appSettingsStore, generationStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { HeadroomReadsContext } from './headroom-reads'
import {
  budgetRowsWarnings,
  headroomWindowOf,
  memoryHeadroomState,
  type BudgetRowsWarning,
  type MemoryHeadroomState,
} from './memory-headroom-state'
import { BUDGET_KEYS, KNOB_RULES, type MemoryKnobsDraft } from './memory-knobs'

/** How long an edit to one of BUFFER_KEYS rests before the estimate runs again. */
const ESTIMATE_REST_MS = 200

// Longer than a phone keyboard takes between digits: 1500 passes through 1 and 15, and comparing
// those encodes every row and warns about most of them.
const BUDGETS_REST_MS = 600

export type MemoryHeadroomHookInput = {
  branchId: string | null
  /** The story's stored settings, by identity: a new object re-reads at once. */
  settings: StorySettings
  /** Null while the stored definition is missing or unreadable. By identity: a new object re-reads. */
  definition: StoryDefinition | null
  /**
   * The branch's lead, whose knowledge prices a happening: a change re-reads at once. Undefined when
   * it can't be read, apart from null, so a first lead whose own read failed counts as a change.
   */
  leadId: string | null | undefined
  draft: MemoryKnobsDraft
  /** The Memory tab is shown on a focused screen, its lead read or failed; else nothing is read. */
  active: boolean
}

/** The input with the two store values that move as the branch's rows do. */
type ReadInput = MemoryHeadroomHookInput & { tailId: string | null; settleCount: number }

/** The draft's keys that change the prompt: the buffers and the piggyback mode. */
const BUFFER_KEYS = [
  'fullChapterInBuffer',
  'partialChapterBuffer',
  'protectedBuffer',
  'piggybackMode',
] as const
type BufferKnobs = Pick<StorySettings, (typeof BUFFER_KEYS)[number]>

/** What an estimate started on. */
type Started = Pick<ReadInput, 'tailId' | 'settleCount' | 'settings' | 'leadId'> & {
  branchId: string
  definition: StoryDefinition
  buffers: BufferKnobs
}

const sameBuffers = (a: BufferKnobs, b: BufferKnobs): boolean =>
  BUFFER_KEYS.every((key) => a[key] === b[key])

const sameStored = (a: Started, b: Started): boolean =>
  a.tailId === b.tailId &&
  a.settleCount === b.settleCount &&
  a.settings === b.settings &&
  a.definition === b.definition &&
  a.leadId === b.leadId

type HeldEstimate = { branchId: string | null; estimate: NarrativeBaseline | null }

/** The branch's last estimate to land; null before its first. */
function useBaseline({
  branchId,
  settings,
  definition,
  leadId,
  draft,
  active,
  tailId,
  settleCount,
}: ReadInput): NarrativeBaseline | null {
  const reads = useContext(HeadroomReadsContext)
  const { fullChapterInBuffer, partialChapterBuffer, protectedBuffer, piggybackMode } = draft
  // The newest start: a reply to an older one no longer counts.
  const started = useRef<Started | null>(null)
  const [held, setHeld] = useState<HeldEstimate>({ branchId, estimate: null })
  if (held.branchId !== branchId) setHeld({ branchId, estimate: null })

  useEffect(() => {
    if (!active || branchId === null || definition === null) {
      started.current = null
      return undefined
    }
    // Ahead of the buffer checks, or a branch left and come back to under an invalid buffer would
    // read as already estimated, its figure gone.
    if (started.current?.branchId !== branchId) started.current = null
    if (partialChapterBuffer === null || !KNOB_RULES.partialBuffer(partialChapterBuffer))
      return undefined
    if (protectedBuffer === null || !KNOB_RULES.protectedBuffer(protectedBuffer)) return undefined

    const buffers: BufferKnobs = {
      fullChapterInBuffer,
      partialChapterBuffer,
      protectedBuffer,
      piggybackMode,
    }
    const next: Started = {
      branchId,
      tailId,
      settleCount,
      settings,
      definition,
      leadId,
      buffers,
    }
    // With what last started, not with the last render: an edit put back in time starts nothing,
    // and one that a refresh overtook goes with it.
    const last = started.current
    const refresh = last === null || !sameStored(last, next)
    if (!refresh && sameBuffers(last.buffers, buffers)) return undefined

    const start = () => {
      started.current = next
      void reads
        .estimate({ branchId, definition, settings: { ...settings, ...buffers } })
        .then((estimate) => {
          if (started.current === next) setHeld({ branchId, estimate })
        })
    }
    if (refresh) {
      start()
      return undefined
    }
    const timer = setTimeout(start, ESTIMATE_REST_MS)
    return () => clearTimeout(timer)
  }, [
    active,
    branchId,
    definition,
    fullChapterInBuffer,
    leadId,
    partialChapterBuffer,
    piggybackMode,
    protectedBuffer,
    reads,
    settings,
    settleCount,
    tailId,
  ])

  return held.estimate
}

type HeldRows = {
  /** Null with no branch, or no readable definition to price its rows with. */
  branchId: string | null
  costs: RowCosts | null
  warnings: readonly BudgetRowsWarning[]
}

type Budgets = MemoryKnobsDraft['retrievalBudgets']

/** The draft's budgets, `resting` until BUDGETS_REST_MS after their last change. */
type BudgetEdit = { budgets: Budgets; resting: boolean }

const sameBudgets = (a: Budgets, b: Budgets): boolean =>
  BUDGET_KEYS.every((key) => Object.is(a[key], b[key]))

const noRows = (branchId: string | null): HeldRows => ({ branchId, costs: null, warnings: [] })

/** Rows are encoded as they are compared, after their read, so an encoder failure lands here. */
function warningsAt(
  branchId: string,
  costs: RowCosts,
  budgets: Budgets,
): readonly BudgetRowsWarning[] {
  try {
    return budgetRowsWarnings(costs, budgets)
  } catch (error) {
    logger.warn('app.row_costs_read_failed', { branchId, detail: messageOf(error) })
    return []
  }
}

function useRowsWarnings({
  branchId,
  settings,
  definition,
  leadId,
  draft,
  active,
  tailId,
  settleCount,
}: ReadInput): readonly BudgetRowsWarning[] {
  const reads = useContext(HeadroomReadsContext)
  const source = definition === null ? null : branchId
  const [held, setHeld] = useState<HeldRows>(() => noRows(source))
  if (held.branchId !== source) setHeld(noRows(source))

  // Apart from the estimate, since a buffer edit changes no row. `settings`, `settleCount`,
  // `tailId` and `leadId` are here to re-read, not to be read.
  useEffect(() => {
    if (!active || branchId === null || definition === null) return undefined
    let live = true
    void reads.rowCosts({ branchId, definition }).then((costs) => {
      if (!live) return
      setHeld((prev) => ({ branchId, costs, warnings: costs === null ? [] : prev.warnings }))
    })
    return () => {
      live = false
    }
  }, [active, branchId, definition, leadId, reads, settings, settleCount, tailId])

  // A rest starts with the render that brings the edit, so costs arriving in it wait as well.
  const [edit, setEdit] = useState<BudgetEdit>({ budgets: draft.retrievalBudgets, resting: false })
  if (!sameBudgets(edit.budgets, draft.retrievalBudgets))
    setEdit({ budgets: draft.retrievalBudgets, resting: true })

  useEffect(() => {
    if (!edit.resting) return undefined
    const timer = setTimeout(
      () => setEdit({ budgets: edit.budgets, resting: false }),
      BUDGETS_REST_MS,
    )
    return () => clearTimeout(timer)
  }, [edit])

  const { costs } = held
  useEffect(() => {
    if (edit.resting || costs === null || branchId === null) return
    const warnings = warningsAt(branchId, costs, edit.budgets)
    setHeld((prev) => (prev.costs === costs ? { ...prev, warnings } : prev))
  }, [branchId, costs, edit])

  return held.warnings
}

// Nothing will be read for either, so "Estimating…" would stand for good.
const UNREADABLE: NarrativeBaseline = { status: 'error', detail: 'no branch or definition' }

/**
 * What the budgets have to share of the window, and the rows they can't seat, for the Memory
 * draft as it stands (story-settings.md → Retrieval budgets). A figure is held until a newer one
 * lands.
 */
export function useMemoryHeadroom(input: MemoryHeadroomHookInput): {
  /** Null while a budget is invalid. */
  state: MemoryHeadroomState | null
  rowsWarnings: readonly BudgetRowsWarning[]
} {
  const { branchId, settings, definition, draft } = input
  const tailId = useBranchTailId(branchId)
  const settleCount = generationStore.useGeneration((s) => s.settleCount)
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const assignments = appSettingsStore.useAppSettings((s) => s.assignments)

  const readInput: ReadInput = { ...input, tailId, settleCount }
  const estimate = useBaseline(readInput)
  const rowsWarnings = useRowsWarnings(readInput)

  return {
    state: memoryHeadroomState({
      draft,
      estimate: branchId === null || definition === null ? UNREADABLE : estimate,
      window: headroomWindowOf(modelConfigOf({ providers, profiles, assignments }, settings)),
    }),
    rowsWarnings,
  }
}
