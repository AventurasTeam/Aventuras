import { describe, expect, it } from 'vitest'

import { outcomeOf } from './outcome'
import { rowChanges, type RowChange } from './row-change'
import { simulateRowFilters, type EmptyChanges } from './row-filters'
import { SIM_CASES } from '../fixtures/simulate-cases'
import { filterRows, rowsOf, type ScoreRow } from '../sections/score-rows'

/** What `Changes only` lists, in the order handed in. */
function changesOnly(
  rows: readonly ScoreRow[],
  change: (row: ScoreRow) => RowChange | null,
): ScoreRow[] {
  const [changes] = simulateRowFilters(change, { kind: 'no-change' })
  return filterRows(rows, changes, new Set())
}

describe('Changes only', () => {
  it('keeps exactly the rows the predicate marks', () => {
    const payload = SIM_CASES.dropTwo.payload()
    const outcome = outcomeOf(payload, SIM_CASES.dropTwo.edit)
    if (outcome.kind !== 'result') throw new Error(`No result: ${outcome.kind}`)
    const { entities } = outcome.result.types
    if (entities.status !== 'simulated') throw new Error('Entities was refused')
    const change = rowChanges(entities.rows, {
      captured: payload.params.ranker.minScoreThreshold,
      simulated: outcome.ranker.minScoreThreshold,
    })

    const kept = changesOnly(entities.rows, change)
    // Two of more than two, or a filter that keeps every row would pass.
    expect(entities.rows.length).toBeGreaterThan(2)
    expect(kept).toHaveLength(2)
    expect(kept).toEqual(entities.rows.filter((row) => change(row) !== null))
    expect(kept.map(({ captured }) => captured.selected)).toEqual([true, true])
  })

  it('keeps a row under each of the three changes, and none without one', () => {
    const payload = SIM_CASES.dropTwo.payload()
    const outcome = outcomeOf(payload, SIM_CASES.dropTwo.edit)
    if (outcome.kind !== 'result') throw new Error(`No result: ${outcome.kind}`)
    const { entities } = outcome.result.types
    if (entities.status !== 'simulated') throw new Error('Entities was refused')
    const four: readonly ScoreRow[] = entities.rows.slice(0, 4)
    const changes: readonly (RowChange | null)[] = ['seated', 'dropped', 'changed', null]
    // With a simulated half, or the filter keeps a row whatever it is told.
    expect(four.map((row) => 'simulated' in row)).toEqual([true, true, true, true])

    const kept = changesOnly(four, (row) => changes[four.indexOf(row)] ?? null)

    expect(kept).toEqual(four.slice(0, 3))
  })

  it('keeps every row where there is no result to compare', () => {
    const rows = rowsOf(SIM_CASES.dropTwo.payload().pools.entities)
    expect(rows.length).toBeGreaterThan(0)
    expect(changesOnly(rows, () => null)).toEqual(rows)
  })

  it("comes before inspect's own four", () => {
    const options = simulateRowFilters(() => null, { kind: 'no-edit' })
    expect(options.map(({ id }) => id)).toEqual(['changes', 'all', 'seated', 'dropped', 'revived'])
    expect(options[0].label).toBe('Changes only')
  })

  it.each<[string, EmptyChanges, string]>([
    [
      'with no edit yet',
      { kind: 'no-edit' },
      'Nothing is edited. Change a value to see what moves.',
    ],
    [
      'with no edit but a bad one',
      { kind: 'bad-value' },
      "No result to show: a value can't be used.",
    ],
    [
      'under an edit that moves nothing here',
      { kind: 'no-change' },
      'The edit changes no seat, result or score in this type.',
    ],
    [
      'over captured keyword seats',
      { kind: 'approximate', reason: 'keyword-seats' },
      'No ranked row changed, but this result still uses the captured keyword seats.',
    ],
    [
      'over the captured chapters',
      { kind: 'approximate', reason: 'chapter-boost' },
      'No ranked row changed, but this result still uses the captured chapters.',
    ],
  ])('says why it lists nothing %s', (_state, empty, words) => {
    expect(simulateRowFilters(() => null, empty)[0].emptyText).toBe(words)
  })
})
