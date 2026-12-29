import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fireEvent, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Delta } from '@/lib/db'
import {
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  httpCallSink,
  LOG_ENTRIES_CAP,
  logger,
  turnCaptureSink,
  useDiagnosticsStore,
  type LogKind,
  type TurnCapture,
} from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { diagnosticsHubStore } from '@/lib/stores'

import { DetailPane } from './detail-pane'
import { NoSelection } from './detail-states'
import { groupTurns, scopeOf, type TurnsScope } from './group-turns'
import { selectRun, selectTurn, toggleOutcome } from './turns-slot'
import type { BoundariesRead } from './use-turn-boundaries'
import { __setDeltaLogReads } from '../delta-log/reads'
import { atTime, T0 } from '../stories/at-time'
import { storyDelta } from '../stories/delta-fixtures'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { HUB_STORY_DB } from '../stories/hub-story-reads'
import { box, isBefore } from '../stories/row-frame'
import { sheetAtRest } from '../stories/sheet-at-rest'
import {
  expectNoDialog,
  expectText,
  listScroller,
  pause,
  PHONE,
  REOPEN_HUB,
  Reopenable,
  resetHub,
  REST_MS,
  TabFrame,
  WAIT,
} from '../stories/tab-plays'
import { recordRun, storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

const PER_TURN = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const CLASSIFIER = 'act_b71e0488-2c11-4d3e-8f60-7a9b8c6d5e4f'
const CLOSE = 'act_c4d50e77-91aa-4b0c-b2f3-0e1d2c3b4a59'
const GONE = 'act_e0e0e0e0-1111-4222-8333-444455556666'
const ENTRY = 'entry_47'
const TURN_KEY = `${TURN_BRANCH}:${ENTRY}`

const TABLET = { viewport: { value: 'tablet' } }
// What the 340 px tree leaves of Storybook's 834 px tablet.
const TABLET_PANE = 494
const MAY_BE_MISSING = '(some may have aged out)'
const CALL_TITLE = 'HTTP · GET · api.example.com · 14:02:18'
const LOG_TITLE = 'Log fields · provider.reply_cut_off · 14:02:26'

const BOUNDARIES: readonly TurnBoundary[] = [
  { entryId: ENTRY, position: 47, kind: 'ai_reply', createPosition: 12, createActionId: PER_TURN },
]
const READ: BoundariesRead = {
  issuedAt: T0 + 60_000,
  rows: BOUNDARIES,
  byId: new Map(BOUNDARIES.map((row) => [row.entryId, row])),
}

/** The tab's part of it: the picked scope, from the live captures and the slot. */
function Harness({ paneWidth }: { paneWidth?: number }) {
  const captures = useDiagnosticsStore((state) => state.turnCaptures)
  const selection = diagnosticsHubStore.useHub((state) => state.slots.turns.selection)
  const scope = scopeOf(groupTurns(captures, TURN_BRANCH), selection)
  return (
    <TabFrame>
      <View className="min-h-0 flex-1" style={{ width: paneWidth }}>
        {scope === null ? (
          <NoSelection agedOut={false} />
        ) : (
          <DetailPane scope={scope} read={READ} />
        )}
      </View>
    </TabFrame>
  )
}

function beginCall(path: string, actionId: string, at = T0): string {
  return atTime(at, () =>
    httpCallSink.beginCall({
      method: 'GET',
      url: `https://api.example.com/v1/${path}`,
      requestHeaders: {},
      actionId,
    }),
  )
}

function completeCall(id: string, at = T0): void {
  atTime(at, () => httpCallSink.completeCall(id, { status: 200, responseHeaders: {} }))
}

function warn(
  kind: LogKind,
  actionId: string | undefined,
  at = T0,
  fields: Record<string, unknown> = {},
): string {
  atTime(at, () => logger.warn(kind, fields, actionId === undefined ? undefined : { actionId }))
  return getDiagnosticsSnapshot().logEntries.at(-1)!.id
}

const showTurn = () => diagnosticsHubStore.setSlot('turns', (slot) => selectTurn(slot, TURN_KEY))
const showRun = (actionId: string) =>
  diagnosticsHubStore.setSlot('turns', (slot) => selectRun(slot, actionId))

const recordReply = () =>
  recordRun(
    storyRun({
      actionId: PER_TURN,
      kind: 'per-turn',
      startedAt: T0,
      endedAt: T0 + 10_000,
      outcome: 'completed',
      anchorEntryId: ENTRY,
      targetEntryId: ENTRY,
      phaseEvents: [
        { phase: 'narrative', kind: 'enter', at: T0 },
        { phase: 'narrative', kind: 'exit', at: T0 + 10_000, durationMs: 10_000 },
      ],
    }),
  )

/** Two runs of one turn with their calls and lines, beside a call and a line of no run in it. */
function seedTurn(): { narrative: string; cutOff: string } {
  recordReply()
  recordRun(
    storyRun({
      actionId: CLASSIFIER,
      kind: 'periodic-classifier',
      startedAt: T0 + 11_000,
      endedAt: T0 + 13_000,
      outcome: 'completed',
      anchorEntryId: ENTRY,
      summary: { kind: 'periodic-classifier', fromPosition: 44, toPosition: 47 },
      phaseEvents: [
        { phase: 'classify', kind: 'enter', at: T0 + 11_000 },
        { phase: 'classify', kind: 'exit', at: T0 + 13_000, durationMs: 2000 },
      ],
    }),
  )
  completeCall(beginCall('embeddings', PER_TURN, T0 + 500), T0 + 700)
  const narrative = beginCall('messages', PER_TURN, T0 + 1000)
  completeCall(narrative, T0 + 9000)
  completeCall(beginCall('classify', CLASSIFIER, T0 + 11_100), T0 + 12_900)
  beginCall('elsewhere', GONE, T0 + 12_000)
  const cutOff = warn('provider.reply_cut_off', PER_TURN, T0 + 9000)
  warn('classifier.delta_clamped', CLASSIFIER, T0 + 12_000)
  warn('app.unrelated_line', undefined, T0 + 12_500)
  return { narrative, cutOff }
}

const seedShownTurn = () => {
  seedTurn()
  showTurn()
}

const callRows = (): HTMLElement[] => screen.queryAllByTestId('diagnostics-call-row')
const logRows = (): HTMLElement[] => screen.queryAllByTestId('diagnostics-log-row')

function rowWith(rows: HTMLElement[], text: string): HTMLElement {
  const row = rows.find((el) => el.textContent?.includes(text))
  if (row === undefined) throw new Error(`No row showing ${text}`)
  return row
}

const callRow = (path: string) => rowWith(callRows(), path)
const logRow = (text: string) => rowWith(logRows(), text)
const findCall = (path: string) => waitFor(() => callRow(path), WAIT)
const pressOf = (row: HTMLElement, name: RegExp) => within(row).getByRole('button', { name })
const callPress = (path: string) => pressOf(callRow(path), new RegExp(path))
const logPress = (event: string) => pressOf(logRow(event), new RegExp(event))
const headings = () => screen.getAllByRole('heading').map((heading) => heading.textContent)
const header = () => screen.getByTestId('diagnostics-context-header')
const itemCount = () => screen.getAllByRole('listitem')[0]?.getAttribute('aria-setsize')
const hub = () => diagnosticsHubStore.getHub()
async function arriveAtNothing(): Promise<void> {
  await diagnosticsHubStore.arrive({ tab: 'turns', actionId: GONE }, HUB_STORY_DB)
  await expect(hub().arrival).toMatchObject({ resolution: 'aged-out' })
}
const expectOpen = (press: () => HTMLElement, open: boolean) =>
  waitFor(() => expect(press()).toHaveAttribute('aria-expanded', String(open)), WAIT)

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/InspectorDetailPane',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    resetHub()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    __setDeltaLogReads(createDeltaLogStoryReads([]).reads)
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof Harness>

/** A turn: its runs' rows together, newest first, each with its run's chip. */
export const TurnScope: Story = {
  beforeEach: seedShownTurn,
  play: async () => {
    await findCall('messages')
    await expect(header()).toHaveTextContent(/^entry #47·23 Dec 14:02:17·2 runs$/)
    await waitFor(
      () => expect(headings()).toEqual(['Timeline', 'Calls (3)', 'Logs (2)', 'Deltas (0)']),
      WAIT,
    )
    await expect(screen.getByText('classifier · b71e04')).toBeVisible()

    await expect(callRows().map((row) => /\/v1\/([a-z]+)/.exec(row.textContent!)![1])).toEqual([
      'classify',
      'messages',
      'embeddings',
    ])
    await expect(logRows()).toHaveLength(2)
    await expect(isBefore(logRow('delta_clamped'), logRow('reply_cut_off'))).toBe(true)
    await expect(isBefore(callRow('embeddings'), logRow('delta_clamped'))).toBe(true)
    for (const [row, run] of [
      [callRow('classify'), CLASSIFIER],
      [callRow('messages'), PER_TURN],
      [logRow('reply_cut_off'), PER_TURN],
    ] as const) {
      await expect(within(row).getByRole('button', { name: `Turn ${run}` })).toBeVisible()
    }
    await expect(screen.queryByText(MAY_BE_MISSING)).toBeNull()
  },
}

/** One run: its own rows alone, with no chip, since they all name the same run. */
export const RunScope: Story = {
  beforeEach: () => {
    seedTurn()
    showRun(CLASSIFIER)
  },
  play: async () => {
    await findCall('classify')
    await expect(header()).toHaveTextContent(
      /^classifier·b71e04·completed·#44–47·23 Dec 14:02:28·2\.00s$/,
    )
    await waitFor(
      () => expect(headings()).toEqual(['Timeline', 'Calls (1)', 'Logs (1)', 'Deltas (0)']),
      WAIT,
    )
    await expect(screen.queryByRole('button', { name: /^Turn act_/ })).toBeNull()
    await expect(screen.queryByText('classifier · b71e04')).toBeNull()
  },
}

/** A failed run the chips hide keeps its header, and its whole reason stands over the timeline. */
export const FailedRunTheChipsHide: Story = {
  beforeEach: () => {
    recordRun(
      storyRun({
        actionId: CLOSE,
        kind: 'chapter-close',
        startedAt: T0,
        endedAt: T0 + 2100,
        outcome: 'failed',
        outcomeReason: 'The metadata call failed\nHTTP 500 from the provider',
        anchorEntryId: ENTRY,
        summary: { kind: 'chapter-close', chapterId: 'ch_3', sequenceNumber: 3 },
        phaseEvents: [],
      }),
    )
    diagnosticsHubStore.setSlot('turns', (slot) => toggleOutcome(selectRun(slot, CLOSE), 'failed'))
  },
  play: async () => {
    const reason = await screen.findByText(/HTTP 500 from the provider/, {}, WAIT)
    await expect(hub().slots.turns.outcomes).not.toContain('failed')
    await expect(header()).toHaveTextContent(
      /^chapter close·c4d50e·failed·ch\. 3·23 Dec 14:02:17·2\.10s$/,
    )
    await expect(reason.textContent).toBe('The metadata call failed\nHTTP 500 from the provider')
    await expect(isBefore(reason, screen.getByText('Timeline'))).toBe(true)
    await expect(lineStarts(reason)).toEqual(lineStarts(screen.getByText('Timeline')))
    await expectInsideItsItem(reason)
    await expect(getComputedStyle(reason).userSelect).toBe('text')
  },
}

/** Nothing captured: each section keeps its heading and says so in its own line. */
export const EmptySections: Story = {
  beforeEach: () => {
    recordRun(
      storyRun({
        actionId: PER_TURN,
        kind: 'per-turn',
        startedAt: T0,
        endedAt: T0 + 5,
        outcome: 'completed',
        anchorEntryId: ENTRY,
        phaseEvents: [],
      }),
    )
    showRun(PER_TURN)
  },
  play: async () => {
    await expect(await screen.findByText('No phase events recorded.', {}, WAIT)).toBeVisible()
    await waitFor(
      () => expect(headings()).toEqual(['Timeline', 'Calls (0)', 'Logs (0)', 'Deltas (0)']),
      WAIT,
    )
    const [noCalls, noLogs, noDeltas] = [
      screen.getByText('No HTTP calls captured for this turn.'),
      screen.getByText('No log entries captured for this turn.'),
      screen.getByText('No deltas emitted during this turn.'),
    ]
    await expect(isBefore(noCalls, screen.getByText('Logs (0)'))).toBe(true)
    await expect(isBefore(noLogs, screen.getByText('Deltas (0)'))).toBe(true)
    for (const line of [noCalls, noLogs, noDeltas]) await expectMutedLine(line)
  },
}

/** Where the lines of a text start, each once. */
function lineStarts(text: HTMLElement): number[] {
  const range = document.createRange()
  range.selectNodeContents(text)
  // A line break has a box of its own, with no width.
  const lines = Array.from(range.getClientRects()).filter(({ width }) => width > 0)
  return [...new Set(lines.map(({ left }) => Math.round(left)))]
}

/** A list item's own padding holds its text: an inline one's would hang out of it. */
async function expectInsideItsItem(text: HTMLElement): Promise<void> {
  const item = text.closest<HTMLElement>('[role="listitem"]')!
  await expect(box(text).top).toBeGreaterThanOrEqual(box(item).top)
  await expect(box(text).bottom).toBeLessThanOrEqual(box(item).bottom)
}

/** The one line under a section's heading that stands for its rows. */
async function expectMutedLine(line: HTMLElement): Promise<void> {
  await expect(line).toBeVisible()
  await expectInsideItsItem(line)
  await expect(getComputedStyle(line).fontSize).toBe('12px')
  await expect(line).toHaveClass('italic', 'text-fg-muted')
}

/** The lines drawn across the whole of a list item: how far each is from its end, and its colour. */
function rulesAcross(item: HTMLElement): string[] {
  return Array.from(item.querySelectorAll('*')).flatMap((el) => {
    if (box(el).width !== box(item).width) return []
    const { borderTopWidth, borderBottomWidth, borderTopColor, borderBottomColor } =
      getComputedStyle(el)
    const fromEnd = (y: number) => Math.round(box(item).bottom - y)
    return [
      ...(borderTopWidth === '0px' ? [] : [`${fromEnd(box(el).top)} ${borderTopColor}`]),
      ...(borderBottomWidth === '0px' ? [] : [`${fromEnd(box(el).bottom)} ${borderBottomColor}`]),
    ]
  })
}

/** Each section ends in one line: its last row's own, or one under the timeline or empty line. */
export const EverySectionEndsInOneRule: Story = {
  beforeEach: () => {
    recordRun(storyRun({ actionId: PER_TURN, anchorEntryId: ENTRY }))
    beginCall('messages', PER_TURN)
    showRun(PER_TURN)
  },
  play: async () => {
    await findCall('messages')
    await expectText('Deltas (0)')
    const items = screen.getAllByRole('listitem')
    const texts = [
      /^Timeline/,
      'Calls (1)',
      /messages/,
      'Logs (0)',
      /^No log entries/,
      'Deltas (0)',
      /^No deltas emitted/,
    ]
    await expect(items).toHaveLength(7)
    for (const [index, text] of texts.entries()) await expect(items[index]).toHaveTextContent(text)
    const line = '0 rgb(228, 228, 231)'
    await expect(items.map(rulesAcross)).toEqual([[line], [], [line], [], [line], [], [line]])

    // 12 px, and the line itself.
    for (const text of [
      'No phase events recorded.',
      'No log entries captured for this turn.',
      'No deltas emitted during this turn.',
    ]) {
      const last = screen.getByText(text)
      const item = last.closest<HTMLElement>('[role="listitem"]')!
      await expect(Math.round(box(item).bottom - box(last).bottom)).toBe(13)
    }
  },
}

const caveatItem = async () =>
  (await screen.findByText(MAY_BE_MISSING, {}, WAIT)).closest('[role="listitem"]')

/** A call of a run was evicted since this one started: Calls says so, and Logs doesn't. */
export const CallsMayBeMissing: Story = {
  beforeEach: () => {
    recordReply()
    for (let index = 0; index < 500; index += 1) {
      completeCall(beginCall('gone', GONE, T0 + 5000), T0 + 5001)
    }
    beginCall('messages', PER_TURN, T0 + 6000)
    showRun(PER_TURN)
  },
  play: async () => {
    await expect(await caveatItem()).toHaveTextContent('Calls (1)')
  },
}

/** The log's own mark raises the line under Logs alone. */
export const LogsMayBeMissing: Story = {
  beforeEach: () => {
    recordReply()
    // Each entry also goes to the console.
    const muted = spyOn(console, 'warn').mockImplementation(() => {})
    for (let index = 0; index <= LOG_ENTRIES_CAP; index += 1) {
      warn('provider.reply_cut_off', PER_TURN, T0 + index)
    }
    muted.mockRestore()
    showRun(PER_TURN)
  },
  play: async () => {
    await expect(await caveatItem()).toHaveTextContent('Logs (500)')
  },
}

/** A row lost between two runs' starts can have been the first one's, never the second's. */
export const CaveatsFollowTheScope: Story = {
  beforeEach: () => {
    seedTurn()
    for (let index = 0; index < 500; index += 1) {
      completeCall(beginCall('gone', GONE, T0 + 5000), T0 + 5001)
    }
    showRun(CLASSIFIER)
  },
  play: async () => {
    await waitFor(() => expect(header()).toHaveTextContent(/^classifier·/), WAIT)
    await expect(screen.queryByText(MAY_BE_MISSING)).toBeNull()
    showTurn()
    await expect(await caveatItem()).toHaveTextContent(/^Calls /)
  },
}

/** Desktop: a call and a log line stay open side by side, and are open still after a tab switch. */
export const OpenRowsAreIndependent: Story = {
  beforeEach: seedShownTurn,
  render: () => (
    <Reopenable>
      <Harness />
    </Reopenable>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await findCall('messages')
    // Opening a row is a press in the tab, so it ends an arrival that came to nothing.
    await arriveAtNothing()
    await userEvent.click(callPress('messages'))
    await waitFor(() => expect(hub().arrival).toBeNull(), WAIT)
    await arriveAtNothing()
    await userEvent.click(logPress('reply_cut_off'))
    await waitFor(() => expect(hub().arrival).toBeNull(), WAIT)
    await expectOpen(() => callPress('messages'), true)
    await expectOpen(() => logPress('reply_cut_off'), true)

    // One open row to a section.
    await userEvent.click(callPress('classify'))
    await expectOpen(() => callPress('classify'), true)
    await expectOpen(() => callPress('messages'), false)
    await expectOpen(() => logPress('reply_cut_off'), true)

    const before = callRow('classify')
    fireEvent.click(screen.getByText(REOPEN_HUB))
    await waitFor(() => expect(before.isConnected).toBe(false), WAIT)
    await findCall('classify')
    await expectOpen(() => callPress('classify'), true)
    await expectOpen(() => logPress('reply_cut_off'), true)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

let seeded: ReturnType<typeof seedTurn>

/** The arrow opens the row's own tab on that row, and the inspector's slot stays as it was. */
export const ArrowOpensTheSourceTab: Story = {
  beforeEach: () => {
    seeded = seedTurn()
    showTurn()
  },
  play: async () => {
    await findCall('messages')
    const slot = hub().slots.turns
    const press = (row: HTMLElement, name: string) =>
      userEvent.click(within(row).getByRole('button', { name }))

    await press(callRow('messages'), 'Open in Call log')
    await waitFor(() => expect(hub().activeTab).toBe('calls'), WAIT)
    await expect(hub().slots.calls).toMatchObject({
      actionId: PER_TURN,
      focusId: seeded.narrative,
    })

    await press(logRow('reply_cut_off'), 'Open in Logs')
    await waitFor(() => expect(hub().activeTab).toBe('logs'), WAIT)
    await expect(hub().slots.logs).toMatchObject({ actionId: PER_TURN, focusId: seeded.cutOff })
    await expect(hub().slots.turns).toBe(slot)
  },
}

/** Tablet: the pane is too narrow for the columns, so a row opens a drawer that holds the action. */
export const TabletRowsOpenADrawer: Story = {
  globals: TABLET,
  args: { paneWidth: TABLET_PANE },
  beforeEach: () => {
    seeded = seedTurn()
    showTurn()
  },
  play: async () => {
    await waitForTier('tablet', WAIT)
    await findCall('messages')
    await expect(screen.queryByRole('button', { name: 'Open in Call log' })).toBeNull()
    await userEvent.click(callPress('messages'))
    const call = await screen.findByRole('dialog', { name: CALL_TITLE }, WAIT)
    await expect(hub().slots.turns.openCallId).toBeNull()
    await userEvent.click(within(call).getByRole('button', { name: 'Call log' }))
    await expectNoDialog()
    await expect(hub().activeTab).toBe('calls')
    await expect(hub().slots.calls.focusId).toBe(seeded.narrative)

    await userEvent.click(logPress('reply_cut_off'))
    const line = await screen.findByRole('dialog', { name: LOG_TITLE }, WAIT)
    await userEvent.click(within(line).getByRole('button', { name: 'Logs' }))
    await expectNoDialog()
    await expect(hub().slots.logs.focusId).toBe(seeded.cutOff)
    await expect(hub().slots.turns.openLogId).toBeNull()
  },
}

/** A drawer whose row leaves with its scope closes, and the row's return doesn't reopen it. */
export const DrawerClosesWithItsScope: Story = {
  globals: TABLET,
  args: { paneWidth: TABLET_PANE },
  beforeEach: seedShownTurn,
  play: async () => {
    await waitForTier('tablet', WAIT)
    await findCall('messages')
    await userEvent.click(callPress('messages'))
    await screen.findByRole('dialog', { name: CALL_TITLE }, WAIT)

    showRun(CLASSIFIER)
    await expectNoDialog()
    showTurn()
    await findCall('messages')
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

function seedManyLogs(actionId: string, at: number): void {
  for (let index = 0; index < 40; index += 1) {
    warn('provider.reply_cut_off', actionId, at + index, { index })
  }
}

const indexedLine = (index: string) => logRow(`{"index":${index}}`)

/** The log line at the top of the view, by the index in its fields. */
function topLine(): { index: string; top: number } {
  const edge = box(listScroller()).top
  const row = logRows().find((el) => box(el).bottom > edge + 1)
  const index = /"index":(\d+)/.exec(row?.textContent ?? '')?.[1]
  if (row === undefined || index === undefined) throw new Error('No log line is in view')
  return { index, top: box(row).top }
}

async function scrollToLogs(): Promise<void> {
  listScroller().scrollTop = 900
  await pause(REST_MS)
  await expect(listScroller().scrollTop).toBeGreaterThan(800)
}

/** Calls landing at the top of their section leave the log lines being read where they were. */
export const InsertsAboveKeepTheView: Story = {
  beforeEach: () => {
    recordReply()
    for (let index = 0; index < 3; index += 1) beginCall(`early-${index}`, PER_TURN, T0 + index)
    seedManyLogs(PER_TURN, T0)
    showRun(PER_TURN)
  },
  play: async () => {
    await findCall('early-0')
    await expect(itemCount()).toBe('48')
    await scrollToLogs()
    const { index, top } = topLine()

    for (let late = 0; late < 5; late += 1) beginCall(`late-${late}`, PER_TURN, T0 + 5000 + late)
    await waitFor(() => expect(itemCount()).toBe('53'), WAIT)
    await expect(Math.abs(box(indexedLine(index)).top - top)).toBeLessThanOrEqual(1)
    await pause(REST_MS)
    await expect(Math.abs(box(indexedLine(index)).top - top)).toBeLessThanOrEqual(1)

    listScroller().scrollTop = 0
    await findCall('late-4')
    await expect(headings()).toContain('Calls (8)')
  },
}

/** Another selection starts at the top of its own pane. */
export const ANewSelectionStartsAtTheTop: Story = {
  beforeEach: () => {
    seedTurn()
    seedManyLogs(PER_TURN, T0)
    showTurn()
  },
  play: async () => {
    await findCall('messages')
    await scrollToLogs()
    showRun(PER_TURN)
    await waitFor(() => expect(header()).toHaveTextContent(/^per-turn·/), WAIT)
    await expect(listScroller().scrollTop).toBe(0)
    await expect(screen.getByText('Timeline')).toBeVisible()
  },
}

/** Two runs, or two turns, have a pane each. */
export const AnotherRunOrTurnStartsAtTheTop: Story = {
  beforeEach: () => {
    seedTurn()
    seedManyLogs(PER_TURN, T0)
    seedManyLogs(CLASSIFIER, T0)
    recordRun(storyRun({ actionId: CLOSE, anchorEntryId: 'entry_48' }))
    seedManyLogs(CLOSE, T0)
    showRun(PER_TURN)
  },
  play: async () => {
    await findCall('messages')
    await scrollToLogs()
    showRun(CLASSIFIER)
    await waitFor(() => expect(header()).toHaveTextContent(/^classifier·/), WAIT)
    await expect(listScroller().scrollTop).toBe(0)

    showTurn()
    await waitFor(() => expect(header()).toHaveTextContent(/2 runs$/), WAIT)
    await scrollToLogs()
    diagnosticsHubStore.setSlot('turns', (slot) => selectTurn(slot, `${TURN_BRANCH}:entry_48`))
    await waitFor(() => expect(header()).toHaveTextContent(/1 run$/), WAIT)
    await expect(listScroller().scrollTop).toBe(0)
  },
}

/** Its own clock, so the gantt's axis ends now. */
function recordLiveRun(): void {
  const startedAt = Date.now() - 1000
  recordRun(
    storyRun({
      actionId: PER_TURN,
      kind: 'per-turn',
      startedAt,
      endedAt: undefined,
      outcome: undefined,
      anchorEntryId: undefined,
      targetEntryId: undefined,
      phaseEvents: [{ phase: 'narrative', kind: 'enter', at: startedAt }],
    }),
  )
}

/** A run picked before its reply landed keeps the pane's place as it joins its turn. */
export const ARunJoiningItsTurnKeepsThePlace: Story = {
  beforeEach: () => {
    recordLiveRun()
    seedManyLogs(PER_TURN, T0)
    diagnosticsHubStore.setSlot('turns', (slot) => selectTurn(slot, `run:${PER_TURN}`))
  },
  play: async () => {
    await waitFor(() => expect(header()).toHaveTextContent(/^no entry yet·/), WAIT)
    await scrollToLogs()
    const [list, before] = [listScroller(), topLine()]

    turnCaptureSink.recordTargetEntry(PER_TURN, ENTRY)
    await waitFor(() => expect(header()).toHaveTextContent(/^entry #47·/), WAIT)
    await expect(listScroller()).toBe(list)
    const after = topLine()
    await expect(after.index).toBe(before.index)
    await expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1)
  },
}

/** How often a resident call's row has read its URL, as each render of it does. */
function countUrlReads(id: string): () => number {
  const call = getDiagnosticsSnapshot().httpCalls.find((row) => row.id === id)
  if (call === undefined) throw new Error('The call has left the buffer')
  const { url } = call
  let reads = 0
  Object.defineProperty(call, 'url', {
    enumerable: true,
    get: () => {
      reads += 1
      return url
    },
  })
  return () => reads
}

let clocks: number

/** Counts the 200 ms timers started from here on, one to each reader of the pane's clock. */
function countClocks(): () => void {
  const real = window.setInterval
  clocks = 0
  window.setInterval = ((handler: TimerHandler, delay?: number) => {
    if (delay === 200) clocks += 1
    return real(handler, delay)
  }) as typeof window.setInterval
  return () => {
    window.setInterval = real
  }
}

let watchedCall: string

/** The gantt's tick, a line of no run in scope and a phase event render no row. */
export const TicksRenderNoRow: Story = {
  beforeEach: () => {
    recordLiveRun()
    watchedCall = beginCall('messages', PER_TURN)
    completeCall(watchedCall)
    showRun(PER_TURN)
    return countClocks()
  },
  play: async () => {
    await findCall('messages')
    const bars = () => screen.getAllByTestId('gantt-bar')
    const reads = countUrlReads(watchedCall)
    // The timeline's alone. A row's host that read it too wouldn't show in the count below.
    await expect(clocks).toBe(1)
    // The count hears a render: opening the row is one.
    await userEvent.click(callPress('messages'))
    await expectOpen(() => callPress('messages'), true)
    await expect(reads()).toBeGreaterThan(0)
    await pause(REST_MS)

    const settled = reads()
    const label = bars()[0]!.ariaLabel
    await waitFor(() => expect(bars()[0]!.ariaLabel).not.toBe(label), WAIT)
    await pause(700)
    await expect(reads()).toBe(settled)

    warn('app.unrelated_line', undefined, Date.now())
    turnCaptureSink.appendPhaseEvent(PER_TURN, { phase: 'report', kind: 'enter', at: Date.now() })
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)
    await pause(REST_MS)
    await expect(reads()).toBe(settled)
  },
}

const TURN_ACT = 'act_a1b2c3d4'
const PASS_ACT = 'act_b2c3d4e5'
const OPEN_DELTA = 'Open in Delta log'
const DELTAS_CAVEAT = "(some writes may not be shown — a run's capture aged out)"
const KAEL_VIEWER = /^Delta · create · Entity · Kael · /
// Tall enough that every row below is drawn.
const DELTAS_FRAME = { height: 860 } as const

const REPLY_RUN = storyRun({
  actionId: TURN_ACT,
  anchorEntryId: 'entry_47',
  targetEntryId: 'entry_47',
  startedAt: T0,
  endedAt: T0 + 8_000,
})
const PASS = storyRun({
  actionId: PASS_ACT,
  kind: 'periodic-classifier',
  anchorEntryId: 'entry_47',
  startedAt: T0 + 9_000,
  endedAt: T0 + 10_000,
})
const turnOf = (...runs: TurnCapture[]) => groupTurns(runs, TURN_BRANCH)[0]
const WHOLE_TURN: TurnsScope = { kind: 'turn', turn: turnOf(REPLY_RUN, PASS) }
// Its per-turn run is gone from the buffer.
const PASS_ALONE = turnOf(PASS)

const TURN_ENTRIES: readonly TurnBoundary[] = [
  { entryId: 'entry_1', position: 1, kind: 'opening', createPosition: null, createActionId: null },
  {
    entryId: 'entry_46',
    position: 46,
    kind: 'user_action',
    createPosition: 5,
    createActionId: TURN_ACT,
  },
  {
    entryId: 'entry_47',
    position: 47,
    kind: 'ai_reply',
    createPosition: 6,
    createActionId: TURN_ACT,
  },
  {
    entryId: 'entry_48',
    position: 48,
    kind: 'user_action',
    createPosition: 11,
    createActionId: 'act_next',
  },
]
const TURN_READ: BoundariesRead = {
  issuedAt: T0,
  rows: TURN_ENTRIES,
  byId: new Map(TURN_ENTRIES.map((entry) => [entry.entryId, entry])),
}

/** Creates, whose wording is the lookups' alone: an update's diff needs a database. */
const deltaAt = (logPosition: number, over: Partial<Delta>): Delta =>
  storyDelta({
    id: `d_${logPosition}`,
    branchId: TURN_BRANCH,
    logPosition,
    actionId: TURN_ACT,
    entryId: null,
    op: 'create',
    undoPayload: null,
    ...over,
  })

const TURN_LOG: readonly Delta[] = [
  // Before the turn's span, so the opening's.
  deltaAt(3, { source: 'user_edit', actionId: 'act_e0000003', targetId: 'char_wren' }),
  // Named twice over, by its run's id and by the span.
  deltaAt(5, { source: 'user_edit', targetTable: 'story_entries', targetId: 'entry_46' }),
  deltaAt(6, { targetTable: 'story_entries', targetId: 'entry_47' }),
  deltaAt(7, { targetId: 'char_kael' }),
  deltaAt(8, { source: 'user_edit', actionId: 'act_e0000008', targetId: 'char_aria' }),
  deltaAt(9, {
    source: 'periodic_classifier',
    actionId: PASS_ACT,
    targetTable: 'lore',
    targetId: 'lore_keep',
  }),
  // The next turn's user action.
  deltaAt(11, {
    source: 'user_edit',
    actionId: 'act_c3d4e5f6',
    targetTable: 'story_entries',
    targetId: 'entry_48',
  }),
]
const DELTA_NAMES: Readonly<Record<string, string>> = {
  char_wren: 'Entity · Wren',
  char_kael: 'Entity · Kael',
  char_aria: 'Entity · Aria',
  lore_keep: 'Lore · The Keep',
  entry_46: 'Entry · entry #46',
  entry_47: 'Entry · entry #47',
  entry_48: 'Entry · entry #48',
}
const IN_THE_TURN = [
  'create Lore · The Keep',
  'create Entity · Aria',
  'create Entity · Kael',
  'create Entry · entry #47',
  'create Entry · entry #46',
]

let deltaLog = createDeltaLogStoryReads(TURN_LOG, DELTA_NAMES)

function seedDeltas() {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  recordRun(REPLY_RUN)
  recordRun(PASS)
  deltaLog = createDeltaLogStoryReads(TURN_LOG, DELTA_NAMES)
  __setDeltaLogReads(deltaLog.reads)
  return resetHub
}

function DeltasPane({ scope }: { scope: TurnsScope }) {
  return (
    <View className="bg-bg-base" style={DELTAS_FRAME}>
      <TierMark />
      <DetailPane scope={scope} read={TURN_READ} />
    </View>
  )
}

const deltaRows = () => screen.queryAllByTestId('diagnostics-delta-row')
const deltaPress = (row: HTMLElement) => within(row).getByTestId('delta-log-row')
const deltaName = (row: HTMLElement) => deltaPress(row).getAttribute('aria-label')
/** Exactly these rows, top to bottom, each once its name has landed. */
const expectDeltas = (names: readonly string[]) =>
  waitFor(() => expect(deltaRows().map(deltaName)).toEqual(names), WAIT)

function deltaNamed(name: string): HTMLElement {
  const row = deltaRows().find((el) => deltaName(el) === name)
  if (row === undefined) throw new Error(`no delta row named ${name}`)
  return row
}

/** In an empty section's form: its line, and the rule under it. */
async function expectNoteEndsTheSection(text: string): Promise<void> {
  const note = screen.getByText(text)
  await expectMutedLine(note)
  const item = note.closest<HTMLElement>('[role="listitem"]')!
  await expect(rulesAcross(item)).toEqual(['0 rgb(228, 228, 231)'])
  await expect(Math.round(box(item).bottom - box(note).bottom)).toBe(13)
}

/** Turn-scope: every run's writes and the user edit in the span, each once and with its run's chip. */
export const TurnDeltas: Story = {
  beforeEach: seedDeltas,
  render: () => <DeltasPane scope={WHOLE_TURN} />,
  play: async () => {
    await expectDeltas(IN_THE_TURN)
    await expectText('Deltas (5)')
    await expect(screen.queryByText(DELTAS_CAVEAT)).toBeNull()
    const chips = deltaRows().map((row) =>
      within(row)
        .getByRole('button', { name: /^Turn / })
        .getAttribute('aria-label'),
    )
    await expect(chips).toEqual([
      'Turn act_b2c3d4e5',
      'Turn act_e0000008',
      'Turn act_a1b2c3d4',
      'Turn act_a1b2c3d4',
      'Turn act_a1b2c3d4',
    ])
    for (const row of deltaRows()) {
      await expect(within(row).getByRole('button', { name: OPEN_DELTA })).toBeVisible()
    }
  },
}

/** Run-scope: the run's writes alone, no chip and no caveat; `↗` opens the Delta log on the row. */
export const RunDeltas: Story = {
  beforeEach: seedDeltas,
  render: () => <DeltasPane scope={{ kind: 'run', turn: PASS_ALONE, run: PASS }} />,
  play: async () => {
    await expectDeltas(['create Lore · The Keep'])
    await expectText('Deltas (1)')
    await expect(screen.queryByText(DELTAS_CAVEAT)).toBeNull()
    const row = deltaNamed('create Lore · The Keep')
    await expect(within(row).queryByRole('button', { name: /^Turn / })).toBeNull()

    const { turns } = diagnosticsHubStore.getHub().slots
    await userEvent.click(within(row).getByRole('button', { name: OPEN_DELTA }))
    const { activeTab, arrival, slots } = diagnosticsHubStore.getHub()
    await expect(activeTab).toBe('deltas')
    await expect(arrival).toEqual({
      tab: 'deltas',
      actionId: 'act_b2c3d4e5',
      focusBranchId: 'br_main',
      focusDeltaId: 'd_9',
    })
    await expect(slots.turns).toBe(turns)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** A turn whose per-turn run is gone: its writes can't be named, and the section says so. */
export const DeltasCaveat: Story = {
  beforeEach: seedDeltas,
  render: () => <DeltasPane scope={{ kind: 'turn', turn: PASS_ALONE }} />,
  play: async () => {
    // The span still finds the turn's user edits, its user action's create among them.
    await expectDeltas([
      'create Lore · The Keep',
      'create Entity · Aria',
      'create Entry · entry #46',
    ])
    await expectText(DELTAS_CAVEAT)
  },
}

/** No write: canon's line. */
export const NoDeltas: Story = {
  beforeEach: () => {
    const clean = seedDeltas()
    deltaLog.setRows([])
    return clean
  },
  render: () => <DeltasPane scope={WHOLE_TURN} />,
  play: async () => {
    await expectText('Deltas (0)')
    await expectText('No deltas emitted during this turn.')
  },
}

/** While the read is out, Calls and Logs are already there. */
export const DeltasLoading: Story = {
  beforeEach: () => {
    const clean = seedDeltas()
    __setDeltaLogReads({ ...deltaLog.reads, turnDeltas: () => new Promise<never>(() => {}) })
    return clean
  },
  render: () => <DeltasPane scope={WHOLE_TURN} />,
  play: async () => {
    await expectText('Loading…')
    await expectNoteEndsTheSection('Loading…')
    // No count is known, so none is claimed.
    await expect(screen.getByRole('heading', { name: 'Deltas' })).toBeVisible()
    await expectText('No HTTP calls captured for this turn.')
    await expectText('No log entries captured for this turn.')
    await expect(screen.queryByText('No deltas emitted during this turn.')).toBeNull()
  },
}

/** A failed read says so under Calls and Logs, and the next refresh reads again. */
export const DeltasFailed: Story = {
  beforeEach: () => {
    const clean = seedDeltas()
    deltaLog.setFailing(true)
    return clean
  },
  render: () => <DeltasPane scope={WHOLE_TURN} />,
  play: async () => {
    await expectText("The deltas couldn't be read.")
    await expectNoteEndsTheSection("The deltas couldn't be read.")
    await expect(screen.getByRole('heading', { name: 'Deltas' })).toBeVisible()
    await expectText('No HTTP calls captured for this turn.')
    await expect(screen.queryByText('No deltas emitted during this turn.')).toBeNull()

    deltaLog.setFailing(false)
    diagnosticsHubStore.bumpFocusTick()
    await expectDeltas(IN_THE_TURN)
  },
}

/** The viewer's header holds the same way out, under its short name. */
export const DeltaViewerAction: Story = {
  beforeEach: seedDeltas,
  render: () => <DeltasPane scope={WHOLE_TURN} />,
  play: async () => {
    await expectDeltas(IN_THE_TURN)
    const { turns } = diagnosticsHubStore.getHub().slots
    await userEvent.click(deltaPress(deltaNamed('create Entity · Kael')))
    const viewer = await screen.findByRole('dialog', { name: KAEL_VIEWER }, WAIT)
    await userEvent.click(within(viewer).getByRole('button', { name: 'Delta log' }))
    await expectNoDialog()
    const { arrival, slots } = diagnosticsHubStore.getHub()
    await expect(arrival).toEqual({
      tab: 'deltas',
      actionId: 'act_a1b2c3d4',
      focusBranchId: 'br_main',
      focusDeltaId: 'd_7',
    })
    await expect(slots.turns).toBe(turns)
  },
}

/** The reply run's own, each on an entity of its own. */
const manyDeltas = (count: number): readonly Delta[] =>
  Array.from({ length: count }, (_, index) =>
    deltaAt(101 + index, { targetId: `char_new_${index}` }),
  )

/** Forty rows land above an open viewer's row, far past what the list draws: it stays open. */
export const DeltaViewerOutlastsArrivals: Story = {
  beforeEach: seedDeltas,
  render: () => <DeltasPane scope={WHOLE_TURN} />,
  play: async () => {
    await expectDeltas(IN_THE_TURN)
    await userEvent.click(deltaPress(deltaNamed('create Entity · Kael')))
    await screen.findByRole('dialog', { name: KAEL_VIEWER }, WAIT)

    deltaLog.setRows([...TURN_LOG, ...manyDeltas(40)])
    diagnosticsHubStore.bumpFocusTick()
    await waitFor(() => expect(screen.getByText('Deltas (45)')).toBeInTheDocument(), WAIT)
    await pause(REST_MS)
    await expect(screen.getByRole('dialog', { name: KAEL_VIEWER })).toBeVisible()

    await userEvent.keyboard('{Escape}')
    await expectNoDialog()
  },
}

/** Writes landing at the top of the section leave the row being read where it was. */
export const DeltasLandingKeepTheView: Story = {
  beforeEach: () => {
    const clean = seedDeltas()
    deltaLog.setRows(manyDeltas(40))
    return clean
  },
  render: () => <DeltasPane scope={{ kind: 'run', turn: WHOLE_TURN.turn, run: REPLY_RUN }} />,
  play: async () => {
    await expectText('Deltas (40)')
    listScroller().scrollTop = 1500
    await pause(REST_MS)
    const edge = box(listScroller()).top
    const read = deltaRows().find((row) => box(row).top > edge)!
    const [name, top] = [deltaName(read)!, box(read).top]

    deltaLog.setRows(manyDeltas(45))
    diagnosticsHubStore.bumpFocusTick()
    await waitFor(() => expect(itemCount()).toBe('51'), WAIT)
    await expect(Math.abs(box(deltaNamed(name)).top - top)).toBeLessThanOrEqual(1)
    await pause(REST_MS)
    await expect(Math.abs(box(deltaNamed(name)).top - top)).toBeLessThanOrEqual(1)

    listScroller().scrollTop = 0
    await expectText('Deltas (45)')
  },
}

/** Phone: the row keeps its footer, `↗` included, and its viewer's header has it too. */
export const PhoneDeltas: Story = {
  globals: PHONE,
  beforeEach: seedDeltas,
  render: () => <DeltasPane scope={{ kind: 'run', turn: PASS_ALONE, run: PASS }} />,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectDeltas(['create Lore · The Keep'])
    const row = deltaNamed('create Lore · The Keep')
    await expect(within(row).getByRole('button', { name: OPEN_DELTA })).toBeVisible()
    await userEvent.click(deltaPress(row))
    const viewer = await screen.findByRole('dialog', {}, WAIT)
    await expect(within(viewer).getByRole('button', { name: 'Delta log' })).toBeVisible()
    await sheetAtRest()
  },
}
