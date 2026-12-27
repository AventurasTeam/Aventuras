import type { DropReason, ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { RankerParams, RetrievalType } from '@/lib/retrieval'

import { shown, type ScoreRow } from './score-rows'
import { entityKindLabel } from './type-label'
import { formatScore } from '../../format'

export type ColumnContext = {
  queries: ProbeCapturePayload['queries']
  /** The values the rows were ranked under: the capture's, or an edit's. */
  ranker: RankerParams
  revived: ReadonlySet<ScoreRow>
}

export type LiveQuery = { index: number; header: string }

export type CellTone = 'success' | 'warning' | 'danger'

export type ColumnSpec = {
  id: string
  header: string
  /** At font scale 1, the cell's 8 px a side included. */
  width: number
  align: 'start' | 'end'
  text: (row: ScoreRow) => string
  tone?: (row: ScoreRow) => CellTone | null
}

/** Stands where a value doesn't apply to the row, or wasn't there to capture. */
const NONE = '–'

const FIXED_SLOTS = 3

// Each wide enough for its longest header or cell at `text-xs`: virtualized rows can't size a column.
const WIDTHS = {
  result: 152,
  score: 50,
  rank: 44,
  what: 136,
  priority: 64,
  status: 72,
  chapter: 64,
  similarity: 48,
  blend: 52,
  age: 72,
  decay: 54,
  pin: 44,
  keyword: 68,
  chapterBoost: 64,
} as const

type ColumnId = Exclude<keyof typeof WIDTHS, 'similarity'>

const RESULT_TONE: Readonly<Record<DropReason, CellTone | null>> = {
  not_dropped: 'success',
  below_threshold: null,
  over_budget: 'warning',
  candidate_too_large: 'danger',
  pre_filtered: null,
}

/** The queries with text. `index` is the stored one, absent slots counted: it is what `sims` reads. */
export function liveQueries(queries: ProbeCapturePayload['queries']): LiveQuery[] {
  return queries.flatMap(({ text, source }, index) =>
    text === ''
      ? []
      : [
          {
            index,
            header: t(`diagnostics:probe.sections.columns.query.${source}`, {
              n: index - FIXED_SLOTS + 1,
            }),
          },
        ],
  )
}

export function resultLabel(reason: DropReason): string {
  return t(`diagnostics:probe.sections.results.${reason}`)
}

/** Null where the row's own colour stands. */
export function resultTone(reason: DropReason): CellTone | null {
  return RESULT_TONE[reason]
}

export function mutedRow(row: ScoreRow): boolean {
  return shown(row).drop_reason !== 'not_dropped'
}

const column = (
  id: ColumnId,
  text: ColumnSpec['text'],
  align: ColumnSpec['align'] = 'end',
): ColumnSpec => ({
  id,
  header: t(`diagnostics:probe.sections.columns.${id}`),
  width: WIDTHS[id],
  align,
  text,
})

const isCommonKnowledge = ({ captured }: ScoreRow): boolean =>
  captured.target_kind === 'happening' && captured.common_knowledge

// The ranker stores 0, 1 and 0 for these on common knowledge, which reads as an unpinned recent row.
const unlessCommon =
  (text: ColumnSpec['text']): ColumnSpec['text'] =>
  (row) =>
    isCommonKnowledge(row) ? NONE : text(row)

function whatOf({ captured }: ScoreRow): string {
  if (captured.target_kind !== 'entity') return NONE
  return `${entityKindLabel(captured.entity_kind)} · ${t(`world:status.${captured.status}`)}`
}

const threadStatusOf = ({ captured }: ScoreRow): string =>
  captured.target_kind === 'thread' ? t(`plot:status.${captured.status}`) : NONE

const chapterNumberOf = ({ captured }: ScoreRow): string =>
  captured.target_kind === 'chapter' ? String(captured.chapter_number) : NONE

function similarityAt(row: ScoreRow, index: number): string {
  const similarity = row.captured.sims[index]
  return similarity === null ? NONE : formatScore(similarity)
}

function keywordOf(row: ScoreRow): string {
  const { kw_boost_value: boost } = shown(row)
  return boost === 0 ? NONE : formatScore(boost)
}

function outcomeColumns(): ColumnSpec[] {
  return [
    {
      ...column('result', (row) => resultLabel(shown(row).drop_reason), 'start'),
      tone: (row) => resultTone(shown(row).drop_reason),
    },
    column('score', (row) => formatScore(shown(row).final_score)),
    column('rank', (row) => {
      const { mmr_rank } = shown(row)
      return mmr_rank === null ? '' : String(mmr_rank + 1)
    }),
  ]
}

function inputColumns(type: RetrievalType, { queries, ranker }: ColumnContext): ColumnSpec[] {
  const similarities = liveQueries(queries).map(
    ({ index, header }): ColumnSpec => ({
      id: `sim-${index}`,
      header,
      width: WIDTHS.similarity,
      align: 'end',
      text: (row) => similarityAt(row, index),
    }),
  )
  const blend = column('blend', (row) => formatScore(shown(row).sim_blend))
  const age = column(
    'age',
    unlessCommon((row) => String(row.captured.chapters_old)),
  )
  const decay = column(
    'decay',
    unlessCommon((row) => formatScore(shown(row).recency_factor)),
  )
  const pin = column(
    'pin',
    unlessCommon((row) => formatScore(row.captured.pin_signal)),
  )
  const keyword = column('keyword', keywordOf)

  switch (type) {
    case 'entities':
      return [column('what', whatOf, 'start'), ...similarities, blend, age, decay, keyword]
    case 'lore': {
      // The pin is priority / 100, which a float doesn't always give back whole.
      const priority = column('priority', (row) =>
        String(Math.round(row.captured.pin_signal * 100)),
      )
      return [priority, ...similarities, blend, pin, keyword]
    }
    case 'happenings': {
      const chapterBoost = column('chapterBoost', (row) =>
        row.captured.chapter_boost_applied ? `× ${ranker.chapterBoost}` : NONE,
      )
      return [...similarities, blend, age, decay, pin, keyword, chapterBoost]
    }
    case 'threads':
      return [column('status', threadStatusOf, 'start'), ...similarities, blend, age, decay]
    case 'chapters':
      return [column('chapter', chapterNumberOf), ...similarities, blend, keyword]
  }
}

/** The scrolled columns, outcome first (memory-probe.md → Per-type tabs). */
export function columnSpecs(type: RetrievalType, ctx: ColumnContext): ColumnSpec[] {
  return [...outcomeColumns(), ...inputColumns(type, ctx)]
}

/** A row's spoken name: on Android nothing else in the row is read out. */
export function rowLabelOf(type: RetrievalType, ctx: ColumnContext): (row: ScoreRow) => string {
  return (row) => {
    const { drop_reason, final_score, mmr_rank } = shown(row)
    const said = {
      name: row.captured.display_name,
      // Without the tick, which a screen reader would name.
      result:
        drop_reason === 'not_dropped'
          ? t('diagnostics:probe.sections.rowLabel.seated')
          : resultLabel(drop_reason),
      score: formatScore(final_score),
    }
    if (mmr_rank === null) return t('diagnostics:probe.sections.rowLabel.cut', said)
    const ranked = { ...said, rank: mmr_rank + 1 }
    return ctx.revived.has(row)
      ? t('diagnostics:probe.sections.rowLabel.revived', ranked)
      : t('diagnostics:probe.sections.rowLabel.ranked', ranked)
  }
}
