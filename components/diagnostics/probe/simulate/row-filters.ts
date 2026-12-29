import { t } from '@/lib/i18n'

import type { RowChange } from './row-change'
import { baseRowFilters, type RowFilterOption, type ScoreRow } from '../sections/score-rows'

/** Why `Changes only` has nothing to list. */
export type EmptyChanges =
  | { kind: 'no-edit' }
  | { kind: 'bad-value' }
  | { kind: 'no-change' }
  | { kind: 'approximate'; reason: 'keyword-seats' | 'chapter-boost' }

function emptyTextOf(empty: EmptyChanges): string {
  switch (empty.kind) {
    case 'no-edit':
      return t('diagnostics:probe.simulate.empty.noEdit')
    case 'bad-value':
      return t('diagnostics:probe.simulate.empty.badValue')
    case 'no-change':
      return t('diagnostics:probe.simulate.empty.noChange')
    case 'approximate':
      return empty.reason === 'keyword-seats'
        ? t('diagnostics:probe.simulate.empty.approximate.keywordSeats')
        : t('diagnostics:probe.simulate.empty.approximate.chapterBoost')
  }
}

/** `Changes only` first, then the base filters. Calls `t()`. */
export function simulateRowFilters(
  change: (row: ScoreRow) => RowChange | null,
  empty: EmptyChanges,
): RowFilterOption[] {
  return [
    {
      id: 'changes',
      label: t('diagnostics:probe.simulate.filters.changes'),
      // With no result to compare, every captured row: the table would open empty otherwise.
      keep: (row) => !('simulated' in row) || change(row) !== null,
      emptyText: emptyTextOf(empty),
    },
    ...baseRowFilters(),
  ]
}
