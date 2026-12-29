import type { DropReason } from '@/lib/db'
import { TYPE_OF_KIND, type RankerParams } from '@/lib/retrieval'

import { shown, type ScoreRow } from './score-rows'

export type ScoreStep =
  | { kind: 'blend'; running: number }
  | { kind: 'decay'; factor: number; chaptersOld: number; pinSignal: number; running: number }
  | { kind: 'pin'; factor: number; pinSignal: number; running: number }
  | { kind: 'keyword'; boost: number; running: number }
  | { kind: 'revivalFloor'; floor: number; tauRevive: number; running: number }
  | { kind: 'chapterBoost'; factor: number; running: number }

export type ScoreExplanation = {
  steps: readonly ScoreStep[]
  /** Equals the row's shown `final_score` exactly. */
  finalScore: number
  commonKnowledge: boolean
  /** Null on a row cut before ranking, by the edit too. */
  diversity: {
    scale: number
    scaled: number
    /** `scaled` less `after`; negative where the row is unlike every row ranked before it. */
    penalty: number
    after: number
    minimum: number
    rank: number
  } | null
  result: DropReason
  /** Set when the Revived rule holds: the row was exempted from the threshold. */
  exempted: { tauRevive: number } | null
  /** Below the threshold over a score that isn't: a row ranked before it fell under the minimum. */
  behindOneUnder: boolean
  /** Null on a row the capture cut before ranking and so never priced, whatever an edit makes of it. */
  priced: { text: string; tokens: number } | null
}

// Distributes over the union, so each step keeps its own fields.
type Unworked<S> = S extends unknown ? Omit<S, 'running'> : never

/**
 * The ranker's `score`, in its order and grouping, over the stored factors: recomputing the decay
 * or regrouping the product can miss the captured score by a bit.
 */
function workSteps(
  row: ScoreRow,
  ranker: RankerParams,
): Pick<ScoreExplanation, 'steps' | 'finalScore'> {
  const { captured } = row
  const values = shown(row)
  let running = values.sim_blend
  const steps: ScoreStep[] = [{ kind: 'blend', running }]
  const reach = (next: number, step: Unworked<ScoreStep>): void => {
    if (next !== running) steps.push({ ...step, running: next })
    running = next
  }

  reach(running * values.recency_factor, {
    kind: 'decay',
    factor: values.recency_factor,
    chaptersOld: captured.chapters_old,
    pinSignal: captured.pin_signal,
  })
  const type = TYPE_OF_KIND[captured.target_kind]
  const pinFactor = 1 + ranker.pinBoost[type] * captured.pin_signal
  reach(running * pinFactor, { kind: 'pin', factor: pinFactor, pinSignal: captured.pin_signal })
  reach(running + values.kw_boost_value, { kind: 'keyword', boost: values.kw_boost_value })
  if (values.bypass_triggered) {
    const { tauRevive } = ranker
    const floor = values.sim_blend - tauRevive
    reach(Math.max(running, floor), { kind: 'revivalFloor', floor, tauRevive })
  }
  if (captured.chapter_boost_applied) {
    reach(running * ranker.chapterBoost, { kind: 'chapterBoost', factor: ranker.chapterBoost })
  }
  return { steps, finalScore: running }
}

function diversityOf(row: ScoreRow, ranker: RankerParams): ScoreExplanation['diversity'] {
  const { final_score, mmr_score, mmr_rank } = shown(row)
  if (mmr_score === null || mmr_rank === null) return null
  const scaled = ranker.lambdaDiv * final_score
  return {
    scale: ranker.lambdaDiv,
    scaled,
    penalty: scaled - mmr_score,
    after: mmr_score,
    minimum: ranker.minScoreThreshold,
    rank: mmr_rank + 1,
  }
}

/** `ranker` is what the row's shown values were scored under; `revived`, the Revived rule's answer. */
export function explainScore(
  row: ScoreRow,
  ranker: RankerParams,
  revived: boolean,
): ScoreExplanation {
  const { captured } = row
  const { display_text: text, tokens_estimated: tokens } = captured
  const diversity = diversityOf(row, ranker)
  const result = shown(row).drop_reason
  return {
    ...workSteps(row, ranker),
    commonKnowledge: captured.target_kind === 'happening' && captured.common_knowledge,
    diversity,
    result,
    exempted: revived ? { tauRevive: ranker.tauRevive } : null,
    behindOneUnder:
      result === 'below_threshold' && diversity !== null && diversity.after >= diversity.minimum,
    priced: text === null || tokens === null ? null : { text, tokens },
  }
}
