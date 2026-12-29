import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, screen, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { CaptureCandidateIdentity, DropReason, ProbeCapturePayload } from '@/lib/db'
import {
  RANKER_DEFAULTS,
  RETRIEVAL_TYPES,
  type QuerySource,
  type RetrievalType,
} from '@/lib/retrieval'

import { nameColumn, scoreColumns } from './score-cells'
import { mutedRow, rowLabelOf, toneOfChange, type ColumnContext } from './score-columns'
import type { ScoreRow } from './score-rows'
import { ScoreTable } from './score-table'
import { box } from '../../stories/row-frame'
import { WAIT } from '../../stories/tab-plays'
import type { RowChange } from '../simulate/row-change'

const RESULTS: readonly DropReason[] = [
  'not_dropped',
  'below_threshold',
  'over_budget',
  'candidate_too_large',
  'pre_filtered',
]

const query = (source: QuerySource): ProbeCapturePayload['queries'][number] => ({
  text: source,
  token_count: 1,
  source,
  redundancy: null,
  redundancy_k: null,
})

const CONTEXT: ColumnContext = {
  queries: [
    query('user_action'),
    query('structural_digest'),
    query('piggyback_summary'),
    query('classifier_emitted'),
    query('classifier_emitted'),
    query('classifier_emitted'),
  ],
  ranker: RANKER_DEFAULTS,
  revived: new Set(),
}

/** The longest words each type's own column can say. */
const LONGEST: Record<RetrievalType, CaptureCandidateIdentity> = {
  entities: { target_kind: 'entity', entity_kind: 'character', status: 'retired' },
  lore: { target_kind: 'lore' },
  happenings: { target_kind: 'happening', common_knowledge: false },
  threads: { target_kind: 'thread', status: 'resolved' },
  chapters: { target_kind: 'chapter', chapter_number: 120 },
}

function rowOf(
  type: RetrievalType,
  drop_reason: DropReason,
  name = "Linde's vow",
  id = `${type}_${drop_reason}`,
): ScoreRow {
  const cut = drop_reason === 'pre_filtered'
  return {
    captured: {
      ...LONGEST[type],
      target_id: id,
      display_name: name,
      display_text: cut ? null : name,
      sims: [-0.12, -0.23, -0.34, -0.45, -0.56, -0.67],
      sim_blend: -0.38,
      recency_factor: 0.45,
      pin_signal: 1,
      chapters_old: 120,
      kw_boost_value: 0.1,
      keyword_hit: true,
      chapter_boost_applied: true,
      bypass_triggered: false,
      final_score: -0.28,
      mmr_score: cut ? null : -0.21,
      mmr_rank: cut ? null : 199,
      selected: drop_reason === 'not_dropped',
      drop_reason,
      tokens_estimated: cut ? null : 24,
      embedding_stale: false,
    },
  }
}

const rowId = (row: ScoreRow) => row.captured.target_id

type TypeTableProps = {
  type: RetrievalType
  rows?: readonly ScoreRow[]
  context?: ColumnContext
  width?: number
}

/** One type's columns in the table itself, so each text is the size and weight the table draws. */
function TypeTable({
  type,
  rows = RESULTS.map((reason) => rowOf(type, reason)),
  context = CONTEXT,
  width,
}: TypeTableProps) {
  return (
    <View className="bg-bg-base" style={{ height: 260, width }}>
      <ScoreTable
        label={type}
        rows={rows}
        rowKey={rowId}
        name={nameColumn(context)}
        columns={scoreColumns(type, context)}
        rowLabel={rowLabelOf(context)}
        onRowPress={() => {}}
        muted={mutedRow}
      />
    </View>
  )
}

const meta: Meta<typeof TypeTable> = {
  title: 'Compounds/Diagnostics/Probe/ScoreCells',
  component: TypeTable,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: { type: 'lore' },
}

export default meta
type Story = StoryObj<typeof TypeTable>

const findTable = (type: RetrievalType) => screen.findByRole('table', { name: type }, WAIT)

/** The scrolled header cells and body cells: the name column is left out. */
const scrolledCells = (table: HTMLElement) => [
  ...within(table).queryAllByRole('columnheader').slice(1),
  ...within(table).queryAllByRole('cell'),
]

/**
 * Wider than what its cell's 8 px a side leave. The text's own range: `scrollWidth` is whole pixels,
 * and the ellipsis is drawn for a fraction of one.
 */
function isCut(cell: Element): boolean {
  const range = document.createRange()
  range.selectNodeContents(cell.firstElementChild!)
  return range.getBoundingClientRect().width > box(cell).width - 16
}

/** Six live queries, every type: no header and no cell is cut by its column's width. */
export const EveryCellFitsItsColumn: Story = {
  render: () => (
    <View className="gap-6 bg-bg-base p-4">
      <TierMark />
      {RETRIEVAL_TYPES.map((type) => (
        <TypeTable key={type} type={type} />
      ))}
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const tables = await Promise.all(RETRIEVAL_TYPES.map(findTable))
    const cellsOf = () => tables.flatMap(scrolledCells)
    // 14, 13, 15, 13 and 12 columns, each a header and five rows.
    await waitFor(() => expect(cellsOf()).toHaveLength(402), WAIT)
    await document.fonts.ready
    const cut = tables.flatMap((table) =>
      scrolledCells(table)
        .filter(isCut)
        .map((cell) => `${table.getAttribute('aria-label')}: ${cell.textContent}`),
    )
    await expect([...new Set(cut)]).toEqual([])
  },
}

/** Name, result and score show before any scroll in a phone's width. */
export const ResultAndScoreFitBesideTheName: Story = {
  args: { width: 345 },
  play: async () => {
    const table = await findTable('lore')
    const row = await within(table).findByRole(
      'row',
      { name: (_, element) => element.getAttribute('aria-rowindex') === '2' },
      WAIT,
    )
    const [, score] = within(row).getAllByRole('cell')
    await expect(box(within(row).getByRole('rowheader')).width).toBeGreaterThanOrEqual(96)
    await expect(box(score!).right).toBeLessThanOrEqual(box(table).left + table.clientWidth + 0.5)
  },
}

const inkOf = (element: HTMLElement) => getComputedStyle(element).color

/** A result says its words and its colour both; one with no colour is as muted as its row. */
export const ResultsTakeTheirTone: Story = {
  globals: { theme: 'default-light' },
  play: async () => {
    const seated = await screen.findByText('✓ seated', {}, WAIT)
    // The theme lands in an effect, after the first commit.
    await waitFor(() => expect(inkOf(seated)).toBe('rgb(21, 128, 61)'), WAIT)
    await expect(inkOf(screen.getByText('over budget'))).toBe('rgb(172, 79, 9)')
    await expect(inkOf(screen.getByText('too large for budget'))).toBe('rgb(215, 37, 37)')
    for (const plain of ['below threshold', 'cut before ranking']) {
      await expect(inkOf(screen.getByText(plain))).toBe('rgb(113, 113, 122)')
    }
  },
}

const LONG_NAME = 'The disputed account of how the drowned archive was lost to the tide'
const PLAIN = rowOf('lore', 'not_dropped', "Linde's vow", 'plain')
const SHORT = rowOf('lore', 'not_dropped', 'Old vow', 'short')
const LONG = rowOf('lore', 'over_budget', LONG_NAME, 'long')

async function expectMarksAtTheEdge(): Promise<void> {
  const table = await findTable('lore')
  await waitFor(() => expect(within(table).queryAllByRole('rowheader')).toHaveLength(3), WAIT)
  await document.fonts.ready
  const [plain, short, long] = within(table).getAllByRole('rowheader')
  await expect(within(table).getAllByRole('columnheader')[0]!).toHaveTextContent('Name')
  await expect(within(plain!).getByText("Linde's vow")).toBeVisible()
  await expect(within(plain!).queryByText('rev.')).toBeNull()

  const marks = [short!, long!].map((cell) => within(cell).getByText('rev.'))
  const [shortMark, longMark] = marks.map(box)
  // Inside the cell's 8 px and its border: past them, the button's clip would take the mark.
  await expect(box(short!).right - shortMark!.right).toBeCloseTo(9, 0)
  await expect(box(long!).right - longMark!.right).toBeCloseTo(9, 0)
  await expect(longMark!.width).toBeCloseTo(shortMark!.width, 1)

  const name = within(long!).getByText(LONG_NAME)
  await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
  await expect(longMark!.left - box(name).right).toBeGreaterThanOrEqual(7.5)
  await expect(box(name).height).toBeCloseTo(box(within(plain!).getByText("Linde's vow")).height, 1)

  // Seated, and over budget: a mark is as muted as its row.
  await waitFor(
    () => expect(marks.map(inkOf)).toEqual(['rgb(10, 10, 10)', 'rgb(113, 113, 122)']),
    WAIT,
  )
}

/** The mark is on revived rows alone, at the name cell's right edge; a long name gives way to it. */
export const ALongNameGivesWayToTheMark: Story = {
  globals: { theme: 'default-light' },
  args: {
    width: 345,
    rows: [PLAIN, SHORT, LONG],
    context: { ...CONTEXT, revived: new Set([SHORT, LONG]) },
  },
  play: expectMarksAtTheEdge,
}

/** The narrowest phone leaves the name cell 118 px. */
export const TheMarkFitsTheNarrowestPhone: Story = {
  ...ALongNameGivesWayToTheMark,
  args: { ...ALongNameGivesWayToTheMark.args, width: 320 },
}

type Outcome = { score: number; rank: number; result: DropReason }

/** A happening as captured with `before`, and as a result gives it with `after`. */
function comparedRow(id: string, before: Outcome, after: Outcome): ScoreRow {
  const { captured } = rowOf('happenings', before.result, id, id)
  const [sat, sits] = [before, after].map(({ result }) => result === 'not_dropped')
  return {
    captured: { ...captured, final_score: before.score, mmr_rank: before.rank },
    simulated: {
      sim_blend: captured.sim_blend,
      recency_factor: captured.recency_factor,
      kw_boost_value: captured.kw_boost_value,
      bypass_triggered: captured.bypass_triggered,
      mmr_score: captured.mmr_score,
      final_score: after.score,
      mmr_rank: after.rank,
      selected: sits,
      drop_reason: after.result,
    },
    selectionFlip: sat === sits ? null : sits ? 'seated' : 'dropped',
    scoreMoved: before.score !== after.score,
    dropReasonChanged: before.result !== after.result,
    bypassChanged: false,
  }
}

const LOW: Outcome = { score: -0.91, rank: 199, result: 'candidate_too_large' }
const HIGH: Outcome = { score: -0.28, rank: 99, result: 'not_dropped' }
const FIFTH: Outcome = { score: 0.4, rank: 4, result: 'over_budget' }

const CHANGES: Readonly<Record<string, RowChange>> = {
  'Newly seated': 'seated',
  'Newly dropped': 'dropped',
  'Another result': 'changed',
}
const changeOf = (row: ScoreRow): RowChange | null => CHANGES[rowId(row)] ?? null

/** The longest lines each of the three cells can hold, then the other change and two without one. */
const COMPARED: readonly ScoreRow[] = [
  comparedRow('Newly seated', LOW, HIGH),
  comparedRow('Newly dropped', HIGH, LOW),
  comparedRow('Another result', FIFTH, { ...FIFTH, result: 'candidate_too_large' }),
  comparedRow('Another rank', FIFTH, { ...FIFTH, rank: 6 }),
  comparedRow('Unmoved', FIFTH, FIFTH),
]

function ComparedTable() {
  const context: ColumnContext = { ...CONTEXT, compare: { change: changeOf } }
  return (
    <View className="bg-bg-base" style={{ height: 300 }}>
      <ScoreTable
        label="happenings"
        rows={COMPARED}
        rowKey={rowId}
        name={nameColumn(context)}
        columns={scoreColumns('happenings', context)}
        rowLabel={rowLabelOf(context)}
        onRowPress={() => {}}
        muted={mutedRow}
        tone={(row) => toneOfChange(changeOf(row))}
        tallRows
      />
    </View>
  )
}

async function findComparedRows(): Promise<HTMLElement[]> {
  const table = await findTable('happenings')
  await waitFor(
    () => expect(within(table).queryAllByRole('rowheader')).toHaveLength(COMPARED.length),
    WAIT,
  )
  await document.fonts.ready
  return within(table).getAllByRole('row').slice(1)
}

/** Result, score and rank. */
const outcomeCells = (row: HTMLElement) => within(row).getAllByRole('cell').slice(0, 3)

/** Each text an element draws, an arrow included, in order. */
const textsIn = (element: HTMLElement) =>
  Array.from(element.querySelectorAll<HTMLElement>('*')).filter(
    (at) => at.childElementCount === 0 && at.textContent !== '',
  )

/** Where a text's glyphs would stand uncut: past its own box where an ellipsis stands for them. */
function inkBox(text: HTMLElement): DOMRect {
  const range = document.createRange()
  range.selectNodeContents(text)
  return range.getBoundingClientRect()
}

/** Two lines in the 44 px row, none cut by its column, and one line where nothing moved. */
export const SecondLinesFitATallRow: Story = {
  render: () => <ComparedTable />,
  play: async () => {
    const rows = await findComparedRows()
    await expect(
      rows.map((row) =>
        outcomeCells(row).map((cell) => textsIn(cell).map((text) => text.textContent)),
      ),
    ).toEqual([
      [
        ['✓ seated', 'NEW'],
        ['▲', '-0.28', 'was -0.91'],
        ['100', 'was 200'],
      ],
      [
        ['too large for budget', 'DROPPED'],
        ['▼', '-0.91', 'was -0.28'],
        ['200', 'was 100'],
      ],
      [['too large for budget', 'CHANGED'], ['0.40'], ['5']],
      [['over budget'], ['0.40'], ['7', 'was 5']],
      [['over budget'], ['0.40'], ['5']],
    ])

    const misplaced = rows.flatMap((row) =>
      outcomeCells(row).flatMap((cell) => {
        const texts = textsIn(cell)
        const [first, last] = [inkBox(texts[0]!), inkBox(texts.at(-1)!)]
        const under = texts.length === 1 || last.top >= first.bottom - 1
        const inside = texts.every((text) => {
          const { left, right, top, bottom } = inkBox(text)
          return (
            left >= box(cell).left + 7.5 &&
            right <= box(cell).right - 7.5 &&
            top >= box(row).top &&
            bottom <= box(row).bottom
          )
        })
        return under && inside ? [] : [cell.textContent]
      }),
    )
    await expect(misplaced).toEqual([])

    // A score and a rank end where their `was` line ends.
    const ragged = rows.flatMap((row) =>
      outcomeCells(row)
        .slice(1)
        .flatMap((cell) => {
          const [value, was] = textsIn(cell)
            .slice(-2)
            .map((text) => inkBox(text).right)
          return was === undefined || Math.abs(value! - was) <= 0.5 ? [] : [cell.textContent]
        }),
    )
    await expect(ragged).toEqual([])
    for (const row of rows) await expect(box(row).height).toBe(44)
  },
}

/** The arrow is for the eye: a cell reads as its two scores, and the row's name says which is old. */
export const AnArrowIsNeverRead: Story = {
  render: () => <ComparedTable />,
  play: async () => {
    const [seated, dropped] = await findComparedRows()
    await expect(within(seated!).getByText('▲')).toBeVisible()
    await expect(within(seated!).getByRole('cell', { name: '-0.28 was -0.91' })).toBeVisible()
    await expect(within(dropped!).getByRole('cell', { name: '-0.91 was -0.28' })).toBeVisible()
    await expect(within(seated!).getByRole('button')).toHaveAccessibleName(
      'Newly seated, seated, new, score -0.28, was -0.91, rank 100, was 200',
    )
    await expect(
      dropped!.querySelector('[role="cell"] [role], [role="cell"] [aria-label]'),
    ).toBeNull()
  },
}

const PRIMARY = 'rgb(10, 10, 10)'
const WARNING_FILL = 'rgb(180, 83, 9)'
const MUTED = 'rgb(113, 113, 122)'

/** No result colour and no muting on a tint; off one, a moved rank's `was` still isn't muted. */
export const ATintedRowIsPrimaryThroughout: Story = {
  globals: { theme: 'default-light' },
  render: () => <ComparedTable />,
  play: async () => {
    const [seated, dropped, changed, ranked] = await findComparedRows()
    const inksOf = (row: HTMLElement) => [...new Set(textsIn(row).map(inkOf))]
    for (const row of [seated!, dropped!, changed!]) {
      await waitFor(() => expect(inksOf(row)).toEqual([PRIMARY]), WAIT)
    }
    await expect(inkOf(within(ranked!).getByText('was 5'))).toBe(PRIMARY)
    await expect(inkOf(within(ranked!).getByText('7'))).toBe(MUTED)
    await expect(inkOf(within(ranked!).getByText('over budget'))).toBe('rgb(172, 79, 9)')
  },
}

/** The fills laid over a row and its name cell. */
const toneFills = (row: HTMLElement) =>
  Array.from(row.querySelectorAll<HTMLElement>('[aria-hidden]'))
    .map((layer) => getComputedStyle(layer))
    .filter(({ opacity }) => opacity === '0.12')
    .map(({ backgroundColor }) => backgroundColor)

/** A tint is for the eye, and not every eye: the word and the row's name say it too. */
export const AChangedRowSaysSo: Story = {
  globals: { theme: 'default-light' },
  render: () => <ComparedTable />,
  play: async () => {
    const changed = (await findComparedRows())[2]!
    const word = within(changed).getByText('CHANGED')
    await waitFor(() => expect(inkOf(word)).toBe(PRIMARY), WAIT)
    await expect(word).toBeVisible()
    await expect(toneFills(changed)).toEqual([WARNING_FILL, WARNING_FILL])
    await expect(within(changed).getByRole('button')).toHaveAccessibleName(
      'Another result, too large for budget, changed, score 0.40, rank 5',
    )
  },
}

// Android's largest font setting. There the table's columns grow with it; here the text alone does.
const LARGEST_FONT_SCALE = 2

export const TheWordsFitTheResultColumnAtTheLargestFont: Story = {
  render: () => <ComparedTable />,
  // The app's own largest reader size, which is for prose and leaves a table alone.
  beforeEach: () => {
    const root = document.documentElement.style
    root.setProperty('--reader-font-scale', '1.4')
    return () => root.removeProperty('--reader-font-scale')
  },
  play: async () => {
    const rows = await findComparedRows()
    for (const [index, said] of ['NEW', 'DROPPED', 'CHANGED'].entries()) {
      const [result] = outcomeCells(rows[index]!)
      const word = within(result!).getByText(said)
      const { fontSize, lineHeight } = getComputedStyle(word)
      await expect(fontSize).toBe('12px')
      word.style.fontSize = `${parseFloat(fontSize) * LARGEST_FONT_SCALE}px`
      word.style.lineHeight = `${parseFloat(lineHeight) * LARGEST_FONT_SCALE}px`
      await expect(box(result!).width).toBe(152)
      await expect(word.scrollWidth).toBeLessThanOrEqual(word.clientWidth)
      await expect(inkBox(word).right).toBeLessThanOrEqual(box(result!).right - 7.5)
    }
  },
}
