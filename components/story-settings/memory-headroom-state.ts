import { displayEstimate, generationWindow, resolveModel, type ResolveModelConfig } from '@/lib/ai'
import type { NarrativeBaseline } from '@/lib/pipeline'
import { rowsOverBudget, type RowCosts } from '@/lib/retrieval'
import { oneLine } from '@/lib/text'

import {
  BUDGET_KEYS,
  budgetTotalOf,
  KNOB_RULES,
  type BudgetKey,
  type MemoryKnobsDraft,
} from './memory-knobs'

export type HeadroomWindow =
  | { status: 'known'; tokens: number }
  | { status: 'unknown'; providerId: string; modelId: string }
  | { status: 'unconfigured' }

/** Window of the narrative model, which a story override picks over the profile. */
export function headroomWindowOf(config: ResolveModelConfig): HeadroomWindow {
  const target = resolveModel('narrative', config)
  if (!target.ok) return { status: 'unconfigured' }
  const { providerId, modelId } = target
  const { tokens } = generationWindow(config.providers, providerId, modelId)
  return tokens === null ? { status: 'unknown', providerId, modelId } : { status: 'known', tokens }
}

/** What stands in for the baseline's figure while there is none. */
export type MissingBaseline = 'loading' | 'error'

/** Ready to show: estimates are rounded, never overstating what is left; the rest is exact. */
export type MemoryHeadroomState = { total: number } & (
  | { kind: 'loading' }
  | { kind: 'fits'; window: number; remaining: number }
  | {
      kind: 'peak'
      window: number
      remaining: number
      threshold: number
      remainingAtThreshold: number
      overAtThreshold: number
    }
  | { kind: 'over'; window: number; remaining: number; over: number }
  | { kind: 'baselineOver'; window: number; baseline: number }
  | {
      kind: 'unknownWindow'
      baseline: number | MissingBaseline
      providerId: string
      modelId: string
    }
  | { kind: 'unconfigured'; baseline: number | MissingBaseline }
  /** `overWindow`: the known window the budgets alone exceed, else null. */
  | { kind: 'error'; overWindow: number | null }
)

/** displayEstimate for what is left: rounded down, and never below 0. */
function displayRemaining(tokens: number): number {
  const left = Math.max(0, tokens)
  return left < 1000 ? left : Math.floor(left / 100) * 100
}

function shownBaseline(estimate: NarrativeBaseline | null): number | MissingBaseline {
  if (estimate === null) return 'loading'
  return estimate.status === 'error' ? 'error' : displayEstimate(estimate.baselineTokens)
}

export type MemoryHeadroomInput = {
  draft: Pick<
    MemoryKnobsDraft,
    'retrievalBudgets' | 'fullChapterInBuffer' | 'chapterTokenThreshold'
  >
  /** The latest estimate that landed; null before the first. */
  estimate: NarrativeBaseline | null
  window: HeadroomWindow
}

/** story-settings.md → Retrieval budgets, Live window headroom; null while a budget is invalid. */
export function memoryHeadroomState({
  draft,
  estimate,
  window,
}: MemoryHeadroomInput): MemoryHeadroomState | null {
  const total = budgetTotalOf(draft)
  if (total === null) return null
  if (window.status === 'unconfigured')
    return { kind: 'unconfigured', total, baseline: shownBaseline(estimate) }
  if (window.status === 'unknown') {
    const { providerId, modelId } = window
    return { kind: 'unknownWindow', total, baseline: shownBaseline(estimate), providerId, modelId }
  }
  if (estimate === null) return { kind: 'loading', total }
  if (estimate.status === 'error')
    return { kind: 'error', total, overWindow: total > window.tokens ? window.tokens : null }

  const { baselineTokens, bufferTokens } = estimate
  const known = { total, window: window.tokens }
  const remainingNow = window.tokens - baselineTokens
  if (remainingNow <= 0)
    return { kind: 'baselineOver', ...known, baseline: displayEstimate(baselineTokens) }
  const remaining = displayRemaining(remainingNow)
  if (total > remainingNow)
    return { kind: 'over', ...known, remaining, over: displayEstimate(total - remainingNow) }

  const threshold = draft.chapterTokenThreshold
  if (
    draft.fullChapterInBuffer &&
    threshold !== null &&
    KNOB_RULES.threshold(threshold) &&
    threshold > bufferTokens
  ) {
    // Floored: a pack can render less than the buffer holds, and the threshold still stands whole.
    const atThreshold = window.tokens - (Math.max(0, baselineTokens - bufferTokens) + threshold)
    if (total > atThreshold) {
      return {
        kind: 'peak',
        ...known,
        remaining,
        threshold,
        remainingAtThreshold: displayRemaining(atThreshold),
        overAtThreshold: displayEstimate(total - atThreshold),
      }
    }
  }
  return { kind: 'fits', ...known, remaining }
}

/** One type with rows its whole budget can't seat. */
export type BudgetRowsWarning = {
  type: BudgetKey
  budget: number
  over: number
  rows: number
  largest: { name: string; tokens: number }
}

/** The types with a row over their budget, in the inputs' order; an invalid budget warns nothing. */
export function budgetRowsWarnings(
  costs: RowCosts,
  budgets: MemoryKnobsDraft['retrievalBudgets'],
): BudgetRowsWarning[] {
  return BUDGET_KEYS.flatMap((type) => {
    const budget = budgets[type]
    if (budget === null || !KNOB_RULES.budget(budget)) return []
    const found = rowsOverBudget(costs[type], budget)
    if (found === null) return []
    const { over, rows, largest } = found
    const shown = { name: oneLine(largest.name), tokens: displayEstimate(largest.tokens) }
    return [{ type, budget, over, rows, largest: shown }]
  })
}
