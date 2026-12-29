import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload } from '@/lib/db'
import { simulateCapture, type SimulationEdit } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'
import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { FailedNotice } from './failed-notice'
import { rowsOf, shown, type RowFilterOption } from './score-rows'
import { TypeSection, type TypeSectionData } from './type-section'
import { box, OPEN_ROW_LIGHT } from '../../stories/row-frame'
import { sheetAtRest } from '../../stories/sheet-at-rest'
import { stubNavigation } from '../../stories/stub-navigation'
import {
  button,
  expectNoDialog,
  expectPressed,
  pause,
  PHONE,
  queryButton,
  REST_MS,
  WAIT,
} from '../../stories/tab-plays'
import { buildFixtureCapture, storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'
import { outcomeOf } from '../simulate/outcome'
import { rowChanges } from '../simulate/row-change'
import { simulateRowFilters } from '../simulate/row-filters'

const DESKTOP = { viewport: { value: 'desktop' } }
const TABLET = { viewport: { value: 'tablet' } }
// The bounded box a host gives the section, inside the shortest viewport used here.
const SECTION_HEIGHT = 520
const CLOSE = 'Close'
const FILTERS = ['All', 'Seated', 'Dropped', 'Revived']
const LABELS: Record<RetrievalType, string> = {
  entities: 'Entities: scored rows',
  lore: 'Lore: scored rows',
  happenings: 'Happenings: scored rows',
  threads: 'Threads: scored rows',
  chapters: 'Chapter summaries: scored rows',
}

const changes = fn((_view: ProbeView) => {})

type HarnessProps = {
  build: () => ProbeCapturePayload
  type: RetrievalType
  view?: Partial<ProbeView>
  filterOptions?: readonly RowFilterOption[]
  data?: (payload: ProbeCapturePayload) => TypeSectionData
  notice?: ReactNode
  /** `data` is a result: it is compared with the capture, and `Changes only` comes first. */
  compared?: boolean
  refused?: ReactNode
  /** Narrower than the viewport, as beside a panel. */
  width?: number
  height?: number
}

/** What a host builds once per result. */
function comparisonOf({ rows, ranker }: TypeSectionData, { params }: ProbeCapturePayload) {
  const change = rowChanges(rows, {
    captured: params.ranker.minScoreThreshold,
    simulated: ranker.minScoreThreshold,
  })
  return { compare: { change }, filterOptions: simulateRowFilters(change, { kind: 'no-change' }) }
}

/** Holds the view, as the hub does, and records every one it is sent. */
function Harness({
  build,
  type,
  view: over,
  filterOptions,
  data,
  notice,
  compared = false,
  refused,
  width,
  height = SECTION_HEIGHT,
}: HarnessProps): ReactElement {
  const [capture] = useState(() => storedCaptureOf(build()))
  const [handed] = useState(() => data?.(capture.payload))
  const [comparison] = useState(() =>
    compared && handed !== undefined ? comparisonOf(handed, capture.payload) : undefined,
  )
  const [view, setView] = useState<ProbeView>({ ...PROBE_VIEW_DEFAULTS, section: type, ...over })
  return (
    // min-h-screen: the phone Sheet sizes against the story root.
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      <View testID="section" style={{ height, width }}>
        <TypeSection
          capture={capture}
          type={type}
          view={view}
          onViewChange={(next) => {
            changes(next)
            setView(next)
          }}
          filterOptions={comparison?.filterOptions ?? filterOptions}
          data={handed}
          compare={comparison?.compare}
          refused={refused}
          notice={notice}
        />
      </View>
    </View>
  )
}

const consoleErrors: string[] = []

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/Probe/TypeSection',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  globals: DESKTOP,
  beforeEach: () => {
    changes.mockClear()
    consoleErrors.length = 0
    const spy = spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      consoleErrors.push(args.map(String).join(' '))
    })
    return () => spy.mockRestore()
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const section = () => screen.getByTestId('section')

const bodyRows = (table: HTMLElement): HTMLElement[] =>
  Array.from(table.querySelectorAll<HTMLElement>('[role="row"]')).filter(
    (row) => row.querySelector('[role="rowheader"]') !== null,
  )

/** The table, once it has measured its width and drawn. An empty one draws its header row alone. */
async function tableOf(type: RetrievalType, { empty = false } = {}): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: LABELS[type] }, WAIT)
  if (!empty) await waitFor(() => expect(bodyRows(table).length).toBeGreaterThan(0), WAIT)
  return table
}

const MARK = /\s*rev\.\s*$/
const nameCell = (row: HTMLElement) => row.querySelector<HTMLElement>('[role="rowheader"]')!
const nameIn = (row: HTMLElement) => (nameCell(row).textContent ?? '').replace(MARK, '').trim()
const isMarked = (row: HTMLElement) => MARK.test(nameCell(row).textContent ?? '')
// The outcome comes first among the scrolled columns.
const resultIn = (row: HTMLElement) => row.querySelector('[role="cell"]')?.textContent?.trim()
// Less one: the name's header stands over no scrolled cell.
const cellUnder = (table: HTMLElement, header: string, row: HTMLElement) =>
  row.querySelectorAll('[role="cell"]')[headersOf(table).indexOf(header) - 1]?.textContent?.trim()
const nameColour = (row: HTMLElement) =>
  getComputedStyle(within(nameCell(row)).getByText(nameIn(row))).color
const namesOn = (table: HTMLElement) => bodyRows(table).map(nameIn).sort()

function rowNamed(table: HTMLElement, name: string): HTMLElement {
  const row = bodyRows(table).find((candidate) => nameIn(candidate) === name)
  if (row === undefined) throw new Error(`no row named ${name}`)
  return row
}

const headersOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole('columnheader')
    .map((header) => header.textContent)

/** How many rows are listed, mounted or not: the count takes in the header row. */
const listed = (table: HTMLElement) => Number(table.getAttribute('aria-rowcount')) - 1

const expectListed = (table: HTMLElement, count: number) =>
  waitFor(() => expect(listed(table)).toBe(count), WAIT)

async function expectFilters(): Promise<void> {
  for (const name of FILTERS) await expect(button(name)).toBeVisible()
}

/** One type of the scored capture: Q2 is absent, Q3 and two Q4s are live. */
async function expectSection(
  type: RetrievalType,
  rows: number,
  before: string[],
  after: string[],
): Promise<HTMLElement> {
  const table = await tableOf(type)
  await expect(headersOf(table)).toEqual([
    ...['Name', 'result', 'score', 'rank'],
    ...before,
    ...['Q1', 'Q3', 'Q4·1', 'Q4·2', 'blend'],
    ...after,
  ])
  await expect(listed(table)).toBe(rows)
  await expectFilters()
  await expectPressed('All', true)
  await expect(section()).toHaveTextContent(`pool ${rows} →`)
  return table
}

const scored = (type: RetrievalType) => <Harness build={() => CAPTURES.scored()} type={type} />

export const Entities: Story = {
  render: () => scored('entities'),
  play: async () => {
    await expectSection('entities', 4, ['kind · status'], ['age (ch.)', 'decay', 'keyword'])
    // This capture matched no keyword.
    await expect(queryButton('Keyword matches')).toBeNull()
  },
}

export const Lore: Story = {
  render: () => scored('lore'),
  play: async () => {
    await expectSection('lore', 2, ['priority'], ['pin', 'keyword'])
  },
}

export const Happenings: Story = {
  render: () => scored('happenings'),
  play: async () => {
    const inputs = ['age (ch.)', 'decay', 'pin', 'keyword', 'chapter']
    const table = await expectSection('happenings', 7, [], inputs)
    const result = (name: string) => resultIn(rowNamed(table, name))
    await expect(result('The ledger traded')).toBe('✓ seated')
    await expect(result('The long inquest')).toBe('over budget')
    await expect(result('The whole trial')).toBe('too large for the budget')
    await expect(nameColour(rowNamed(table, 'The ledger traded'))).toBe(OPEN_ROW_LIGHT.primary)
    await expect(nameColour(rowNamed(table, 'The long inquest'))).toBe(OPEN_ROW_LIGHT.muted)
  },
}

export const Threads: Story = {
  render: () => scored('threads'),
  play: async () => {
    await expectSection('threads', 2, ['status'], ['age (ch.)', 'decay'])
  },
}

export const ChapterSummaries: Story = {
  render: () => scored('chapters'),
  play: async () => {
    await expectSection('chapters', 2, ['chapter'], ['keyword'])
  },
}

/** A keyword match spends its type's budget and is in no pool, so the block says who the fifth is. */
export const SeatedByKeyword: Story = {
  render: () => <Harness build={() => CAPTURES.keyword()} type="entities" />,
  play: async () => {
    const table = await tableOf('entities')
    await expect(section()).toHaveTextContent('seated 5 (1 by keyword)')
    await userEvent.click(button('Seated'))
    await expectListed(table, 4)
    await expect(bodyRows(table).map(resultIn)).toEqual(Array(4).fill('✓ seated'))
  },
}

export const KeywordBlockOpensThroughTheView: Story = {
  render: () => (
    <Harness
      build={() => CAPTURES.keyword()}
      type="entities"
      view={{ rowFilter: 'seated', expanded: ['settings'] }}
    />
  ),
  play: async () => {
    await tableOf('entities')
    const block = button('Keyword matches')
    await expect(block).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(block)
    await waitFor(() => expect(block).toHaveAttribute('aria-expanded', 'true'), WAIT)
    await expect(screen.getByText('Ysolde')).toBeVisible()
    await expect(changes.mock.calls).toEqual([
      [{ section: 'entities', rowFilter: 'seated', expanded: ['settings', 'keyword:entities'] }],
    ])
  },
}

export const KeywordBlockStartsOpen: Story = {
  render: () => (
    <Harness build={() => CAPTURES.keyword()} type="lore" view={{ expanded: ['keyword:lore'] }} />
  ),
  play: async () => {
    await tableOf('lore')
    await expect(button('Keyword matches')).toHaveAttribute('aria-expanded', 'true')
    await expect(screen.getByText('Harbour dues')).toBeVisible()
    await expect(changes).not.toHaveBeenCalled()
  },
}

const MANY_MATCHES = Array.from({ length: 40 }, (_, i) => ({
  type: 'entities' as const,
  id: `en_match_${i}`,
  name: `Match ${i}`,
  terms: ['tide', 'ledger'],
  priority: i,
}))

/** Forty matches would push the table out of the box: the block scrolls inside a third of it. */
export const KeywordBlockLeavesTheTable: Story = {
  globals: PHONE,
  render: () => (
    <Harness
      build={() =>
        buildFixtureCapture({
          pools: { entities: 30 },
          keyword: { mode: 'inject', matches: MANY_MATCHES },
        })
      }
      type="entities"
      view={{ expanded: ['keyword:entities'] }}
    />
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const table = await tableOf('entities')
    const third = SECTION_HEIGHT / 3
    // The block and the gap under it.
    const taken = box(button('All')).top - box(button('Keyword matches')).top
    await expect(taken).toBeGreaterThan(third - 12)
    await expect(taken).toBeLessThan(third + 14)
    await expect(box(table).height).toBeGreaterThan(third)
    await expect(box(table).bottom).toBeLessThanOrEqual(box(section()).bottom)
    // Stored highest priority first, so the lowest is the last line.
    const last = screen.getByText('Match 0')
    await expectReaderCanScroll(last)
    last.scrollIntoView({ block: 'nearest' })
    await waitFor(() => {
      const { left, top, bottom } = box(last)
      expect(last.contains(document.elementFromPoint(left + 2, (top + bottom) / 2))).toBe(true)
    }, WAIT)
  },
}

/** Drawn, and under nothing else, where its text starts. */
function expectPainted(element: HTMLElement): void {
  const { left, top, height } = box(element)
  expect(element.contains(document.elementFromPoint(left + 4, top + height / 2))).toBe(true)
}

/** The box cutting `inside` off: the nearest one holding more than it shows. */
function clipperOf(inside: HTMLElement): HTMLElement {
  for (let at = inside.parentElement; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).overflowY !== 'visible' && at.scrollHeight > at.clientHeight) return at
  }
  throw new Error('Nothing cuts it off')
}

// A script scrolls a hidden overflow too, which a reader can't.
const expectReaderCanScroll = (inside: HTMLElement) =>
  expect(getComputedStyle(clipperOf(inside)).overflowY).toBe('auto')

/** Scrolls the box around a text to the text's end, where its last line is then painted. */
async function expectScrollsTo(last: HTMLElement): Promise<void> {
  await expectReaderCanScroll(last)
  last.scrollIntoView({ block: 'end' })
  await waitFor(() => {
    const { left, bottom } = box(last)
    expect(last.contains(document.elementFromPoint(left + 4, bottom - 6))).toBe(true)
  }, WAIT)
}

const BUSY = 'The database is locked.'
const LONG_DETAIL = 'The database is locked by another process. '.repeat(30).trim()

const failedWithMatches = (detail: string) => (): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: { entities: 30 },
    keyword: { mode: 'inject', matches: MANY_MATCHES },
    failure: { stage: 'rank_all', reason: 'unexpected', detail, afterRanking: true },
  })

function failedOnAPhone(height: number, detail: string, open: boolean): Story {
  const build = failedWithMatches(detail)
  return {
    globals: PHONE,
    render: () => (
      <Harness
        build={build}
        type="entities"
        view={{ expanded: open ? ['keyword:entities'] : [] }}
        height={height}
        notice={<FailedNotice payload={build()} capped />}
      />
    ),
  }
}

/** All of the funnel and the chips, and two rows under the header, inside the section. */
async function expectTableKeepsTwoRows(): Promise<void> {
  await waitForTier('phone', WAIT)
  const table = await tableOf('entities')
  const [first, second] = bodyRows(table)
  const header = table.querySelector<HTMLElement>('[role="columnheader"]')!
  for (const drawn of [
    screen.getByText(/^pool 30 →/),
    screen.getByText(/of 1,200 tokens/),
    ...FILTERS.map(button),
    header,
    nameCell(first!),
    nameCell(second!),
  ]) {
    expectPainted(drawn)
  }
  await expect(box(first!).top).toBeGreaterThanOrEqual(box(header).bottom)
  await expect(box(second!).bottom).toBeLessThanOrEqual(box(table).top + table.clientHeight)
  await expect(box(table).bottom).toBeLessThanOrEqual(box(section()).bottom)
}

/** Short of room, the notice and the open matches shrink and scroll; nothing else gives way. */
async function expectBothScroll(): Promise<void> {
  const third = box(section()).height / 3
  const notice = box(screen.getByTestId('probe-failed-notice'))
  // The block's own box, but for its border: from its toggle to the gap above the chips.
  const matches = box(button('All')).top - 12 - box(button('Keyword matches')).top
  for (const height of [notice.height, matches]) {
    await expect(height).toBeGreaterThanOrEqual(64)
    await expect(height).toBeLessThanOrEqual(third)
  }
  await expectScrollsTo(screen.getByText(/^Captured before it failed:/))
  await expectScrollsTo(screen.getByText('Match 0'))
}

export const NoticeAndMatchesLeaveTwoRows: Story = {
  ...failedOnAPhone(SECTION_HEIGHT, LONG_DETAIL, true),
  play: async () => {
    await expectTableKeepsTwoRows()
    await expectBothScroll()
  },
}

export const NoticeAndMatchesLeaveTwoRowsInAShortBox: Story = {
  ...failedOnAPhone(400, BUSY, true),
  play: async () => {
    await expectTableKeepsTwoRows()
    await expectBothScroll()
  },
}

/** Closed, the block is one tap target: the notice gives way for it too. */
export const ClosedMatchesStayWholeInAShortBox: Story = {
  ...failedOnAPhone(400, LONG_DETAIL, false),
  play: async () => {
    await expectTableKeepsTwoRows()
    const toggle = button('Keyword matches')
    const { left, top, bottom } = box(toggle)
    await expect(bottom - top).toBeGreaterThanOrEqual(44)
    for (const y of [top + 1, bottom - 1]) {
      await expect(toggle.contains(document.elementFromPoint(left + 4, y))).toBe(true)
    }
  },
}

/** As low as two rows still fit under a closed block: the notice gives up nearly all it has. */
export const TheNoticeGivesWayToTwoRows: Story = {
  ...failedOnAPhone(320, LONG_DETAIL, false),
  play: async () => {
    await expectTableKeepsTwoRows()
    await expect(box(screen.getByTestId('probe-failed-notice')).height).toBeLessThan(20)
  },
}

/** A good capture's notice draws nothing, and leaves no gap where it would have been. */
export const ANoticeThatDrawsNothingTakesNoRoom: Story = {
  render: () => (
    <Harness
      build={() => CAPTURES.light()}
      type="lore"
      notice={<FailedNotice payload={CAPTURES.light()} capped />}
    />
  ),
  play: async () => {
    await tableOf('lore')
    await expect(box(screen.getByText(/^pool 2 →/)).top - box(section()).top).toBeCloseTo(12, 0)
  },
}

/** The mark and the filter are one rule: the rows the bypass exempted, not every bypassed one. */
export const RevivedMarksWhatItsFilterKeeps: Story = {
  render: () => <Harness build={() => CAPTURES.revived()} type="happenings" />,
  play: async () => {
    const exempted = ['The first promise', 'The letter was written', 'The old vow']
    const table = await tableOf('happenings')
    await expectListed(table, 7)
    await expect(bodyRows(table)).toHaveLength(7)
    await expect(bodyRows(table).filter(isMarked).map(nameIn).sort()).toEqual(exempted)
    await expect(resultIn(rowNamed(table, 'A stall closed'))).toBe('below threshold')
    // Its button's name on web, and all TalkBack hears of the row.
    await expect(
      within(rowNamed(table, 'The first promise')).getByRole('button'),
    ).toHaveAccessibleName('The first promise, revived, seated, score 0.11, rank 5')

    await userEvent.click(button('Revived'))
    await expectListed(table, 3)
    await expect(namesOn(table)).toEqual(exempted)
  },
}

const atTheEnd = async (table: HTMLElement): Promise<HTMLElement> => {
  table.scrollTop = table.scrollHeight
  await waitFor(
    () =>
      expect(bodyRows(table).at(-1)).toHaveAttribute('aria-rowindex', String(listed(table) + 1)),
    WAIT,
  )
  return bodyRows(table).at(-1)!
}

export const CutRowsComeLast: Story = {
  render: () => <Harness build={() => CAPTURES.preFilterTail()} type="happenings" />,
  play: async () => {
    const table = await tableOf('happenings')
    await expect(listed(table)).toBe(230)
    await expect(resultIn(bodyRows(table)[0]!)).toBe('✓ seated')
    await expect(resultIn(await atTheEnd(table))).toBe('cut before ranking')
  },
}

/** lists.md → Empty list / table state: the filters and the header row stay. */
export const EmptyPool: Story = {
  render: () => <Harness build={() => CAPTURES.firstTurn()} type="lore" />,
  play: async () => {
    const table = await tableOf('lore', { empty: true })
    await expect(await screen.findByText('There was nothing to rank.', {}, WAIT)).toBeVisible()
    await expect(within(table).getByRole('columnheader', { name: 'Q1' })).toBeVisible()
    await expect(listed(table)).toBe(0)
    await expectFilters()
    await expect(section()).toHaveTextContent('pool 0 →')
  },
}

export const FilterWithNoMatch: Story = {
  render: () => <Harness build={() => CAPTURES.light()} type="lore" />,
  play: async () => {
    const table = await tableOf('lore')
    await userEvent.click(button('Revived'))
    await expect(await screen.findByText('No rows match this filter.', {}, WAIT)).toBeVisible()
    await expect(screen.queryByText('There was nothing to rank.')).toBeNull()
    await expect(listed(table)).toBe(0)
    await expect(within(table).getByRole('columnheader', { name: 'Q1' })).toBeVisible()
    await expectFilters()
    await expect(section()).toHaveTextContent('pool 2 →')
  },
}

const NEVER_RANKED = 'Nothing was ranked for this type: retrieval failed first.'
const NOTICE = 'The notice above'

/** Its zeros are no result, so nothing is drawn that would read as one. */
export const NeverRanked: Story = {
  render: () => (
    <Harness
      build={() => CAPTURES.failedAt('happenings_pool')}
      type="lore"
      view={{ expanded: ['keyword:lore'] }}
      notice={<Text>{NOTICE}</Text>}
    />
  ),
  play: async () => {
    const line = await screen.findByText(NEVER_RANKED, {}, WAIT)
    await expect(line).toBeVisible()
    await expect(box(screen.getByText(NOTICE)).bottom).toBeLessThanOrEqual(box(line).top)
    // The notice and the line: no funnel, filter, table, nor a block for the matches it hasn't.
    await expect(section().textContent).toBe(`${NOTICE}${NEVER_RANKED}`)
    await expect(within(section()).queryAllByRole('button')).toEqual([])
    await expect(screen.queryByRole('table')).toBeNull()
  },
}

const failedOverACutMatch = () =>
  buildFixtureCapture({
    budgets: { lore: 20 },
    keyword: {
      mode: 'inject',
      matches: [
        { type: 'lore', id: 'lo_cut', name: 'Harbour dues', terms: ['tithe'], priority: 30 },
      ],
    },
    failure: { stage: 'happenings_pool', reason: 'unexpected', detail: BUSY },
  })

/** `Selected` lists the seated matches alone, so a cut one has nowhere else to show. */
export const NeverRankedShowsItsMatches: Story = {
  render: () => (
    <Harness
      build={failedOverACutMatch}
      type="lore"
      view={{ expanded: ['settings'] }}
      notice={<Text>{NOTICE}</Text>}
    />
  ),
  play: async () => {
    const line = await screen.findByText(NEVER_RANKED, {}, WAIT)
    const block = button('Keyword matches')
    await expect(block).toHaveAttribute('aria-expanded', 'false')
    await expect(within(block).getByText('1 cut')).toBeVisible()
    await expect(box(screen.getByText(NOTICE)).bottom).toBeLessThanOrEqual(box(block).top)
    await expect(box(block).bottom).toBeLessThanOrEqual(box(line).top)
    await expect(screen.queryByText('Harbour dues')).toBeNull()

    await userEvent.click(block)
    await expect(await screen.findByText('Harbour dues', {}, WAIT)).toBeVisible()
    await expect(block).toHaveAttribute('aria-expanded', 'true')
    await expect(changes.mock.calls).toEqual([
      [{ section: 'lore', rowFilter: 'all', expanded: ['settings', 'keyword:lore'] }],
    ])
    await expect(screen.queryByRole('table')).toBeNull()
  },
}

/** The same capture ranked its chapters before the fault. */
export const RankedBeforeTheFault: Story = {
  render: () => (
    <Harness
      build={() => CAPTURES.failedAt('happenings_pool')}
      type="chapters"
      notice={<Text>{NOTICE}</Text>}
    />
  ),
  play: async () => {
    const table = await tableOf('chapters')
    await expect(bodyRows(table).map(resultIn)).toContain('✓ seated')
    await expect(box(screen.getByText(NOTICE)).bottom).toBeLessThanOrEqual(
      box(screen.getByText(/^pool 2 →/)).top,
    )
    await expect(screen.queryByText(NEVER_RANKED)).toBeNull()
  },
}

/** The failed notice says the keyword matches were captured, so a ranked type still shows its own. */
export const RankedInAFailedCapture: Story = {
  render: () => <Harness build={() => CAPTURES.failedAfterRanking()} type="entities" />,
  play: async () => {
    await tableOf('entities')
    await userEvent.click(button('Keyword matches'))
    await expect(await screen.findByText('Tobb', {}, WAIT)).toBeVisible()
  },
}

/** The filter is one value for all five tables, and no key of the view is the section's to drop. */
export const FilterGoesOutInAWholeView: Story = {
  render: () => (
    <Harness build={() => CAPTURES.light()} type="lore" view={{ expanded: ['settings'] }} />
  ),
  play: async () => {
    await tableOf('lore')
    await userEvent.click(button('Dropped'))
    await expect(changes.mock.calls).toEqual([
      [{ section: 'lore', rowFilter: 'dropped', expanded: ['settings'] }],
    ])
    await expectPressed('Dropped', true)
    await expectPressed('All', false)
  },
}

const withStaleRows = (): ProbeCapturePayload => ({
  ...CAPTURES.scored(),
  stale_counts: { entities: 1, lore: 2, happenings: 3, threads: 4, chapters: 5 },
})

export const FunnelCountsThePoolUnderAnyFilter: Story = {
  render: () => <Harness build={withStaleRows} type="happenings" view={{ rowFilter: 'seated' }} />,
  play: async () => {
    const table = await tableOf('happenings')
    await expectListed(table, 5)
    await expect(section()).toHaveTextContent('pool 7 → kept 7 → above threshold 7 → seated 5')
    await expect(section()).toHaveTextContent(
      '2 skipped for budget · 3 left out, no fresh embedding',
    )
  },
}

export const UnknownFilterFallsBackToTheFirst: Story = {
  render: () => (
    <Harness build={() => CAPTURES.light()} type="lore" view={{ rowFilter: 'changes' }} />
  ),
  play: async () => {
    const table = await tableOf('lore')
    await expectPressed('All', true)
    await expect(listed(table)).toBe(2)
  },
}

const HANDED_FILTERS: readonly RowFilterOption[] = [
  {
    id: 'dropped',
    label: 'Under the minimum',
    keep: (row) => shown(row).drop_reason === 'below_threshold',
    emptyText: 'Every row cleared it.',
  },
  { id: 'revived', label: 'Out of a hundred', keep: () => false, emptyText: 'None of a hundred.' },
]

/** Its own chips alone, with the words each has for no match. */
export const DrawsTheFiltersItIsHanded: Story = {
  render: () => (
    <Harness build={() => CAPTURES.light()} type="lore" filterOptions={HANDED_FILTERS} />
  ),
  play: async () => {
    const table = await tableOf('lore')
    await expectPressed('Under the minimum', true)
    await expect(namesOn(table)).toEqual(['Harbour tolls'])
    await expect(queryButton('All')).toBeNull()
    await userEvent.click(button('Out of a hundred'))
    await expect(await screen.findByText('None of a hundred.', {}, WAIT)).toBeVisible()
  },
}

function withNoHappeningsBudget(payload: ProbeCapturePayload): TypeSectionData {
  const { happenings } = simulateCapture(payload, { budgets: { happenings: 0 } }).types
  if (happenings.status !== 'simulated') throw new Error(`refused: ${happenings.reason}`)
  const ranker = { ...payload.params.ranker, chapterBoost: 1.75 }
  return { rows: happenings.rows, funnel: happenings.funnel, ranker }
}

/** Handed rows, a funnel and ranker values, it draws those and not the capture's. */
export const DrawsTheDataItIsHanded: Story = {
  render: () => (
    <Harness build={() => CAPTURES.scored()} type="happenings" data={withNoHappeningsBudget} />
  ),
  play: async () => {
    const table = await tableOf('happenings')
    await expect(resultIn(rowNamed(table, 'The ledger traded'))).toBe('too large for the budget')
    await expect(section()).toHaveTextContent('0 of 0 tokens')
    // The capture's own rows skip two.
    await expect(section()).toHaveTextContent('7 skipped for budget')
    const boosted = rowNamed(table, 'The archive sealed')
    await expect(cellUnder(table, 'chapter', boosted)).toBe('× 1.75')
    const dialog = await openByName('happenings', 'The archive sealed')
    const boost = linesOf(dialog, 'Score, step by step').find(
      ([words]) => words === 'Chapter boost',
    )
    await expect(boost?.[1]).toBe('× 1.75')
    await userEvent.click(button(CLOSE))
    await expectNoDialog()
    await userEvent.click(button('Seated'))
    await expectListed(table, 0)
  },
}

const withNoMinimum = (payload: ProbeCapturePayload): TypeSectionData => ({
  rows: rowsOf(payload.pools.happenings),
  funnel: payload.funnels.happenings,
  ranker: { ...payload.params.ranker, minScoreThreshold: 0 },
})

/** No row is under a minimum of 0, so the bypass exempted none, whatever the captured one was. */
export const RevivedFollowsTheHandedMinimum: Story = {
  render: () => <Harness build={() => CAPTURES.revived()} type="happenings" data={withNoMinimum} />,
  play: async () => {
    const table = await tableOf('happenings')
    await expect(bodyRows(table).filter(isMarked)).toEqual([])
    const dialog = await openByName('happenings', 'The first promise')
    await expect(within(dialog).queryByText(/^Exempted from the threshold/)).toBeNull()
    await userEvent.click(button(CLOSE))
    await expectNoDialog()
    await userEvent.click(button('Revived'))
    await expectListed(table, 0)
  },
}

/** Where every element outside the table is drawn. */
const placesBeside = (table: HTMLElement): string[] =>
  Array.from(section().querySelectorAll('*'))
    .filter((element) => !table.contains(element) && !element.contains(table))
    .map((element) => {
      const { left, top } = box(element)
      return `${element.textContent} ${left},${top}`
    })

const mountedRows = (table: HTMLElement) => table.querySelectorAll('[role="row"]').length

/** Sideways and down, the table alone moves, its name column stays, and it mounts a window. */
async function expectOnlyTheTableMoves(): Promise<void> {
  const table = await tableOf('happenings')
  await expect(listed(table)).toBe(1250)
  await expect(table.querySelectorAll('[role="columnheader"]')).toHaveLength(16)
  const beside = placesBeside(table)
  await expect(beside.some((place) => place.startsWith('pool 1,250'))).toBe(true)
  await expect(beside.some((place) => place.startsWith('Revived'))).toBe(true)
  const nameLeft = box(nameCell(bodyRows(table)[0]!)).left
  await expect(mountedRows(table)).toBeLessThan(100)

  table.scrollLeft = table.scrollWidth
  await expect(table.scrollLeft).toBe(table.scrollWidth - table.clientWidth)
  // Far enough that a name scrolling with the columns would show in its left edge below.
  await expect(table.scrollLeft).toBeGreaterThan(100)
  for (const [top, past] of [
    [table.scrollHeight / 2, 600],
    [table.scrollHeight, 1240],
  ] as const) {
    table.scrollTop = top
    await waitFor(() => {
      const last = bodyRows(table).at(-1)!
      expect(Number(last.getAttribute('aria-rowindex'))).toBeGreaterThan(past)
      expect(box(last).bottom).toBeGreaterThan(box(table).bottom - 60)
    }, WAIT)
    await expect(mountedRows(table)).toBeLessThan(100)
    await expect(box(nameCell(bodyRows(table).at(-1)!)).left).toBeCloseTo(nameLeft, 1)
  }
  await expect(placesBeside(table)).toEqual(beside)
}

const fullScale = (width?: number) => (
  <Harness build={() => CAPTURES.fullScale()} type="happenings" width={width} />
)

export const FullScaleOnPhone: Story = {
  globals: PHONE,
  render: () => fullScale(),
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectOnlyTheTableMoves()
  },
}

export const FullScaleOnTablet: Story = {
  globals: TABLET,
  render: () => fullScale(),
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectOnlyTheTableMoves()
  },
}

/** In 720 px, since the sixteen columns fit a desktop's whole width and nothing would scroll. */
export const FullScaleOnDesktop: Story = {
  render: () => fullScale(720),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOnlyTheTableMoves()
  },
}

/** Name, result and score, before any sideways scroll. Compact, where only the floor is 44 px. */
export const LeadColumnsFitAPhone: Story = {
  globals: { ...PHONE, density: 'compact' },
  render: () => <Harness build={() => CAPTURES.keyword()} type="entities" />,
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    const table = await tableOf('entities')
    const row = bodyRows(table)[0]!
    const [result, score] = Array.from(row.querySelectorAll<HTMLElement>('[role="cell"]'))
    await expect(table.scrollLeft).toBe(0)
    // Edge to edge: the section's inset is the text's above it, not the table's.
    await expect(box(table).left).toBe(0)
    await expect(table.clientWidth).toBe(window.innerWidth)
    await expect(box(nameCell(row)).left).toBe(0)
    await expect(box(result!).left).toBeGreaterThanOrEqual(box(nameCell(row)).right)
    await expect(resultIn(row)).toBe('✓ seated')
    await expect(score!.textContent).toMatch(/^0\.\d\d$/)
    await expect(box(score!).right).toBeLessThanOrEqual(table.clientWidth)

    await expect(box(row).height).toBeGreaterThanOrEqual(44)
    await expect(box(button('Keyword matches')).height).toBeGreaterThanOrEqual(44)
  },
}

export const FilterReturnsTheRowsToTheTop: Story = {
  render: () => fullScale(720),
  play: async () => {
    const table = await tableOf('happenings')
    table.scrollLeft = 200
    await atTheEnd(table)
    await userEvent.click(button('Dropped'))
    await waitFor(() => expect(listed(table)).toBeLessThan(1250), WAIT)
    await waitFor(() => expect(table.scrollTop).toBe(0), WAIT)
    await expect(table.scrollLeft).toBe(200)
  },
}

/** The row the first Tab after the filters reaches, opened by Enter, scrolled away, and closed. */
async function expectFocusReturns(opened: () => Promise<unknown>): Promise<void> {
  // Held, since a modal drawer hides the page behind it from role queries.
  const table = await tableOf('happenings')
  button('Revived').focus()
  await userEvent.tab()
  const row = document.activeElement?.closest<HTMLElement>('[role="row"]')
  await expect(row).toHaveAttribute('aria-rowindex', '2')
  const name = nameIn(row!)
  await userEvent.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog', { name }, WAIT)
  await opened()
  // The phone Sheet takes no focus as it opens: without this the row's button would still hold it.
  ;(document.activeElement as HTMLElement).blur()

  await atTheEnd(table)
  await expect(row!.isConnected).toBe(true)
  await expect(box(row!).bottom).toBeLessThan(box(table).top)
  await pause(REST_MS)
  await expect(dialog).toBeVisible()

  await userEvent.keyboard('{Escape}')
  await expectNoDialog()
  await waitFor(() => {
    const target = rowNamed(table, name)
    expect(document.activeElement).toBe(nameCell(target).querySelector('button'))
    expect(box(target).top).toBeGreaterThanOrEqual(box(table).top)
  }, WAIT)
}

export const FocusReturnsFromTheDrawer: Story = {
  render: () => fullScale(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectFocusReturns(async () => {})
  },
}

export const FocusReturnsFromThePhoneSheet: Story = {
  globals: PHONE,
  render: () => fullScale(),
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectFocusReturns(sheetAtRest)
  },
}

/** A press on any cell opens the row. A mouse focuses nothing, so the close finds the row by key. */
export const APressOnAnyCellOpensTheRow: Story = {
  render: () => scored('happenings'),
  play: async () => {
    const table = await tableOf('happenings')
    const row = bodyRows(table)[1]!
    const name = nameIn(row)
    await userEvent.click(row.querySelector('[role="cell"]')!)
    await expect(await screen.findByRole('dialog', { name }, WAIT)).toBeVisible()
    // The open row is the section's own: the view, which outlives the hub, never hears of it.
    await expect(changes).not.toHaveBeenCalled()
    await userEvent.click(button(CLOSE))
    await expectNoDialog()
    await waitFor(
      () =>
        expect(document.activeElement).toBe(
          nameCell(rowNamed(table, name)).querySelector('button'),
        ),
      WAIT,
    )
  },
}

async function openByName(type: RetrievalType, name: string): Promise<HTMLElement> {
  const table = await tableOf(type)
  await userEvent.click(nameCell(rowNamed(table, name)))
  return screen.findByRole('dialog', { name }, WAIT)
}

/** Each line of one of the Sheet's lists, as the texts of its cells. */
const linesOf = (dialog: HTMLElement, list: string): (string | undefined)[][] =>
  within(within(dialog).getByRole('list', { name: list }))
    .getAllByRole('listitem')
    .map((line) => Array.from(line.children, (cell) => cell.textContent?.trim()))

/** The Sheet's result agrees with the row's mark. */
export const TheSheetExplainsARevivedRow: Story = {
  render: () => <Harness build={() => CAPTURES.revived()} type="happenings" />,
  play: async () => {
    const dialog = await openByName('happenings', 'The first promise')
    await expect(
      within(dialog).getByText('Exempted from the threshold: its similarity is at least 0.85.'),
    ).toBeVisible()
  },
}

/** Only lore takes a pin boost, and the Sheet reads the type off the row. */
export const TheSheetScoresByTheType: Story = {
  render: () => scored('lore'),
  play: async () => {
    const dialog = await openByName('lore', 'The river rights')
    await expect(linesOf(dialog, 'Score, step by step')).toContainEqual([
      'Pin of 0.29',
      '× 1.07',
      '0.53',
    ])
  },
}

const withAHigherMinimum = (payload: ProbeCapturePayload): TypeSectionData => ({
  rows: rowsOf(payload.pools.lore),
  funnel: payload.funnels.lore,
  ranker: { ...payload.params.ranker, minScoreThreshold: 0.3 },
})

export const TheSheetReadsTheHandedRanker: Story = {
  render: () => <Harness build={() => CAPTURES.scored()} type="lore" data={withAHigherMinimum} />,
  play: async () => {
    const dialog = await openByName('lore', 'The river rights')
    const after = linesOf(dialog, 'Diversity and rank').find(
      ([words]) => words === 'Score after diversity',
    )
    await expect(after?.[1]).toBe('minimum 0.300')
  },
}

const hub = stubNavigation(true)

/** Another screen over the hub closes the Sheet, takes no focus back, and doesn't reopen it. */
export const CoveredHubClosesTheSheet: Story = {
  beforeEach: () => {
    hub.reset(true)
  },
  render: () => (
    <NavigationContext.Provider value={hub.value as never}>
      {scored('happenings')}
    </NavigationContext.Provider>
  ),
  play: async () => {
    const table = await tableOf('happenings')
    await userEvent.click(bodyRows(table)[0]!.querySelector('[role="cell"]')!)
    await screen.findByRole('dialog', {}, WAIT)
    hub.emit('blur')
    await expectNoDialog()
    await pause(REST_MS)
    await expect(table.contains(document.activeElement)).toBe(false)
    hub.emit('focus')
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

// No pass writes this: a pool holds one row per id, and only the simulator proves it.
const twins = () =>
  buildFixtureCapture({
    queries: { digest: true, summary: true, emitted: [] },
    rows: {
      lore: [
        { id: 'lo_a', name: 'The first twin', sims: [0.7, 0.7, 0.7] },
        { id: 'lo_b', name: 'The second twin', sims: [0.6, 0.6, 0.6] },
      ],
    },
    patch: (payload) => ({
      ...payload,
      pools: {
        ...payload.pools,
        lore: payload.pools.lore.map((row) => ({ ...row, target_id: 'lo_twin' })),
      },
    }),
  })

export const RepeatedIdsKeepTheirOwnRows: Story = {
  render: () => <Harness build={twins} type="lore" />,
  play: async () => {
    const table = await tableOf('lore')
    await expect(bodyRows(table).map(nameIn)).toEqual(['The first twin', 'The second twin'])
    await userEvent.click(rowNamed(table, 'The second twin').querySelector('[role="cell"]')!)
    await expect(await screen.findByRole('dialog', { name: 'The second twin' }, WAIT)).toBeVisible()
    await expect(consoleErrors.filter((line) => line.includes('same key'))).toEqual([])
  },
}

const entitiesUnder =
  (edit: SimulationEdit) =>
  (payload: ProbeCapturePayload): TypeSectionData => {
    const outcome = outcomeOf(payload, edit)
    if (outcome.kind !== 'result') throw new Error(`no result: ${outcome.kind}`)
    const { entities } = outcome.result.types
    if (entities.status !== 'simulated') throw new Error('entities was refused')
    return { rows: entities.rows, funnel: entities.funnel, ranker: outcome.ranker }
  }

/** The fill of each tone layer in a row: over the row, then in its name cell. */
const tintsOf = (row: HTMLElement): string[] =>
  Array.from(row.querySelectorAll('[aria-hidden]'), (layer) => getComputedStyle(layer))
    .filter(({ opacity }) => opacity === '0.12')
    .map(({ backgroundColor }) => backgroundColor)

const isDropped = (row: HTMLElement) => within(row).queryByText('DROPPED') !== null
// Default Light's `--danger`.
const DANGER = 'rgb(220, 38, 38)'

/** `Changes only` lists the two rows the edit dropped; under `All` nothing else is marked. */
export const AResultMarksWhatTheEditDropped: Story = {
  globals: { ...DESKTOP, theme: 'default-light' },
  render: () => (
    <Harness
      build={SIM_CASES.dropTwo.payload}
      type="entities"
      view={{ rowFilter: 'changes' }}
      data={entitiesUnder(SIM_CASES.dropTwo.edit)}
      compared
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const table = await tableOf('entities')
    const chips = Array.from(section().querySelectorAll('[aria-pressed]'))
    await expect(chips.map((chip) => chip.textContent)).toEqual(['Changes only', ...FILTERS])
    await expectPressed('Changes only', true)
    await expectListed(table, 2)
    await expect(bodyRows(table)).toHaveLength(2)
    for (const row of bodyRows(table)) {
      await expect(isDropped(row)).toBe(true)
      await waitFor(() => expect(tintsOf(row)).toEqual([DANGER, DANGER]), WAIT)
      await expect(nameColour(row)).toBe(OPEN_ROW_LIGHT.primary)
      // Tall in a container as wide as the desktop's.
      await expect(box(row).height).toBe(44)
    }

    await userEvent.click(button('All'))
    await waitFor(() => expect(listed(table)).toBeGreaterThan(2), WAIT)
    const rest = bodyRows(table).filter((row) => !isDropped(row))
    await expect(rest.length).toBeGreaterThan(0)
    await expect(rest.flatMap(tintsOf)).toEqual([])
  },
}

/** By the prop, never by what a row holds: the same rows with nothing compared are inspect's. */
export const ASimulatedRowAloneDrawsNoMark: Story = {
  render: () => (
    <Harness
      build={SIM_CASES.dropTwo.payload}
      type="entities"
      data={entitiesUnder(SIM_CASES.dropTwo.edit)}
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const table = await tableOf('entities')
    await expect(bodyRows(table).filter(isDropped)).toEqual([])
    await expect(bodyRows(table).flatMap(tintsOf)).toEqual([])
    for (const row of bodyRows(table)) await expect(box(row).height).toBe(28)
    await expect(queryButton('Changes only')).toBeNull()
  },
}

/** No result to draw: the reason stands alone, over the matches, which show nowhere else. */
export const ARefusedTypeKeepsItsKeywordMatches: Story = {
  render: () => (
    <Harness
      build={() => CAPTURES.keyword()}
      type="entities"
      view={{ rowFilter: 'changes' }}
      refused={<Text>{NOTICE}</Text>}
    />
  ),
  play: async () => {
    const notice = await screen.findByText(NOTICE, {}, WAIT)
    const block = button('Captured matches')
    // Whose seats they are: the refused edit seated none.
    await expect(block).toHaveTextContent(/^Captured matches1 seated · 2 cut$/)
    await expect(box(notice).bottom).toBeLessThanOrEqual(box(block).top)
    // No chip beside it, no funnel line and no table.
    await expect(within(section()).getAllByRole('button')).toHaveLength(1)
    await expect(section()).not.toHaveTextContent(/pool \d/)
    await expect(section()).not.toHaveTextContent(NEVER_RANKED)
    await expect(screen.queryByRole('table')).toBeNull()
    await userEvent.click(block)
    await expect(await screen.findByText('Ysolde', {}, WAIT)).toBeVisible()
  },
}

export const ARefusedTypeWithNoMatchIsItsReasonAlone: Story = {
  render: () => (
    <Harness build={() => CAPTURES.scored()} type="happenings" refused={<Text>{NOTICE}</Text>} />
  ),
  play: async () => {
    await expect(await screen.findByText(NOTICE, {}, WAIT)).toBeVisible()
    await expect(section().textContent).toBe(NOTICE)
  },
}
