import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { externalCell } from '@/components/story-settings/external-cell'
import { waitForTier } from '@/hooks/tier-probe'
import { configureDiagnosticsGate, turnCaptureSink, useDiagnosticsStore } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { diagnosticsHubStore } from '@/lib/stores'

import { groupTurns } from './group-turns'
import { treeItems } from './tree-items'
import { TreePane } from './tree-pane'
import { TurnTree } from './turn-tree'
import { useBranchTurns } from './use-branch-turns'
import type { BoundariesRead } from './use-turn-boundaries'
import { atTime, T0 } from '../stories/at-time'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { box, centre, spread } from '../stories/row-frame'
import {
  button,
  expectAtTheTop,
  expectPressed,
  expectText,
  findButton,
  listScroller,
  pause,
  PHONE,
  queryButton,
  resetHub,
  REST_MS,
  TabFrame,
  WAIT,
} from '../stories/tab-plays'
import { recordRun, storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

const TURN_ROW = 'diagnostics-turn-row'
const RUN_ROW = 'diagnostics-run-row'
const ENTRY_46 = 'entry_46'
const ENTRY_47 = 'entry_47'
const TURN_47 = 'br_main:entry_47'

const storyRead = externalCell<BoundariesRead | null>(null)

/** Whether the pane is told it shows, as the tab tells it while a phone's detail covers it. */
const paneVisible = externalCell(true)

/** A read issued at `issuedAt` that found these entries, at these positions. */
function readOf(positions: Readonly<Record<string, number>>, issuedAt: number): BoundariesRead {
  const rows = Object.entries(positions).map(
    ([entryId, position]): TurnBoundary => ({
      entryId,
      position,
      kind: 'ai_reply',
      createPosition: position * 10,
      createActionId: `act_${entryId}`,
    }),
  )
  return { issuedAt, rows, byId: new Map(rows.map((row) => [row.entryId, row])) }
}

/** A reply, the classifier pass after it and the close it chained, all on entry 47. */
function recordTurn47(): void {
  recordRun(
    storyRun({
      actionId: 'act_a1a1a1',
      kind: 'per-turn',
      anchorEntryId: ENTRY_47,
      targetEntryId: ENTRY_47,
      startedAt: T0,
      endedAt: T0 + 8400,
    }),
  )
  recordRun(
    storyRun({
      actionId: 'act_b2b2b2',
      kind: 'periodic-classifier',
      anchorEntryId: ENTRY_47,
      targetEntryId: undefined,
      summary: { kind: 'periodic-classifier', fromPosition: 44, toPosition: 47 },
      startedAt: T0 + 9000,
      endedAt: T0 + 10_200,
    }),
  )
  recordRun(
    storyRun({
      actionId: 'act_c3c3c3',
      kind: 'chapter-close',
      anchorEntryId: ENTRY_47,
      targetEntryId: undefined,
      summary: { kind: 'chapter-close', chapterId: 'chapter_3', sequenceNumber: 3 },
      startedAt: T0 + 11_000,
      endedAt: T0 + 423_000,
    }),
  )
}

/** A run that ended with no entry: a turn of its own, newer than turn 47. */
function recordStray(actionId: string, outcome: 'aborted' | 'failed', outcomeReason: string): void {
  recordRun(
    storyRun({
      actionId,
      kind: 'per-turn',
      anchorEntryId: undefined,
      targetEntryId: undefined,
      startedAt: T0 + 500_000,
      endedAt: T0 + 501_000,
      outcome,
      outcomeReason,
    }),
  )
}

function beginReply(actionId: string, startedAt: number): void {
  atTime(startedAt, () =>
    turnCaptureSink.beginTurn({ actionId, kind: 'per-turn', branchId: TURN_BRANCH }),
  )
}

function TreeHarness() {
  const captures = useDiagnosticsStore((state) => state.turnCaptures)
  const slot = diagnosticsHubStore.useHub((state) => state.slots.turns)
  const read = useSyncExternalStore(storyRead.subscribe, storyRead.get)
  return (
    <TabFrame>
      <View className="min-h-0 w-full max-w-[340px] flex-1">
        <TurnTree
          items={treeItems(groupTurns(captures, TURN_BRANCH), slot)}
          read={read}
          focusKey={slot.focusKey}
        />
      </View>
    </TabFrame>
  )
}

const meta: Meta<typeof TreeHarness> = {
  title: 'Compounds/Diagnostics/Inspector/TurnTree',
  component: TreeHarness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    resetHub()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    storyRead.set(null)
    paneVisible.set(true)
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof TreeHarness>

const slotNow = () => diagnosticsHubStore.getHub().slots.turns
const turnRows = (): HTMLElement[] => screen.queryAllByTestId(TURN_ROW)
const runRows = (): HTMLElement[] => screen.queryAllByTestId(RUN_ROW)

function rowShowing(rows: HTMLElement[], text: string): HTMLElement {
  const row = rows.find((el) => el.textContent?.includes(text))
  if (row === undefined) throw new Error(`no row showing ${text}`)
  return row
}

const findTurn = (text: string) => waitFor(() => rowShowing(turnRows(), text), WAIT)
const findRun = (text: string) => waitFor(() => rowShowing(runRows(), text), WAIT)
const expectRuns = (count: number) => waitFor(() => expect(runRows()).toHaveLength(count), WAIT)

/** The header's own press, told from its chevron or open action by the clock in its name. */
const headerPress = (header: HTMLElement) =>
  within(header).getByRole('button', { name: /\d\d:\d\d:\d\d/ })
const runPress = (row: HTMLElement) => within(row).getByRole('button')
const control = (row: HTMLElement, name: string) => within(row).getByRole('button', { name })
const mark = (row: HTMLElement, name: string) => within(row).getByRole('img', { name })
const marks = (row: HTMLElement) =>
  within(row)
    .getAllByRole('img')
    .map((dot) => dot.getAttribute('aria-label'))

const expectWhole = (text: HTMLElement) =>
  expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth)

/** The path of a control's icon: what tells one lucide glyph from another in the DOM. */
const glyph = (element: HTMLElement) => element.querySelector('svg path')?.getAttribute('d')
const CHEVRON_RIGHT = 'm9 18 6-6-6-6'
const CHEVRON_DOWN = 'm6 9 6 6 6-6'

const hitAt = (x: number, y: number) =>
  document.elementFromPoint(x, y)?.closest('[role="button"]') ?? null

/** An arrival the tab holds, as a dead end does: a press in the tree ends it. */
async function holdArrival(): Promise<void> {
  await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_gone' }, HUB_STORY_DB)
  await expect(diagnosticsHubStore.getHub().arrival).not.toBeNull()
}

const expectArrivalEnded = () => expect(diagnosticsHubStore.getHub().arrival).toBeNull()

/** One turn holds a reply, a pass and a close; a run that made no entry is a turn of its own. */
export const ATurnListsItsRuns: Story = {
  play: async () => {
    recordTurn47()
    recordStray('act_d4d4d4', 'aborted', 'the stream closed\nat ProviderStream.read')
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))

    const header = await findTurn('entry #47')
    await expect(turnRows()).toHaveLength(2)
    await expect(runRows()).toHaveLength(0)
    const stray = turnRows()[0]!
    await expect(within(stray).getByText('no entry')).toBeVisible()
    await expect(within(stray).getByText('1 run')).toBeVisible()
    // The clock is the earliest run's; the header says nothing of its own but its runs' outcomes.
    await expect(headerPress(header)).toHaveAccessibleName(
      'entry #47 14:02:17 completed completed completed 3 runs',
    )

    await userEvent.click(headerPress(header))
    await expectRuns(3)
    const [reply, pass, close] = runRows()
    await expect(within(reply!).getByText('per-turn')).toBeVisible()
    await expect(within(reply!).getByText('8.40s')).toBeVisible()
    await expect(within(reply!).getByText('→ entry #47')).toBeVisible()
    await expect(runPress(reply!)).toHaveAccessibleName(
      'completed per-turn 8.40s entry #47 act_a1a1a1',
    )
    await expect(within(reply!).getByText('a1a1a1')).toBeVisible()
    await expect(within(pass!).getByText('classifier')).toBeVisible()
    await expect(within(pass!).getByText('1.20s')).toBeVisible()
    await expect(within(close!).getByText('chapter close')).toBeVisible()
    await expect(within(close!).getByText('412s')).toBeVisible()

    const summaries = [
      within(reply!).getByText('→ entry #47'),
      within(pass!).getByText('#44–47'),
      within(close!).getByText('ch. 3'),
    ]
    for (const summary of summaries) await expectWhole(summary)
    await expect(spread(summaries.map((summary) => box(summary).left))).toBeLessThan(0.5)
    // Each kind takes one line, so no run row stands taller than another.
    await expect(spread([reply!, pass!, close!].map((row) => row.offsetHeight))).toBe(0)

    await userEvent.click(control(stray, 'Expand turn'))
    const aborted = await findRun('the stream closed')
    const reason = within(aborted).getByText('the stream closed')
    await expect(reason).toHaveClass('italic', 'text-fg-muted')
    await expect(aborted).not.toHaveTextContent('ProviderStream')
    await expect(mark(aborted, 'aborted')).toBeVisible()
    await expect(mark(aborted, 'aborted')).toHaveClass('bg-warning-mark')

    // A long reason is cut to its line, and a run with nothing to say keeps its id at the edge.
    recordStray('act_e7e7e7', 'failed', 'the provider closed the stream before a reply '.repeat(4))
    recordRun(
      storyRun({
        actionId: 'act_f8f8f8',
        kind: 'per-turn',
        anchorEntryId: undefined,
        targetEntryId: undefined,
        startedAt: T0 + 600_000,
        endedAt: T0 + 601_000,
      }),
    )
    await waitFor(() => expect(turnRows()).toHaveLength(4), WAIT)
    const [quietTurn, wordyTurn] = turnRows()
    await userEvent.click(control(quietTurn!, 'Expand turn'))
    await userEvent.click(control(wordyTurn!, 'Expand turn'))
    const quiet = await findRun('f8f8f8')
    const wordy = await findRun('e7e7e7')
    const long = within(wordy).getByText(/the provider closed the stream/)
    await expect(long.scrollWidth).toBeGreaterThan(long.clientWidth)
    await expect(wordy.offsetHeight).toBe(aborted.offsetHeight)
    const idRight = box(within(aborted).getByText('d4d4d4')).right
    await expect(box(within(quiet).getByText('f8f8f8')).right).toBeCloseTo(idRight, 0)
  },
}

/** A run the filter hides keeps its dot on the header: an old failure still shows on a scan. */
export const AHiddenRunKeepsItsHeaderDot: Story = {
  play: async () => {
    recordTurn47()
    recordRun(
      storyRun({
        actionId: 'act_e5e5e5',
        kind: 'suggestion-refresh',
        anchorEntryId: ENTRY_47,
        targetEntryId: undefined,
        startedAt: T0 + 430_000,
        endedAt: T0 + 431_000,
        outcome: 'failed',
        outcomeReason: 'HTTP 500',
      }),
    )
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    const header = await findTurn('entry #47')
    await userEvent.click(headerPress(header))
    await expectRuns(4)
    await expect(marks(header).filter((name) => name !== 'Selected')).toEqual([
      'completed',
      'completed',
      'completed',
      'failed',
    ])
    await expect(mark(header, 'failed')).toHaveClass('bg-danger-mark')
    await expect(mark(header, 'failed').offsetWidth).toBe(8)

    diagnosticsHubStore.setSlot('turns', (slot) => ({ ...slot, outcomes: ['completed'] }))
    await expectRuns(3)
    await expect(mark(header, 'failed')).toBeVisible()
    await expect(within(header).getByText('4 runs')).toBeVisible()

    // More dots than a line holds wrap between the clock and the count.
    for (let index = 10; index < 30; index++) {
      recordRun(
        storyRun({
          actionId: `act_${index}`,
          kind: 'suggestion-refresh',
          anchorEntryId: ENTRY_47,
          targetEntryId: undefined,
          startedAt: T0 + 440_000 + index * 1000,
        }),
      )
    }
    const count = await within(header).findByText('24 runs', undefined, WAIT)
    const dots = within(header)
      .getAllByRole('img')
      .filter((dot) => dot.getAttribute('aria-label') !== 'Selected')
    await expect(dots).toHaveLength(24)
    const clock = box(within(header).getByText('14:02:17'))
    for (const dot of dots) {
      await expect(box(dot).left).toBeGreaterThanOrEqual(clock.right)
      await expect(box(dot).right).toBeLessThanOrEqual(box(count).left)
    }
  },
}

/** A header of three runs in a row `width` px wide: its label, a dot and its clock, all whole. */
async function expectHeaderLine(header: HTMLElement, width: number): Promise<void> {
  await expect(box(header).width).toBe(width)
  await expect(header).toHaveTextContent(/^entry #47·14:02:173 runs$/)
  const [label, dot, clock, count] = ['entry #47', '·', '14:02:17', '3 runs'].map((text) =>
    within(header).getByText(text),
  ) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement]
  await expect(dot).toHaveAttribute('aria-hidden', 'true')
  await expect(headerPress(header)).toHaveAccessibleName(
    'entry #47 14:02:17 completed completed completed 3 runs',
  )
  for (const text of [label, clock, count]) await expectWhole(text)
  await expect(box(dot).left).toBeGreaterThan(box(label).right)
  await expect(box(clock).left).toBeGreaterThan(box(dot).right)
  const marksInRow = within(header).getAllByRole('img')
  await expect(new Set(marksInRow.map((shown) => box(shown).top)).size).toBe(1)
  await expect(box(marksInRow[0]!).left).toBeGreaterThanOrEqual(box(clock).right)
  await expect(box(count).left).toBeGreaterThanOrEqual(box(marksInRow[2]!).right)
  await expect(box(count).right).toBeLessThanOrEqual(box(header).right)
}

/** `entry #47 · 14:02:17`: the mark between the two is drawn and never spoken, and nothing is cut. */
export const AHeaderNamesItsEntryAndClock: Story = {
  play: async () => {
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    const header = await findTurn('entry #47')
    await expectHeaderLine(header, 340)
    await expect(within(header).getByText('·')).toHaveClass('text-fg-muted')
  },
}

/** The same line on a 320 px phone, a caret and an open action beside it. */
export const PhoneAHeaderNamesItsEntryAndClock: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    await expectHeaderLine(await findTurn('entry #47'), 320)
  },
}

/** A label too long for its row is cut before the dots are stacked one to a line. */
export const PhoneHeaderDotsKeepSomeWidth: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    for (let index = 10; index < 22; index++) {
      recordRun(
        storyRun({
          actionId: `act_${index}`,
          kind: 'suggestion-refresh',
          anchorEntryId: ENTRY_47,
          targetEntryId: undefined,
          startedAt: T0 + index * 1000,
        }),
      )
    }
    storyRead.set(readOf({ [ENTRY_46]: 46 }, T0 + 600_000))
    const header = await findTurn('entry (removed)')
    const label = within(header).getByText('entry (removed)')
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    await expect(box(label).width).toBeGreaterThan(40)
    await expect(box(headerPress(header).querySelector('svg')!).width).toBe(16)

    const dots = within(header).getAllByRole('img')
    await expect(dots).toHaveLength(12)
    await expect(new Set(dots.map((dot) => box(dot).top)).size).toBe(3)
    await expect(header.offsetHeight).toBeLessThan(60)
    const count = within(header).getByText('12 runs')
    await expectWhole(count)
    await expect(box(within(header).getByText('14:02:27')).right).toBeLessThanOrEqual(
      Math.min(...dots.map((dot) => box(dot).left)),
    )
    await expect(box(count).right).toBeLessThanOrEqual(box(control(header, 'Open turn')).left)
  },
}

/** Tablet and desktop: the press selects and opens the turn, the chevron only opens and shuts it. */
export const TheChevronIsAControlOfItsOwn: Story = {
  play: async () => {
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    const header = await findTurn('entry #47')

    const chevron = control(header, 'Expand turn')
    await expect(glyph(chevron)).toBe(CHEVRON_RIGHT)
    await expect(box(chevron).right).toBeLessThanOrEqual(
      box(within(header).getByText('entry #47')).left,
    )
    // A pointer finds the chevron over the press, and the press all round it.
    const { top, height } = box(chevron)
    await expect(hitAt(centre(chevron), top + height / 2)).toBe(chevron)
    await expect(hitAt(centre(chevron), box(header).top + 2)).toBe(headerPress(header))
    // Only phone's press also shuts the turn, so only there does it say which it is.
    // Only there is a row held to the touch floor, too.
    await expect(headerPress(header)).not.toHaveAttribute('aria-expanded')
    await expect(header.offsetHeight).toBeLessThan(44)

    await holdArrival()
    await userEvent.click(chevron)
    await expectArrivalEnded()
    await expectRuns(3)
    await expect(slotNow().selection).toBeNull()
    await expect(glyph(control(header, 'Collapse turn'))).toBe(CHEVRON_DOWN)
    await userEvent.click(control(header, 'Collapse turn'))
    await expectRuns(0)
    await expect(slotNow().selection).toBeNull()

    await holdArrival()
    await userEvent.click(headerPress(header))
    await expectArrivalEnded()
    await expectRuns(3)
    await expect(slotNow().selection).toEqual({ kind: 'turn', key: TURN_47 })
    // A second press isn't a toggle.
    await userEvent.click(headerPress(header))
    await expect(slotNow().expandedTurns).toHaveLength(1)
    await expectRuns(3)
    await expect(within(header).queryByRole('button', { name: 'Open turn' })).toBeNull()

    await holdArrival()
    await userEvent.click(runPress(runRows()[1]!))
    await expectArrivalEnded()
    await waitFor(
      () => expect(slotNow().selection).toEqual({ kind: 'run', actionId: 'act_b2b2b2' }),
      WAIT,
    )
    await expect(slotNow().detailPushed).toBe(false)
  },
}

/** The selected row: the tint, a bar down its left edge, its text in primary, and it says so. */
export const TheSelectedRowSaysSo: Story = {
  play: async () => {
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    const header = await findTurn('entry #47')
    await userEvent.click(headerPress(header))
    await expectRuns(3)

    const expectSelected = async (row: HTMLElement, press: HTMLElement) => {
      await waitFor(() => expect(row).toHaveClass('bg-bg-sunken'), WAIT)
      const bar = mark(row, 'Selected')
      await expect(bar).toHaveClass('bg-accent')
      await expect(box(bar).left - box(row).left).toBeLessThan(0.5)
      await expect(box(bar).width).toBe(3)
      await expect(Math.abs(box(bar).height - box(press).height)).toBeLessThan(0.5)
      await expect(press).toHaveAccessibleName(/^Selected /)
    }
    const expectPlain = async (row: HTMLElement, press: HTMLElement) => {
      await waitFor(() => expect(row).not.toHaveClass('bg-bg-sunken'), WAIT)
      await expect(within(row).queryByRole('img', { name: 'Selected' })).toBeNull()
      await expect(press).not.toHaveAccessibleName(/Selected/)
    }

    await expectSelected(header, headerPress(header))
    const pass = await findRun('classifier')
    await expectPlain(pass, runPress(pass))
    await expect(within(pass).getByText('b2b2b2')).toHaveClass('text-fg-muted')

    await userEvent.click(runPress(pass))
    await expectSelected(pass, runPress(pass))
    // Secondary isn't a text colour on the sunken surface (color.md).
    await expect(within(pass).getByText('b2b2b2')).toHaveClass('text-fg-primary')
    await expect(within(pass).getByText('#44–47')).toHaveClass('text-fg-primary')
    await expectPlain(header, headerPress(header))
  },
}

/** An entry a read is too old to know waits as a placeholder: it never reads as removed first. */
export const LabelsWaitForTheRead: Story = {
  play: async () => {
    beginReply('act_a1a1a1', T0)
    const live = await findTurn('no entry yet')
    await expect(within(live).getByText('no entry yet')).toBeVisible()

    storyRead.set(readOf({ [ENTRY_46]: 46 }, T0 + 1000))
    turnCaptureSink.recordTargetEntry('act_a1a1a1', ENTRY_47)
    const landed = await findTurn('entry …')
    await expect(within(landed).getByText('entry …')).toHaveClass('text-fg-muted')
    await userEvent.click(control(landed, 'Expand turn'))
    const run = await findRun('per-turn')
    await expect(within(run).getByText('→ entry …')).toHaveClass('text-fg-muted')
    atTime(T0 + 8400, () => turnCaptureSink.endTurn('act_a1a1a1', 'completed'))
    await waitFor(() => expect(mark(landed, 'completed')).toBeVisible(), WAIT)
    await expect(within(landed).getByText('entry …')).toBeVisible()
    await expect(screen.queryByText('entry (removed)')).toBeNull()

    storyRead.set(readOf({ [ENTRY_46]: 46, [ENTRY_47]: 47 }, T0 + 9000))
    await findTurn('entry #47')
    await expect(within(landed).getByText('entry #47')).toHaveClass('text-fg-primary')
    await expect(within(run).getByText('→ entry #47')).toHaveClass('text-fg-secondary')

    // Reversed since: a read issued after the run ended no longer finds it.
    storyRead.set(readOf({ [ENTRY_46]: 46 }, T0 + 10_000))
    await findTurn('entry (removed)')
    await expect(within(run).getByText('→ entry (removed)')).toHaveClass('text-fg-muted')
  },
}

/** Fades under `row` from now on: each start with its duration, each end with the time it ran. */
function watchFades(row: HTMLElement): string[] {
  const seen: string[] = []
  row.addEventListener('animationstart', (event) => {
    if (event.animationName !== 'fade-in') return
    seen.push(`start ${getComputedStyle(event.target as Element).animationDuration}`)
  })
  row.addEventListener('animationend', (event) => {
    if (event.animationName === 'fade-in') seen.push(`end ${event.elapsedTime.toFixed(1)}s`)
  })
  return seen
}

const fades = (dot: HTMLElement) => dot.closest('.animate-fade-in') !== null

/** The dot pulses, then fades to its outcome once, in a row that stays as its turn takes a key. */
export const TheDotResolvesInPlace: Story = {
  play: async () => {
    beginReply('act_a1a1a1', T0)
    const live = await findTurn('no entry yet')
    await userEvent.click(control(live, 'Expand turn'))
    const row = await findRun('per-turn')
    const pulse = mark(row, 'in flight')
    await expect(pulse).toHaveClass('animate-hub-pulse')
    await expect(pulse.offsetWidth).toBe(8)
    await expect(fades(pulse)).toBe(false)
    await expect(within(row).getByText('——')).toBeVisible()
    // The state, and never the placeholder duration.
    await expect(runPress(row)).toHaveAccessibleName(/^in flight per-turn /)
    await expect(runPress(row)).not.toHaveAccessibleName(/——/)
    const height = row.offsetHeight
    const fadesSeen = watchFades(row)

    // The reply lands: the singleton becomes entry 47's turn, still open.
    turnCaptureSink.recordTargetEntry('act_a1a1a1', ENTRY_47)
    const header = await findTurn('entry …')
    await expect(header).toBe(live)
    await expect(control(header, 'Collapse turn')).toHaveFocus()
    await expect(rowShowing(runRows(), 'per-turn')).toBe(row)
    await expect(fadesSeen).toEqual([])

    atTime(T0 + 8400, () => turnCaptureSink.endTurn('act_a1a1a1', 'completed'))
    await waitFor(() => expect(mark(row, 'completed')).toHaveClass('bg-success-mark'), WAIT)
    await waitFor(() => expect(fadesSeen).toEqual(['start 0.2s', 'end 0.2s']), WAIT)
    await expect(within(row).queryByRole('img', { name: 'in flight' })).toBeNull()
    await expect(within(row).getByText('8.40s')).toBeVisible()
    await expect(rowShowing(runRows(), 'per-turn')).toBe(row)
    await expect(row.offsetHeight).toBe(height)
    await expect(mark(header, 'completed')).toBeVisible()

    // Mounted anew, it doesn't flash.
    await userEvent.click(control(header, 'Collapse turn'))
    await expectRuns(0)
    await userEvent.click(control(header, 'Expand turn'))
    const again = await findRun('per-turn')
    await expect(fades(mark(again, 'completed'))).toBe(false)
  },
}

/** Phone: the header opens in place and its open action pushes the turn; a run press pushes too. */
export const PhonePressesPushTheDetail: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    const header = await findTurn('entry #47')
    const press = headerPress(header)
    await expect(press).toHaveAttribute('aria-expanded', 'false')
    await expect(within(header).queryByRole('button', { name: 'Expand turn' })).toBeNull()
    await expect(glyph(press)).toBe(CHEVRON_RIGHT)
    const caretInk = () => getComputedStyle(press.querySelector('svg path')!).stroke
    await expect(caretInk()).toBe('rgb(113, 113, 122)')

    await holdArrival()
    await userEvent.click(press)
    await expectArrivalEnded()
    await expectRuns(3)
    await expect(glyph(press)).toBe(CHEVRON_DOWN)
    await expect(press).toHaveAttribute('aria-expanded', 'true')
    await expect(slotNow()).toMatchObject({ selection: null, detailPushed: false })
    for (const target of [press, ...runRows().map(runPress)]) {
      await expect(target.offsetHeight).toBeGreaterThanOrEqual(44)
    }
    await expectWhole(within(runRows()[0]!).getByText('→ entry #47'))
    for (const row of [...turnRows(), ...runRows()]) {
      await expect(box(row).right).toBeLessThanOrEqual(window.innerWidth)
    }

    await holdArrival()
    await userEvent.click(control(header, 'Open turn'))
    await expectArrivalEnded()
    await expect(slotNow()).toMatchObject({
      selection: { kind: 'turn', key: TURN_47 },
      detailPushed: true,
    })
    // Muted falls away with the rest of the row's text once the turn is selected.
    await waitFor(() => expect(caretInk()).toBe('rgb(10, 10, 10)'), WAIT)
    // Back at the tree, so the run's press has the push to make.
    diagnosticsHubStore.setSlot('turns', (slot) => ({ ...slot, detailPushed: false }))
    await holdArrival()
    await userEvent.click(runPress(runRows()[1]!))
    await expectArrivalEnded()
    await expect(slotNow()).toMatchObject({
      selection: { kind: 'run', actionId: 'act_b2b2b2' },
      detailPushed: true,
    })

    await userEvent.click(press)
    await expectRuns(0)
    await expect(press).toHaveAttribute('aria-expanded', 'false')
  },
}

/** The focused item is scrolled to the top, then the slot lets it go. */
export const AFocusScrollsToItsRow: Story = {
  play: async () => {
    const positions = Array.from({ length: 60 }, (_, index) => 101 + index)
    for (const position of positions) {
      recordRun(
        storyRun({
          actionId: `act_${position}`,
          kind: 'per-turn',
          anchorEntryId: `entry_${position}`,
          targetEntryId: `entry_${position}`,
          startedAt: T0 + position * 1000,
          endedAt: T0 + position * 1000 + 500,
        }),
      )
    }
    const found = Object.fromEntries(positions.map((position) => [`entry_${position}`, position]))
    storyRead.set(readOf(found, T0 + 600_000))
    await findTurn('entry #160')
    await expect(turnRows().some((row) => row.textContent?.includes('entry #130'))).toBe(false)

    // The list ends a focus on its own, which is no press: what the tab holds stays held.
    await holdArrival()
    diagnosticsHubStore.setSlot('turns', (slot) => ({
      ...slot,
      focusKey: 'turn:br_main:entry_130',
    }))
    await waitFor(() => expect(slotNow().focusKey).toBeNull(), WAIT)
    await expect(diagnosticsHubStore.getHub().arrival).not.toBeNull()
    await expectAtTheTop(() => rowShowing(turnRows(), 'entry #130'))
  },
}

const FORK = 'br_fork'
const NO_TURNS = 'No turns captured on this branch yet — trigger a turn to start.'
const NO_MATCH = 'No runs match your filter'
const CHIPS = ['completed', 'aborted', 'failed'] as const
const TABLET = { viewport: { value: 'tablet' } }

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 'story_tower', currentBranchId: TURN_BRANCH }],
  branches: [
    {
      id: TURN_BRANCH,
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: FORK,
      storyId: 'story_tower',
      name: 'Kael lives',
      parentBranchId: TURN_BRANCH,
      forkEntryId: ENTRY_46,
      createdAt: 2,
    },
  ],
}

async function openStory(): Promise<void> {
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
}

function recordForkReply(): void {
  recordRun(
    storyRun({
      actionId: 'act_f0f0f0',
      kind: 'per-turn',
      branchId: FORK,
      anchorEntryId: 'entry_48',
      targetEntryId: 'entry_48',
      startedAt: T0,
      endedAt: T0 + 1000,
    }),
  )
}

function PaneHarness() {
  const { turns } = useBranchTurns()
  const read = useSyncExternalStore(storyRead.subscribe, storyRead.get)
  const visible = useSyncExternalStore(paneVisible.subscribe, paneVisible.get)
  return (
    <TabFrame>
      <View className="min-h-0 w-full max-w-[340px] flex-1">
        <TreePane turns={turns} read={read} visible={visible} />
      </View>
    </TabFrame>
  )
}

const chipGroup = () => screen.getByRole('group', { name: 'Outcome' })

async function pressChips(names: readonly string[]): Promise<void> {
  for (const name of names) await userEvent.click(button(name))
}

/** Each chip, in its outcome's tone, hides its own runs; `Clear filter` puts all three back. */
export const ChipsHideRunsByOutcome: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    recordTurn47()
    recordStray('act_d4d4d4', 'failed', 'HTTP 500')
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    await findTurn('entry #47')
    await expect(turnRows()).toHaveLength(2)

    await expect(within(chipGroup()).getByText('Outcome')).toBeVisible()
    await expect(
      within(chipGroup())
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['completed', 'aborted', 'failed'])
    await expect(button('completed')).toHaveClass('bg-success')
    await expect(button('aborted')).toHaveClass('bg-warning')
    await expect(button('failed')).toHaveClass('bg-danger')
    // Off the phone tier the story row above the tab holds the picker.
    await expect(queryButton('Branch')).toBeNull()

    await pressChips(['failed'])
    await expectPressed('failed', false)
    await waitFor(() => expect(turnRows()).toHaveLength(1), WAIT)
    await expect(turnRows()[0]).toHaveTextContent('entry #47')

    // No outcome is held on.
    await pressChips(['completed', 'aborted'])
    await expectText(NO_MATCH)
    await expect(slotNow().outcomes).toEqual([])
    await expect(turnRows()).toHaveLength(0)
    await expect(chipGroup()).toBeVisible()
    await expect(box(chipGroup()).bottom).toBeLessThanOrEqual(box(screen.getByText(NO_MATCH)).top)

    await userEvent.click(await findButton('Clear filter'))
    await waitFor(() => expect(turnRows()).toHaveLength(2), WAIT)
    for (const name of CHIPS) await expectPressed(name, true)
    await expect(screen.queryByText(NO_MATCH)).toBeNull()
  },
}

/** A run in flight has no outcome to match: it shows with every chip off, then joins its own. */
export const AnInFlightRunIgnoresTheChips: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    recordTurn47()
    beginReply('act_e6e6e6', T0 + 600_000)
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    await findTurn('entry #47')
    await pressChips(CHIPS)
    await expect(slotNow().outcomes).toEqual([])

    await waitFor(() => expect(turnRows()).toHaveLength(1), WAIT)
    const live = await findTurn('no entry yet')
    await expect(screen.queryByText(NO_MATCH)).toBeNull()
    await userEvent.click(control(live, 'Expand turn'))
    await expect(mark(await findRun('per-turn'), 'in flight')).toBeVisible()

    atTime(T0 + 601_000, () => turnCaptureSink.endTurn('act_e6e6e6', 'aborted', 'user-cancel'))
    await expectText(NO_MATCH)
    await expect(turnRows()).toHaveLength(0)
  },
}

/** The branch's own sentence, over what another branch holds and whatever the chips say. */
export const NoTurnOnTheBranch: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    recordForkReply()
    await expectText(NO_TURNS)
    await expect(turnRows()).toHaveLength(0)
    await expect(chipGroup()).toBeVisible()
    await expect(box(chipGroup()).bottom).toBeLessThanOrEqual(box(screen.getByText(NO_TURNS)).top)
    await expect(queryButton('Clear filter')).toBeNull()

    await pressChips(CHIPS)
    await expect(slotNow().outcomes).toEqual([])
    await expectText(NO_TURNS)
    await expect(screen.queryByText(NO_MATCH)).toBeNull()

    recordTurn47()
    await expectText(NO_MATCH)
    await expect(screen.queryByText(NO_TURNS)).toBeNull()
  },
}

/** An arrival that can't land goes with the next press, a chip's or `Clear filter`'s included. */
export const AFilterPressEndsADeadEnd: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    await findTurn('entry #47')
    const arriveAgedOut = async () => {
      await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_gone' }, HUB_STORY_DB)
      await expect(diagnosticsHubStore.getHub().arrival).toMatchObject({ resolution: 'aged-out' })
    }
    const expectNoArrival = () =>
      waitFor(() => expect(diagnosticsHubStore.getHub().arrival).toBeNull(), WAIT)

    await arriveAgedOut()
    await pressChips(['completed'])
    await expectNoArrival()
    await expectPressed('completed', false)

    await expectText(NO_MATCH)
    await arriveAgedOut()
    await userEvent.click(button('Clear filter'))
    await expectNoArrival()
    await findTurn('entry #47')
  },
}

/** Phone: the picker joins the chips, nothing cut at 320 px, and the tree follows its branch. */
export const PhoneFilterRowHoldsTheBranchPicker: Story = {
  globals: PHONE,
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordTurn47()
    recordForkReply()
    storyRead.set(readOf({ [ENTRY_47]: 47, entry_48: 48 }, T0 + 600_000))
    await findTurn('entry #47')

    const picker = button('Branch')
    await expect(picker).toHaveClass('h-control-xs')
    await expect(picker).toHaveTextContent('main')
    await expect(box(picker).width).toBe(144)
    await expect(chipGroup().contains(picker)).toBe(false)
    for (const shown of [...CHIPS.map(button), picker]) {
      await expect(box(shown).left).toBeGreaterThanOrEqual(12)
      await expect(box(shown).right).toBeLessThanOrEqual(window.innerWidth - 12)
      await expect(box(shown).bottom).toBeLessThanOrEqual(box(turnRows()[0]!).top)
    }

    diagnosticsHubStore.pickBranch(FORK)
    await findTurn('entry #48')
    await expect(turnRows()).toHaveLength(1)
    await expect(button('Branch')).toHaveTextContent('Kael lives')
  },
}

/** The pane hands the slot's selection to its tree: the picked row has the tint, and no other. */
export const ThePaneTintsTheSelectedRow: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    const header = await findTurn('entry #47')
    const tinted = () =>
      [...turnRows(), ...runRows()].filter(
        (row) => getComputedStyle(row).backgroundColor === 'rgb(244, 244, 245)',
      )
    await expect(tinted()).toEqual([])

    await userEvent.click(headerPress(header))
    await expectRuns(3)
    await waitFor(() => expect(tinted()).toEqual([header]), WAIT)
    const pass = await findRun('classifier')
    await userEvent.click(runPress(pass))
    await waitFor(() => expect(tinted()).toEqual([pass]), WAIT)
    await expect(mark(pass, 'Selected')).toBeVisible()
  },
}

/** A focus far down the pane's tree is scrolled to, under the filter row. */
export const ThePaneScrollsToItsFocus: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    const found: Record<string, number> = {}
    for (let position = 101; position <= 160; position += 1) {
      const entryId = `entry_${position}`
      found[entryId] = position
      recordRun(
        storyRun({
          actionId: `act_${position}`,
          anchorEntryId: entryId,
          startedAt: T0 + position * 1000,
          endedAt: T0 + position * 1000 + 500,
        }),
      )
    }
    storyRead.set(readOf(found, T0 + 600_000))
    await findTurn('entry #160')
    await expect(turnRows().some((row) => row.textContent?.includes('entry #120'))).toBe(false)

    diagnosticsHubStore.setSlot('turns', (slot) => ({
      ...slot,
      focusKey: 'turn:br_main:entry_120',
    }))
    await expectAtTheTop(() => rowShowing(turnRows(), 'entry #120'))
    await waitFor(() => expect(slotNow().focusKey).toBeNull(), WAIT)
    await expect(box(chipGroup()).bottom).toBeLessThanOrEqual(
      box(rowShowing(turnRows(), 'entry #120')).top,
    )
  },
}

/** One branch's scroll offset isn't another's: a picked branch's tree opens on its newest turn. */
export const AnotherBranchsTreeOpensAtItsNewestTurn: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    const found: Record<string, number> = {}
    const recordTurn = (branchId: string, position: number) => {
      const entryId = `entry_${position}`
      found[entryId] = position
      recordRun(
        storyRun({
          actionId: `act_${position}`,
          branchId,
          anchorEntryId: entryId,
          startedAt: T0 + position * 1000,
          endedAt: T0 + position * 1000 + 500,
        }),
      )
    }
    for (let position = 101; position <= 148; position += 1) recordTurn(TURN_BRANCH, position)
    for (let position = 201; position <= 248; position += 1) recordTurn(FORK, position)
    storyRead.set(readOf(found, T0 + 600_000))
    await findTurn('entry #148')

    listScroller().scrollTop = 900
    await waitFor(
      () => expect(turnRows().some((row) => row.textContent?.includes('entry #148'))).toBe(false),
      WAIT,
    )
    // At rest the list may correct its offset, so 900 isn't promised.
    await pause(REST_MS)
    await expect(listScroller().scrollTop).toBeGreaterThan(0)

    diagnosticsHubStore.pickBranch(FORK)
    await waitFor(() => {
      const newest = rowShowing(turnRows(), 'entry #248').getBoundingClientRect()
      expect(listScroller().scrollTop).toBe(0)
      expect(Math.abs(newest.top - listScroller().getBoundingClientRect().top)).toBeLessThanOrEqual(
        1,
      )
    }, WAIT)
  },
}

/** A turn that lands on the branch in view joins above it: the rows being read don't move. */
export const ANewerTurnLeavesAScrolledTreeInPlace: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    const recordTurn = (position: number) =>
      recordRun(
        storyRun({
          actionId: `act_${position}`,
          anchorEntryId: `entry_${position}`,
          startedAt: T0 + position * 1000,
          endedAt: T0 + position * 1000 + 500,
        }),
      )
    const found: Record<string, number> = {}
    for (let position = 101; position <= 149; position += 1) found[`entry_${position}`] = position
    storyRead.set(readOf(found, T0 + 600_000))
    for (let position = 101; position <= 148; position += 1) recordTurn(position)
    await findTurn('entry #148')

    listScroller().scrollTop = 900
    await waitFor(() => rowShowing(turnRows(), 'entry #120'), WAIT)
    await pause(REST_MS)
    const top = box(rowShowing(turnRows(), 'entry #120')).top
    const view = box(listScroller())
    await expect(top).toBeGreaterThan(view.top)
    await expect(top).toBeLessThan(view.bottom)

    recordTurn(149)
    await waitFor(
      () => expect(screen.getAllByRole('listitem')[0]).toHaveAttribute('aria-setsize', '49'),
      WAIT,
    )
    await pause(REST_MS)
    await expect(Math.abs(box(rowShowing(turnRows(), 'entry #120')).top - top)).toBeLessThanOrEqual(
      1,
    )
  },
}

/** Hidden under a phone's detail the tree leaves the focus in the slot, and takes it once back. */
export const AHiddenTreeKeepsItsFocus: Story = {
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    await findTurn('entry #47')
    paneVisible.set(false)
    diagnosticsHubStore.setSlot('turns', (slot) => ({ ...slot, focusKey: `turn:${TURN_47}` }))
    await pause(REST_MS)
    await expect(slotNow().focusKey).toBe('turn:br_main:entry_47')

    paneVisible.set(true)
    await waitFor(() => expect(slotNow().focusKey).toBeNull(), WAIT)
  },
}

/** Tablet: the story row keeps the picker, so the filter row holds the chips alone. */
export const TabletKeepsThePickerInTheStoryRow: Story = {
  globals: TABLET,
  beforeEach: openStory,
  render: () => <PaneHarness />,
  play: async () => {
    await waitForTier('tablet', WAIT)
    recordTurn47()
    storyRead.set(readOf({ [ENTRY_47]: 47 }, T0 + 600_000))
    await findTurn('entry #47')
    await expect(queryButton('Branch')).toBeNull()
    await expect(chipGroup().contains(button('completed'))).toBe(true)
  },
}
