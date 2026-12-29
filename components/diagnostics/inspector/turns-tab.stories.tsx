import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  httpCallSink,
  logger,
  turnCaptureSink,
  type PhaseEvent,
  type TurnCapture,
} from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { pipelineEventBus } from '@/lib/pipeline'
import { diagnosticsHubStore, rehydrateStories, storiesStore } from '@/lib/stores'

import { __setDeltaLogReads } from '../delta-log/reads'
import { HubView } from '../hub-view'
import { __setProbeReads } from '../probe/reads'
import { T0 } from '../stories/at-time'
import { storyDelta } from '../stories/delta-fixtures'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import { sheetAtRest } from '../stories/sheet-at-rest'
import { storiesDb } from '../stories/stories-db'
import {
  button,
  expectNoDialog,
  expectPressed,
  expectShown,
  expectText,
  findButton,
  listScroller,
  queryButton,
  resetHub,
  WAIT,
} from '../stories/tab-plays'
import { recordRun, storyRun } from '../stories/turn-fixtures'
import { HUB_TABS } from '../tabs'

const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }
const FRAME_STYLE = { height: 720 } as const

const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: 'br_main' },
    { id: 'story_harbor', currentBranchId: 'br_harbor' },
  ],
  branches: [
    {
      id: 'br_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_fork',
      storyId: 'story_tower',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_47',
      createdAt: 2,
    },
    {
      id: 'br_harbor',
      storyId: 'story_harbor',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 3,
    },
  ],
}

const reply = (position: number, createPosition: number): TurnBoundary => ({
  entryId: `entry_${position}`,
  position,
  kind: 'ai_reply',
  createPosition,
  createActionId: `act_reply_${position}`,
})
const BOUNDARIES: Readonly<Record<string, readonly TurnBoundary[]>> = {
  br_main: [reply(47, 91)],
  br_fork: [reply(47, 91), reply(48, 97)],
  br_harbor: [reply(12, 20)],
}

/** One phase, so each run draws one bar. */
const phase = (name: string, at: number, durationMs: number): readonly PhaseEvent[] => [
  { phase: name, kind: 'enter', at },
  { phase: name, kind: 'exit', at: at + durationMs, durationMs },
]

const REPLY = storyRun({
  actionId: 'act_5b7e4c2d',
  kind: 'per-turn',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  targetEntryId: 'entry_47',
  startedAt: T0,
  endedAt: T0 + 8400,
  outcome: 'completed',
  phaseEvents: phase('narrative', T0, 8400),
})
const PASS = storyRun({
  actionId: 'act_3f9a2c11',
  kind: 'periodic-classifier',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  targetEntryId: undefined,
  summary: { kind: 'periodic-classifier', fromPosition: 44, toPosition: 47 },
  startedAt: T0 + 9000,
  endedAt: T0 + 10_200,
  outcome: 'completed',
  phaseEvents: phase('classify', T0 + 9000, 1200),
})
const ON_FORK = storyRun({
  actionId: 'act_9c41d7a0',
  kind: 'per-turn',
  branchId: 'br_fork',
  anchorEntryId: 'entry_48',
  targetEntryId: 'entry_48',
  startedAt: T0 + 60_000,
  endedAt: T0 + 68_000,
  outcome: 'completed',
  phaseEvents: phase('narrative', T0 + 60_000, 8000),
})
const IN_HARBOR = storyRun({
  actionId: 'act_2e81c6d3',
  kind: 'per-turn',
  branchId: 'br_harbor',
  anchorEntryId: 'entry_12',
  targetEntryId: 'entry_12',
  startedAt: T0 + 90_000,
  endedAt: T0 + 95_000,
  outcome: 'completed',
  phaseEvents: phase('narrative', T0 + 90_000, 5000),
})
/** A run with no capture: calls and log lines outlive theirs. */
const GONE = 'act_0dd5ee01'

const AGED_OUT = /^Turn 0dd5ee aged out/
const AGED_OUT_NOTE = 'Selected turn aged out.'
const PICK_A_STORY = 'Pick a story'

const selectionOf = (run: { actionId: string }) => ({ kind: 'run', actionId: run.actionId })

let log = createDeltaLogStoryReads([], {}, BOUNDARIES)

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/TurnsTab',
  component: HubView,
  parameters: { layout: 'fullscreen' },
  args: { entries: HUB_TABS, enabled: true, onLeave: fn(), onOpenSettings: fn() },
  decorators: [
    (Story) => (
      <View>
        <TierMark />
        <View style={FRAME_STYLE}>
          <Story />
        </View>
      </View>
    ),
  ],
  beforeEach: async () => {
    resetHub()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    log = createDeltaLogStoryReads([], {}, BOUNDARIES)
    __setDeltaLogReads(log.reads)
    // The strip's own badges read too.
    __setProbeReads(createProbeStoryReads([]).reads)
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    // Without a story to pick, the hub says so in place of the prompt for one.
    await rehydrateStories(
      storiesDb([{ id: 'story_tower', title: 'The Tower of Aria', currentBranchId: 'br_main' }]),
    )
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    diagnosticsHubStore.openTab('turns')
    return () => {
      resetHub()
      storiesStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof HubView>

const hub = () => diagnosticsHubStore.getHub()
const slotNow = () => hub().slots.turns
const arrive = (actionId: string) =>
  diagnosticsHubStore.arrive({ tab: 'turns', actionId }, HUB_STORY_DB)

const title = () => screen.getByTestId('diagnostics-hub-title')
const body = () => screen.getByTestId('diagnostics-hub-body')
const tabSelect = () => queryButton('Diagnostics tab')
const storyRow = () => queryButton('Story')
const bars = () => screen.queryAllByTestId('gantt-bar')
const expectTitle = (text: string | RegExp) =>
  waitFor(() => expect(title()).toHaveTextContent(text), WAIT)
const expectSelection = (selection: object) =>
  waitFor(() => expect(slotNow().selection).toEqual(selection), WAIT)

function rowWith(testId: string, text: string): HTMLElement {
  const row = screen.queryAllByTestId(testId).find((el) => el.textContent?.includes(text))
  if (row === undefined) throw new Error(`no ${testId} showing ${text}`)
  return row
}
const turnRow = (label: string) => rowWith('diagnostics-turn-row', label)
const runRow = (text: string) => rowWith('diagnostics-run-row', text)
const callRow = (path: string) => rowWith('diagnostics-call-row', path)
const callRows = () => screen.queryAllByTestId('diagnostics-call-row')

const CONTROL = 'button, [role="button"]'

function controlOf(row: HTMLElement, which: 'press' | 'icon'): HTMLElement {
  const control = [row, ...Array.from(row.querySelectorAll<HTMLElement>(CONTROL))].find(
    (el) => el.matches(CONTROL) && (el.textContent !== '') === (which === 'press'),
  )
  if (control === undefined) throw new Error(`the row has no ${which}`)
  return control
}
/** The control that draws the row's text. */
const pressOf = (row: HTMLElement) => controlOf(row, 'press')
/** A phone header's one icon. */
const openActionOf = (row: HTMLElement) => controlOf(row, 'icon')

function seedCall(path: string, run: { actionId: string }): string {
  return httpCallSink.beginCall({
    method: 'POST',
    url: `https://api.example.com/v1/${path}`,
    requestHeaders: {},
    source: 'provider:p1',
    actionId: run.actionId,
  })
}

/** Phone: the turn opened in the tree, then its classifier pass pushed. */
async function pushThePass(): Promise<void> {
  await expectShown(() => turnRow('entry #47'))
  await userEvent.click(pressOf(turnRow('entry #47')))
  await expectShown(() => runRow('classifier'))
  // On phone the header's press opens its runs and selects nothing.
  await expect(slotNow().selection).toBeNull()
  await userEvent.click(pressOf(runRow('classifier')))
  await expectTitle('Diagnostics · classifier 3f9a2c')
}

/** Criterion 17: an arrival opens its turn, selects its run and puts its outcome back on. */
export const AnArrivalLandsOnItsRun: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(button('completed'))
    await expectText('No runs match your filter')

    await arrive(PASS.actionId)
    await expectShown(() => runRow('classifier'))
    await expectSelection(selectionOf(PASS))
    await expectPressed('completed', true)
    // Run-scope: the pass's bar alone.
    await waitFor(() => expect(bars()).toHaveLength(1), WAIT)
    await expect(hub().arrival).toBeNull()
    await expect(slotNow().detailPushed).toBe(false)
    await expect(title()).toHaveTextContent(/^Diagnostics$/)
  },
}

/** An arrival on another branch scrolls that branch's tree, new on screen, to its run's row. */
export const AnArrivalOnAnotherBranchScrollsToItsRun: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    // The oldest run of the fork, at the bottom of its tree.
    const onFork = storyRun({
      actionId: 'act_c1a55f1e',
      kind: 'periodic-classifier',
      branchId: 'br_fork',
      anchorEntryId: 'entry_48',
      targetEntryId: undefined,
      startedAt: T0,
    })
    recordRun(onFork)
    for (let turn = 1; turn <= 40; turn += 1) {
      const startedAt = T0 + turn * 60_000
      recordRun(storyRun({ actionId: `act_fork_${turn}`, branchId: 'br_fork', startedAt }))
      recordRun(storyRun({ actionId: `act_main_${turn}`, startedAt }))
    }
    await expectShown(() => screen.getAllByTestId('diagnostics-turn-row')[0]!)
    listScroller().scrollTop = 600
    await waitFor(() => expect(listScroller().scrollTop).toBe(600), WAIT)

    await arrive(onFork.actionId)
    await waitFor(() => {
      const row = runRow('classifier')
      // The detail pane has lists of its own by now.
      const view = row.closest('[role="list"]')!.parentElement!
      expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        view.getBoundingClientRect().top,
      )
      expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        view.getBoundingClientRect().bottom,
      )
      expect(view.scrollTop).toBeGreaterThan(0)
    }, WAIT)
    await expect(hub().selection).toMatchObject({ branchId: 'br_fork' })
    await expectSelection(selectionOf(onFork))
    await waitFor(() => expect(slotNow().focusKey).toBeNull(), WAIT)
  },
}

/** Criterion 17: an aged-out run's state stands beside the tree until a press, whatever lands. */
export const AnAgedOutArrivalStandsUntilTheNextPress: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    await expectShown(() => turnRow('entry #47'))
    await arrive(GONE)
    await expectShown(() => screen.getByText(AGED_OUT))
    await expect(turnRow('entry #47')).toBeVisible()

    recordRun(PASS)
    await waitFor(() => expect(turnRow('entry #47')).toHaveTextContent('2 runs'), WAIT)
    await expect(screen.getByText(AGED_OUT)).toBeVisible()
    await expect(hub().arrival).toMatchObject({ actionId: GONE, resolution: 'aged-out' })

    await userEvent.click(pressOf(turnRow('entry #47')))
    await waitFor(() => expect(screen.queryByText(AGED_OUT)).toBeNull(), WAIT)
    await expect(hub().arrival).toBeNull()
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)
  },
}

/** An aged-out run's state stands over what was selected, which a press brings back. */
export const AnAgedOutArrivalStandsOverASelection: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(pressOf(turnRow('entry #47')))
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)

    await arrive(GONE)
    await expectShown(() => screen.getByText(AGED_OUT))
    await expect(bars()).toHaveLength(0)

    await userEvent.click(button('aborted'))
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)
    await expect(screen.queryByText(AGED_OUT)).toBeNull()
  },
}

/** Criterion 17: each button opens its tab on the run, by the Turn tag. */
export const TheAgedOutButtonsOpenTheirTabs: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const opens = [
      ['Open Call log', 'calls'],
      ['Open Logs', 'logs'],
      ['Open Delta log', 'deltas'],
    ] as const
    for (const [name, tab] of opens) {
      await arrive(GONE)
      await userEvent.click(await findButton(name))
      await waitFor(() => expect(hub().activeTab).toBe(tab), WAIT)
      await waitFor(() => expect(hub().slots[tab].actionId).toBe(GONE), WAIT)
      await waitFor(() => expect(hub().arrival).toBeNull(), WAIT)
    }
  },
}

/** With no story picked the state fills the tab: no tree, no chips, no prompt. */
export const AnAgedOutArrivalWithNoStoryFillsTheTab: Story = {
  beforeEach: () => {
    diagnosticsHubStore.reset()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    await expectShown(() => within(body()).getByText(PICK_A_STORY))
    await arrive(GONE)
    await expectShown(() => within(body()).getByText(AGED_OUT))
    await expect(hub().selection).toEqual({ status: 'none' })
    await expect(within(body()).queryByText(PICK_A_STORY)).toBeNull()
    await expect(queryButton('completed')).toBeNull()
    await expect(screen.queryByTestId('diagnostics-turn-row')).toBeNull()
  },
}

/** Criterion 17: while an arrival waits, the tab shows what it showed, with no line of its own. */
export const AWaitingArrivalKeepsWhatShowed: Story = {
  beforeEach: () => {
    // The edit's own row never arrives, so its plan stays `wait`.
    __setDeltaLogReads({ ...log.reads, row: () => new Promise(() => {}) })
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(pressOf(turnRow('entry #47')))
    await waitFor(() => expect(bars()).toHaveLength(1), WAIT)

    await diagnosticsHubStore.arrive(
      { tab: 'turns', focusBranchId: 'br_main', focusDeltaId: 'delta_1' },
      HUB_STORY_DB,
    )
    await expect(hub().arrival).toMatchObject({ focusDeltaId: 'delta_1', resolution: 'ready' })
    await expect(turnRow('entry #47')).toBeVisible()
    await expect(bars()).toHaveLength(1)
    await expect(within(body()).queryByText('Loading the story…')).toBeNull()
    await expect(within(body()).queryByText(PICK_A_STORY)).toBeNull()
  },
}

/** Criterion 17: at turn-scope a row names its run, and the chip selects it in place. */
export const ARowsChipSelectsItsRun: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    seedCall('reply', REPLY)
    seedCall('classify', PASS)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(pressOf(turnRow('entry #47')))
    await waitFor(() => expect(callRows()).toHaveLength(2), WAIT)

    const chip = within(callRow('/v1/classify')).getByRole('button', { name: 'Turn act_3f9a2c11' })
    await userEvent.click(chip)
    await expectSelection(selectionOf(PASS))
    await waitFor(() => expect(callRows()).toHaveLength(1), WAIT)
    // At run-scope every row is the run's, so none says so.
    await expect(
      within(callRow('/v1/classify')).queryByRole('button', { name: /^Turn act_/ }),
    ).toBeNull()
    await expect(hub().arrival).toBeNull()
  },
}

/** A run picked while it writes is a turn of its own; its reply lands, and the pick goes with it. */
export const ARunPickedInFlightJoinsItsTurn: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const startedAt = Date.now() - 2000
    const live = storyRun({
      actionId: 'act_7d20b9e4',
      kind: 'per-turn',
      branchId: 'br_main',
      anchorEntryId: undefined,
      targetEntryId: undefined,
      startedAt,
      endedAt: undefined,
      outcome: undefined,
      phaseEvents: [{ phase: 'narrative', kind: 'enter', at: startedAt }],
    })
    recordRun(live)
    await expectShown(() => turnRow('no entry yet'))
    await userEvent.click(pressOf(turnRow('no entry yet')))
    await expectShown(() => runRow('per-turn'))
    await userEvent.click(pressOf(runRow('per-turn')))
    await expectSelection(selectionOf(live))

    turnCaptureSink.recordTargetEntry(live.actionId, 'entry_47')
    await expectShown(() => turnRow('entry #47'))
    recordRun(PASS)
    // Its turn is still open, with the pass beside it.
    await expectShown(() => runRow('classifier'))
    await expect(runRow('per-turn')).toBeVisible()
    turnCaptureSink.endTurn(live.actionId, 'completed')
    await waitFor(() => expect(runRow('per-turn')).not.toHaveTextContent('——'), WAIT)
    await expect(slotNow().selection).toEqual(selectionOf(live))
    await expect(bars()).toHaveLength(1)
    await expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull()
  },
}

const written: Record<string, readonly TurnBoundary[]> = {}

/** An entry written since the entries were read is read for: nothing else asks for its number. */
export const AnEntryWrittenLaterGetsItsNumber: Story = {
  beforeEach: () => {
    written.br_main = [reply(47, 91)]
    __setDeltaLogReads(createDeltaLogStoryReads([], {}, written).reads)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    await expectShown(() => turnRow('entry #47'))

    const live = { actionId: 'act_7d20b9e4', kind: 'per-turn', branchId: 'br_main' }
    turnCaptureSink.beginTurn(live)
    await expectShown(() => turnRow('no entry yet'))
    written.br_main = [reply(47, 91), reply(48, 97)]
    turnCaptureSink.recordTargetEntry(live.actionId, 'entry_48')
    turnCaptureSink.endTurn(live.actionId, 'completed')
    await expectShown(() => turnRow('entry #48'))
  },
}

/** A failed first read of the entries costs the labels and a turn's Deltas, until a run's write. */
export const AFailedEntriesReadKeepsTheInspector: Story = {
  beforeEach: () => {
    log.setFailing(true)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(REPLY)
    seedCall('reply', REPLY)
    logger.warn('provider.reply_cut_off', {}, { actionId: REPLY.actionId })
    await waitFor(
      () =>
        expect(getDiagnosticsSnapshot().logEntries.map((entry) => entry.kind)).toContain(
          'app.turn_boundaries_failed',
        ),
      WAIT,
    )

    await expectShown(() => turnRow('entry …'))
    await userEvent.click(pressOf(turnRow('entry …')))
    await expectShown(() => callRow('/v1/reply'))
    await expectShown(() => rowWith('diagnostics-log-row', 'provider.reply_cut_off'))
    await expect(bars()).toHaveLength(1)
    const header = () => screen.getByTestId('diagnostics-context-header')
    await expect(header()).toHaveTextContent('entry …')
    await expect(body()).not.toHaveTextContent('entry (removed)')
    // Which edits are the turn's can't be told without the entries.
    await expectText("The deltas couldn't be read.")

    log.setFailing(false)
    pipelineEventBus.emit({ type: 'delta_group_emitted', actions: [], entryId: 'entry_47' })
    await expectShown(() => turnRow('entry #47'))
    await waitFor(() => expect(header()).toHaveTextContent('entry #47'), WAIT)
    await expect(body()).not.toHaveTextContent('entry …')
    await expectText('Deltas (0)')
  },
}

/** Tablet: tree and detail side by side, and neither a press nor an arrival pushes anything. */
export const TabletShowsBothPanesAndPushesNothing: Story = {
  globals: TABLET,
  play: async () => {
    await waitForTier('tablet', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    await expectShown(() => turnRow('entry #47'))
    // What the detail pane takes off the window's width to choose its rows' form.
    await expect(turnRow('entry #47').getBoundingClientRect().width).toBe(340)
    await expectText('Select a turn or run from the list to inspect.')
    await expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull()
    await userEvent.click(pressOf(turnRow('entry #47')))
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)
    await expect(screen.getByTestId('diagnostics-context-header')).toHaveTextContent('entry #47')
    await arrive(PASS.actionId)
    await waitFor(() => expect(bars()).toHaveLength(1), WAIT)
    await expect(turnRow('entry #47')).toBeVisible()
    await expect(slotNow().detailPushed).toBe(false)
    await expect(title()).toHaveTextContent(/^Diagnostics$/)
    await expect(tabSelect()).toBeVisible()
  },
}

/** Criterion 19: a run's press pushes its detail; Back returns to the tree with the run picked. */
export const PhoneARunPushesAndBackReturns: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    await expectShown(() => turnRow('entry #47'))
    for (const outcome of ['completed', 'aborted', 'failed']) {
      await expect(button(outcome)).toBeVisible()
    }
    await expect(button('Branch')).toHaveClass('h-control-xs')

    await pushThePass()
    await expect(tabSelect()).toBeNull()
    await expect(storyRow()).toBeNull()
    await expect(runRow('classifier')).not.toBeVisible()
    await waitFor(() => expect(bars()).toHaveLength(1), WAIT)

    await userEvent.click(button('Back'))
    await expectTitle(/^Diagnostics$/)
    await expectShown(() => runRow('classifier'))
    await expect(tabSelect()).toBeVisible()
    await expect(storyRow()).toBeVisible()
    await expect(slotNow().selection).toEqual(selectionOf(PASS))
    // Unmounted, not hidden: an unseen pane reads and ticks nothing.
    await expect(bars()).toHaveLength(0)
  },
}

const TURNS_PAST_A_SCREEN = 60

/** Landed on behind its pushed detail, a run far down the tree is scrolled to once Back shows it. */
export const PhoneBackShowsTheRunAnArrivalLandedOn: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(PASS)
    for (let turn = 1; turn <= TURNS_PAST_A_SCREEN; turn += 1) {
      const startedAt = T0 + turn * 60_000
      recordRun(storyRun({ actionId: `act_later_${turn}`, startedAt }))
    }
    await expectShown(() => screen.getAllByTestId('diagnostics-turn-row')[0]!)
    await expect(() => turnRow('entry #47')).toThrow()

    await arrive(PASS.actionId)
    await expectTitle('Diagnostics · classifier 3f9a2c')
    await waitFor(() => expect(bars()).toHaveLength(1), WAIT)
    await expect(slotNow().focusKey).toBe('run:act_3f9a2c11')

    await userEvent.click(button('Back'))
    await waitFor(() => {
      const row = runRow('classifier').getBoundingClientRect()
      const view = listScroller().getBoundingClientRect()
      expect(row.top).toBeGreaterThanOrEqual(view.top)
      expect(row.bottom).toBeLessThanOrEqual(view.bottom)
      expect(listScroller().scrollTop).toBeGreaterThan(0)
    }, WAIT)
    await waitFor(() => expect(slotNow().focusKey).toBeNull(), WAIT)
  },
}

/** Criterion 19: a header's open action pushes the turn; its rows' Sheets stay out of the slot. */
export const PhoneAHeaderOpensItsTurn: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    seedCall('reply', REPLY)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(openActionOf(turnRow('entry #47')))
    await expectTitle('Diagnostics · entry #47')
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)

    await expectShown(() => callRow('/v1/reply'))
    await userEvent.click(pressOf(callRow('/v1/reply')))
    await expectShown(() => screen.getByRole('dialog'))
    await sheetAtRest()
    const sheet = screen.getByRole('dialog')
    await expect(within(sheet).getByRole('button', { name: 'Call log' })).toBeVisible()
    await expect(slotNow().openCallId).toBeNull()
    await userEvent.keyboard('{Escape}')
    await expectNoDialog()
    await expect(title()).toHaveTextContent('Diagnostics · entry #47')
  },
}

/** How tall `text`'s font draws, from its highest ascent to its lowest descent. */
function fontHeight(text: HTMLElement): number {
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(text)
  const paint = document.createElement('canvas').getContext('2d')
  if (paint === null) throw new Error('No canvas')
  paint.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = paint.measureText('y')
  return fontBoundingBoxAscent + fontBoundingBoxDescent
}

function baselineOf(text: HTMLElement): number {
  const mark = document.createElement('span')
  mark.style.display = 'inline-block'
  text.append(mark)
  const { bottom } = mark.getBoundingClientRect()
  mark.remove()
  return bottom
}

/** The subtitle clips to its box, so the box holds the tail of its `y`, level with the prefix. */
export const PhoneTheSubtitleKeepsItsDescenders: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(REPLY)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(openActionOf(turnRow('entry #47')))
    await expectTitle('Diagnostics · entry #47')

    const subtitle = within(title()).getByText('entry #47')
    await expect(getComputedStyle(subtitle).overflowY).toBe('hidden')
    await expect(subtitle.clientHeight).toBeGreaterThanOrEqual(fontHeight(subtitle))
    const prefix = title().firstElementChild as HTMLElement
    await expect(prefix).toHaveTextContent('Diagnostics ·')
    await expect(Math.abs(baselineOf(subtitle) - baselineOf(prefix))).toBeLessThan(0.5)
  },
}

/** Left through one of its buttons, an aged-out state takes its push along: the pickers are back. */
export const PhoneAnAgedOutArrivalLeftAndComeBackTo: Story = {
  globals: PHONE,
  beforeEach: () => {
    diagnosticsHubStore.reset()
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    await arrive(GONE)
    await expectShown(() => within(body()).getByText(AGED_OUT))
    await expectTitle('Diagnostics · turn 0dd5ee aged out')
    await expect(tabSelect()).toBeNull()

    await userEvent.click(button('Open Call log'))
    await waitFor(() => expect(hub().activeTab).toBe('calls'), WAIT)
    await expect(hub().slots.calls.actionId).toBe(GONE)

    diagnosticsHubStore.openTab('turns')
    await expectShown(() => within(body()).getByText(PICK_A_STORY))
    await expect(title()).toHaveTextContent(/^Diagnostics$/)
    await expect(tabSelect()).toBeVisible()
    await expect(storyRow()).toBeVisible()
  },
}

/** Coming to the hub from a story drops an aged-out arrival, and with nothing selected its push. */
export const PhoneARouteParamTakesADeadEndAway: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(REPLY)
    await arrive(GONE)
    await expectTitle('Diagnostics · turn 0dd5ee aged out')

    await diagnosticsHubStore.selectFromParam(
      { kind: 'story', storyId: 'story_tower' },
      HUB_STORY_DB,
    )
    await expectTitle(/^Diagnostics$/)
    await expectShown(() => turnRow('entry #47'))
    await expect(tabSelect()).toBeVisible()
    await expect(storyRow()).toBeVisible()
    await expect(slotNow()).toMatchObject({ selection: null, detailPushed: false })
  },
}

/** Another branch picked under a pushed detail steps it back; nothing claims to have aged out. */
export const PhoneABranchSwitchStepsTheDetailBack: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(REPLY)
    recordRun(PASS)
    recordRun(ON_FORK)
    await pushThePass()

    diagnosticsHubStore.pickBranch('br_fork')
    await expectTitle(/^Diagnostics$/)
    await expectShown(() => turnRow('entry #48'))
    await expect(tabSelect()).toBeVisible()
    await expect(bars()).toHaveLength(0)
    await expect(slotNow()).toMatchObject({ detailPushed: false, agedOutNote: false })
    await expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull()

    // Picked again, the branch still has its open turn and its run selected.
    diagnosticsHubStore.pickBranch('br_main')
    await expectShown(() => runRow('classifier'))
    await expect(slotNow().selection).toEqual(selectionOf(PASS))
    await expect(title()).toHaveTextContent(/^Diagnostics$/)
  },
}

/** `landed` turns the buffer over, with a selected run gone from it: the note goes up. */
async function ageOutASelection(
  landed: TurnCapture,
  { detailPushed }: { detailPushed: boolean },
): Promise<void> {
  diagnosticsHubStore.setSlot('turns', (slot) => ({
    ...slot,
    detailPushed,
    selection: { kind: 'run', actionId: GONE },
  }))
  recordRun(landed)
  await expectText(AGED_OUT_NOTE)
  await waitFor(() => expect(slotNow()).toMatchObject({ selection: null, agedOutNote: true }), WAIT)
}

/** The note is the evicted selection's: it stands while its branch does and goes with it. */
export const AnotherBranchOrStoryEndsTheAgedOutNote: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(ON_FORK)
    await ageOutASelection(REPLY, { detailPushed: false })
    recordRun(PASS)
    await waitFor(() => expect(turnRow('entry #47')).toHaveTextContent('2 runs'), WAIT)
    await expect(screen.getByText(AGED_OUT_NOTE)).toBeVisible()

    diagnosticsHubStore.pickBranch('br_fork')
    await expectShown(() => turnRow('entry #48'))
    await waitFor(() => expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull(), WAIT)
    await expect(slotNow().agedOutNote).toBe(false)
    await expectText('Select a turn or run from the list to inspect.')

    await ageOutASelection(IN_HARBOR, { detailPushed: false })
    await diagnosticsHubStore.pickStory('story_harbor', HUB_STORY_DB)
    await expectShown(() => turnRow('entry #12'))
    await expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull()
    await expect(slotNow().agedOutNote).toBe(false)
  },
}

/** Leaving the tab ends the note, so a branch picked on another tab never comes back to it. */
export const LeavingTheTabEndsTheAgedOutNote: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    recordRun(ON_FORK)
    await ageOutASelection(REPLY, { detailPushed: false })

    diagnosticsHubStore.openTab('deltas')
    await waitFor(() => expect(screen.queryByTestId('diagnostics-turn-row')).toBeNull(), WAIT)
    diagnosticsHubStore.pickBranch('br_fork')
    diagnosticsHubStore.openTab('turns')
    await expectShown(() => turnRow('entry #48'))
    await expectText('Select a turn or run from the list to inspect.')
    await expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull()
    await expect(slotNow().agedOutNote).toBe(false)
  },
}

/** Evicted while the hub was closed, or on another tab: the note goes up as the tab mounts. */
export const ANoteRaisedAsTheTabMountsStands: Story = {
  beforeEach: () => {
    recordRun(REPLY)
    diagnosticsHubStore.setSlot('turns', (slot) => ({
      ...slot,
      selection: { kind: 'run', actionId: GONE },
    }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectText(AGED_OUT_NOTE)
    await expectShown(() => turnRow('entry #47'))
    await expect(slotNow()).toMatchObject({ selection: null, agedOutNote: true })
    await expect(screen.getByText(AGED_OUT_NOTE)).toBeVisible()
  },
}

/** The note held a pushed detail up on phone: with it gone, the detail steps back to the tree. */
export const PhoneABranchSwitchTakesTheNotesPushAlong: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(ON_FORK)
    await ageOutASelection(REPLY, { detailPushed: true })
    await expectTitle('Diagnostics · nothing selected')

    diagnosticsHubStore.pickBranch('br_fork')
    await expectTitle(/^Diagnostics$/)
    await expectShown(() => turnRow('entry #48'))
    await expect(tabSelect()).toBeVisible()
    await expect(screen.queryByText(AGED_OUT_NOTE)).toBeNull()
    await expect(slotNow()).toMatchObject({ detailPushed: false, agedOutNote: false })
  },
}

// The capture buffer's cap (observability.md → Eviction).
const CAPTURES_CAP = 100

/** Evicted behind another tab, a selection is said to have aged out once its own tab is back. */
export const ASelectionEvictedBehindAnotherTabIsNoted: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    // The first recorded is the first to go.
    recordRun(PASS)
    recordRun(REPLY)
    await expectShown(() => turnRow('entry #47'))
    await userEvent.click(pressOf(turnRow('entry #47')))
    await expectShown(() => runRow('classifier'))
    await userEvent.click(pressOf(runRow('classifier')))
    await expectSelection(selectionOf(PASS))

    diagnosticsHubStore.openTab('calls')
    await waitFor(() => expect(screen.queryByTestId('diagnostics-turn-row')).toBeNull(), WAIT)
    for (let run = 3; run <= CAPTURES_CAP + 1; run += 1) {
      recordRun(storyRun({ actionId: `act_later_${run}`, branchId: 'br_fork' }))
    }
    await expect(slotNow()).toMatchObject({ selection: selectionOf(PASS), agedOutNote: false })

    diagnosticsHubStore.openTab('turns')
    await expectText(AGED_OUT_NOTE)
    await expectShown(() => turnRow('entry #47'))
    await expect(slotNow()).toMatchObject({ selection: null, agedOutNote: true })
  },
}

/** Evicted under its open Sheet: the Sheet goes, the detail stays pushed and says why. */
export const PhoneARunEvictedUnderItsSheet: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    // The first recorded is the first to go.
    recordRun(PASS)
    recordRun(REPLY)
    seedCall('classify', PASS)
    await pushThePass()
    await expectShown(() => callRow('/v1/classify'))
    await userEvent.click(pressOf(callRow('/v1/classify')))
    await expectShown(() => screen.getByRole('dialog'))
    await sheetAtRest()

    for (let run = 3; run <= CAPTURES_CAP + 1; run += 1) {
      recordRun(
        storyRun({
          actionId: `act_later_${run}`,
          branchId: 'br_fork',
          anchorEntryId: 'entry_48',
          startedAt: T0 + run * 60_000,
          endedAt: T0 + run * 60_000 + 1000,
        }),
      )
    }
    await expectNoDialog()
    await expectText(AGED_OUT_NOTE)
    await expectTitle('Diagnostics · nothing selected')
    await expect(slotNow()).toMatchObject({ selection: null, detailPushed: true })

    await userEvent.click(button('Back'))
    await expectTitle(/^Diagnostics$/)
    // Its turn is still there, with the run that is left.
    await expectShown(() => turnRow('entry #47'))
    await expect(turnRow('entry #47')).toHaveTextContent('1 run')
    await expect(slotNow().agedOutNote).toBe(false)
  },
}

// Past entry #47's create, at 91 in BOUNDARIES. A create: an update's wording needs a database.
const EDIT = storyDelta({
  id: 'delta_edit',
  branchId: 'br_main',
  entryId: null,
  actionId: 'act_ed17c0de',
  logPosition: 95,
  source: 'user_edit',
  op: 'create',
  undoPayload: null,
  targetId: 'char_mira',
})
const UNPLACED = "This edit's turn has no capture in the buffer"
const TURN_47 = { kind: 'turn', key: 'br_main:entry_47' }

const arriveAtTheEdit = (focusBranchId = 'br_main') =>
  diagnosticsHubStore.arrive({ tab: 'turns', focusBranchId, focusDeltaId: EDIT.id }, HUB_STORY_DB)

/** As the app sends it: from the Delta log, so the inspector mounts with the arrival held. */
async function leaveForTheDeltaLog(): Promise<void> {
  diagnosticsHubStore.openTab('deltas')
  await waitFor(() => expect(screen.queryByTestId('diagnostics-turn-row')).toBeNull(), WAIT)
}

/** Criterion 17: an edit selects the turn it was made after, whose Deltas list it. */
export const AUserEditSelectsItsTurn: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    log.setRows([EDIT])
    recordRun(REPLY)
    recordRun(PASS)
    await expectShown(() => turnRow('entry #47'))
    await arriveAtTheEdit()
    await expectSelection(TURN_47)
    await expect(hub().arrival).toBeNull()
    // Turn-scope: both runs' bars, and the edit's row names its own action.
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)
    await expect(await findButton('Turn act_ed17c0de')).toBeVisible()
    await expect(screen.queryByText(UNPLACED)).toBeNull()
  },
}

/** Criterion 17: the dead end stands though the turn comes back, and goes with the next press. */
export const AnUnplacedEditStandsUntilTheNextPress: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    log.setRows([EDIT])
    await arriveAtTheEdit()
    await expectText(UNPLACED)

    recordRun(REPLY)
    await expectShown(() => turnRow('entry #47'))
    await expect(screen.getByText(UNPLACED)).toBeVisible()
    await expect(slotNow().selection).toBeNull()
    await expect(hub().arrival).toMatchObject({ focusDeltaId: EDIT.id })

    await userEvent.click(pressOf(turnRow('entry #47')))
    await waitFor(() => expect(screen.queryByText(UNPLACED)).toBeNull(), WAIT)
    await expect(hub().arrival).toBeNull()
    await expectSelection(TURN_47)
  },
}

/** An edit whose row is gone has nothing to open. */
export const AGoneEditOffersNoButton: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await arriveAtTheEdit()
    await expectText(UNPLACED)
    await expect(queryButton('Open Delta log')).toBeNull()
  },
}

/** Phone: the dead end is pushed and named, and its button leaves no push behind. */
export const PhoneAnUnplacedEditOpensItsDelta: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    log.setRows([EDIT])
    await arriveAtTheEdit()
    await expectText(UNPLACED)
    await expectTitle('Diagnostics · user edit')
    await expect(tabSelect()).toBeNull()

    await userEvent.click(button('Open Delta log'))
    await waitFor(() => expect(hub().activeTab).toBe('deltas'), WAIT)
    await waitFor(() => expect(hub().slots.deltas.actionId).toBe(EDIT.actionId), WAIT)
    await expectShown(() => screen.getByTestId('diagnostics-delta-row'))
    await expect(slotNow().detailPushed).toBe(false)
    await waitFor(() => expect(tabSelect()).toBeVisible(), WAIT)
  },
}

/** Phone: an edit sent from the Delta log lands pushed, and stays so. */
export const PhoneAUserEditPushesItsTurn: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    log.setRows([EDIT])
    recordRun(REPLY)
    recordRun(PASS)
    await leaveForTheDeltaLog()

    await arriveAtTheEdit()
    await expectTitle('Diagnostics · entry #47')
    await waitFor(() => expect(bars()).toHaveLength(2), WAIT)
    await expect(hub().arrival).toBeNull()
    await expect(slotNow()).toMatchObject({ selection: TURN_47, detailPushed: true })
  },
}

/** Phone: an edit of a branch that can't be read is pushed over the tree, and Back leaves it. */
export const PhoneAnUnreadableEditIsPushed: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    recordRun(REPLY)
    await leaveForTheDeltaLog()

    await arriveAtTheEdit('br_gone')
    await expectText(UNPLACED)
    await expectTitle('Diagnostics · user edit')
    await expect(queryButton('Open Delta log')).toBeNull()
    await expect(slotNow().detailPushed).toBe(true)

    await userEvent.click(button('Back'))
    await expectTitle(/^Diagnostics$/)
    await expectShown(() => turnRow('entry #47'))
    await expect(hub().arrival).toBeNull()
    await expect(screen.queryByText(UNPLACED)).toBeNull()
  },
}
