import type { CaptureCandidate } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { SimulatedRow, SimulatedValues } from '@/lib/probe'
import { walkBudget } from '@/lib/retrieval'
import type { ProbeRowFilter } from '@/lib/stores'

/** A capture's own row, or the one the simulator returned for it. */
export type ScoreRow = { readonly captured: Readonly<CaptureCandidate> } | SimulatedRow

export function rowsOf(pool: readonly CaptureCandidate[]): ScoreRow[] {
  return pool.map((captured) => ({ captured }))
}

/**
 * A unique key per row: a capture is proved one row at a time, so a damaged one can repeat an id.
 * Hand it the whole pool, not a filtered list, and a row keeps its key under every filter.
 */
export function rowKeysOf(rows: readonly ScoreRow[]): ReadonlyMap<ScoreRow, string> {
  const taken = new Set<string>()
  const keys = new Map<ScoreRow, string>()
  for (const row of rows) {
    const id = row.captured.target_id
    let key = id
    for (let nth = 2; taken.has(key); nth++) key = `${id}#${nth}`
    taken.add(key)
    keys.set(row, key)
  }
  return keys
}

/** The simulated values when the row has them, else the captured ones. */
export function shown(row: ScoreRow): Readonly<SimulatedValues> {
  return 'simulated' in row ? row.simulated : row.captured
}

const rankOf = (row: ScoreRow): number => shown(row).mmr_rank ?? Number.MAX_SAFE_INTEGER
const byRank = (a: ScoreRow, b: ScoreRow): number => rankOf(a) - rankOf(b)
const byScore = (a: ScoreRow, b: ScoreRow): number => shown(b).final_score - shown(a).final_score

/**
 * Ranked rows by rank, then the ones below the threshold by rank, then the ones cut before ranking
 * by score: by rank alone, a below-threshold row can stand between two seated ones.
 */
export function orderRows(rows: readonly ScoreRow[]): ScoreRow[] {
  const ranked: ScoreRow[] = []
  const below: ScoreRow[] = []
  const cut: ScoreRow[] = []
  for (const row of rows) {
    const { drop_reason } = shown(row)
    if (drop_reason === 'pre_filtered') cut.push(row)
    else if (drop_reason === 'below_threshold') below.push(row)
    else ranked.push(row)
  }
  return [...ranked.sort(byRank), ...below.sort(byRank), ...cut.sort(byScore)]
}

/**
 * The rows the high-similarity bypass exempted from the threshold: what the ranker's own walk drops
 * once no row is bypassed. `bypass_triggered` alone is also true of a fresh top row.
 */
export function revivedSet(
  rows: readonly ScoreRow[],
  minScoreThreshold: number,
): ReadonlySet<ScoreRow> {
  const ranked = rows
    .flatMap((row) => {
      const { mmr_rank, mmr_score, bypass_triggered } = shown(row)
      return mmr_rank === null || mmr_score === null
        ? []
        : [{ row, rank: mmr_rank, mmrScore: mmr_score, bypassed: bypass_triggered }]
    })
    .sort((a, b) => a.rank - b.rank)
  // The threshold is tested before any budget, so what a row costs can't matter here.
  const { dropReasons } = walkBudget(
    ranked.map(({ mmrScore }) => ({ mmrScore, bypassTriggered: false, tokensEstimated: 0 })),
    Infinity,
    0,
    minScoreThreshold,
  )
  return new Set(
    ranked
      .filter(({ bypassed }, index) => bypassed && dropReasons[index] === 'below_threshold')
      .map(({ row }) => row),
  )
}

export type RowFilterOption = {
  id: ProbeRowFilter
  label: string
  keep: (row: ScoreRow, revived: ReadonlySet<ScoreRow>) => boolean
  /** The no-results line under this filter. */
  emptyText: string
}

const isSeated = (row: ScoreRow): boolean => shown(row).drop_reason === 'not_dropped'

export function baseRowFilters(): RowFilterOption[] {
  const emptyText = t('diagnostics:probe.sections.filters.noResults')
  return [
    { id: 'all', label: t('diagnostics:probe.sections.filters.all'), keep: () => true, emptyText },
    {
      id: 'seated',
      label: t('diagnostics:probe.sections.filters.seated'),
      keep: isSeated,
      emptyText,
    },
    {
      id: 'dropped',
      label: t('diagnostics:probe.sections.filters.dropped'),
      keep: (row) => !isSeated(row),
      emptyText,
    },
    {
      id: 'revived',
      label: t('diagnostics:probe.sections.filters.revived'),
      keep: (row, revived) => revived.has(row),
      emptyText,
    },
  ]
}

export function filterRows(
  rows: readonly ScoreRow[],
  option: RowFilterOption,
  revived: ReadonlySet<ScoreRow>,
): ScoreRow[] {
  return rows.filter((row) => option.keep(row, revived))
}
