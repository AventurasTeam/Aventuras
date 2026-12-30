import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { configureDiagnosticsGate } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { PER_TURN_KIND } from '@/lib/pipeline'
import { capturesChanged } from '@/lib/probe'
import {
  diagnosticsHubStore,
  generationStore,
  withAllCapturesShown,
  withNoCapture,
  type ProbeOpenMissing,
  type RunState,
} from '@/lib/stores'

import { CAPTURE_ROWS, captureRow, readableSummary } from './fixtures/capture-rows'
import { lightCaptureRow } from './fixtures/light-capture'
import { __setProbeReads } from './reads'
import { __setDeltaLogReads } from '../delta-log/reads'
import { HubView } from '../hub-view'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import {
  button,
  expectPressed,
  expectScrollsIntoView,
  expectShown,
  findButton,
  PHONE,
  queryButton,
  resetHub,
  ShortWindow,
  WAIT,
} from '../stories/tab-plays'
import { HUB_TABS } from '../tabs'

const FRAME_STYLE = { height: 720 } as const

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 'story_tower', currentBranchId: 'br_main' }],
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
      forkEntryId: 'entry_40',
      createdAt: 2,
    },
  ],
}

const entry = (
  position: number,
  kind: TurnBoundary['kind'],
  createActionId: string,
): TurnBoundary => ({
  entryId: `entry_${position}`,
  position,
  kind,
  createPosition: position * 2,
  createActionId,
})
const BOUNDARIES: Readonly<Record<string, readonly TurnBoundary[]>> = {
  br_main: [
    entry(46, 'user_action', 'act_run46'),
    entry(47, 'ai_reply', 'act_run46'),
    entry(48, 'user_action', 'act_run48'),
  ],
  br_fork: [],
}
/** Both on `main`, neither taken for an entry the stories press. */
const ROWS = [CAPTURE_ROWS.deep, CAPTURE_ROWS.failed]
/** The one the unanswered turn's run writes. */
const LANDED = captureRow({
  id: 'pc_landed',
  actionId: 'act_run48',
  targetEntryId: 'entry_48',
  summary: readableSummary({ entry_number: 48 }),
})
let probe = createProbeStoryReads(ROWS)

type Pressed = Omit<ProbeOpenMissing, 'kind'>
const ANSWERED: Pressed = {
  branchId: 'br_main',
  entryId: 'entry_47',
  entryNumber: 47,
  unanswered: false,
}
const UNANSWERED: Pressed = {
  branchId: 'br_main',
  entryId: 'entry_48',
  entryNumber: 48,
  unanswered: true,
}

/** The state a press lands on, over a list filtered to `Failed`. */
const show = (pressed: Pressed) =>
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withNoCapture({ ...slot, filter: 'failed' }, pressed),
  )

const liveRun = (over: Partial<RunState> = {}): RunState => ({
  runId: 'run_live',
  kind: PER_TURN_KIND,
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId: 'act_run48',
  storyId: 'story_tower',
  branchId: 'br_main',
  abortController: new AbortController(),
  currentPhase: 'retrieval',
  intermediates: {},
  terminal: new Promise<void>(() => {}),
  resolveTerminal: () => {},
  ...over,
})

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/NoCapture',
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
    generationStore.__reset()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    __setProbeReads(createProbeStoryReads(ROWS).reads)
    __setDeltaLogReads(createDeltaLogStoryReads([], {}, BOUNDARIES).reads)
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    show(ANSWERED)
    return () => {
      resetHub()
      generationStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof HubView>

const TITLE = 'No capture for this turn'
const REASONS =
  'The probe was off when it ran, its capture was replaced at the cap or deleted, or it failed to save. A copied story or a new branch starts with none.'
const ANY_REASON = /probe was off|replaced at the cap|failed to save|copied story/
const NOT_YET = "This turn's capture isn't written yet"
const SHOW_ALL = 'Show all captures'

const title = () => screen.getByTestId('diagnostics-hub-title')
const body = () => screen.getByTestId('diagnostics-hub-body')
const list = () => screen.getByTestId('diagnostics-capture-list')
const cards = () => screen.queryAllByRole('button', { name: /^entry #\d+/ })
const expectReasons = () => waitFor(() => expect(body()).toHaveTextContent(REASONS), WAIT)

async function expectNotYet(): Promise<void> {
  await waitFor(() => expect(body()).toHaveTextContent(NOT_YET), WAIT)
  await expect(body()).not.toHaveTextContent(ANY_REASON)
}

const at = (tier: Tier, walk: () => Promise<void>) => async (): Promise<void> => {
  await waitForTier(tier, WAIT)
  await expectShown(() => screen.getByText(TITLE))
  await walk()
}

/** `Show all captures`: the list, in the same tab, with nothing filtered out. */
async function showAll(): Promise<void> {
  await userEvent.click(button(SHOW_ALL))
  await waitFor(() => expect(list()).toBeVisible(), WAIT)
  await expect(diagnosticsHubStore.getHub().slots.probe.open).toBeNull()
  await expectPressed('All', true)
  await expectPressed('Failed', false)
  await waitFor(() => expect(cards()).toHaveLength(ROWS.length), WAIT)
  await expect(screen.queryByText(TITLE)).toBeNull()
  await expect(title()).toHaveTextContent(/^Diagnostics$/)
}

/** Canon's reasons, over the list, under the pressed entry's number. */
export const DesktopReasons: Story = {
  play: at('desktop', async () => {
    await expectReasons()
    await expect(body()).not.toHaveTextContent(NOT_YET)
    await expect(title()).toHaveTextContent('Diagnostics · entry #47')
    await expect(queryButton('All')).toBeNull()
    await expect(screen.getByRole('tablist')).toBeVisible()
    await expect(button('Story')).toBeVisible()
    await showAll()
  }),
}

/** Phone: a pushed state takes the hub's tab picker and story row, as an open capture does. */
export const PhoneReasons: Story = {
  globals: PHONE,
  play: at('phone', async () => {
    await expectReasons()
    await expect(title()).toHaveTextContent('Diagnostics · entry #47')
    await expect(queryButton('Diagnostics tab')).toBeNull()
    await expect(queryButton('Story')).toBeNull()
    await expect(button(SHOW_ALL).offsetHeight).toBeGreaterThanOrEqual(44)
    await showAll()
    await expect(button('Diagnostics tab')).toBeVisible()
    await expect(button('Story')).toBeVisible()
  }),
}

async function walkNotYet(): Promise<void> {
  await expectNotYet()
  await expect(title()).toHaveTextContent('Diagnostics · entry #48')
  await expect(button(SHOW_ALL)).toBeVisible()

  generationStore.finishRun('run_live')
  await expectReasons()
  await expect(body()).not.toHaveTextContent(NOT_YET)
}

const beforeAFirstTakesCapture = () => {
  show(UNANSWERED)
  generationStore.startRun(liveRun())
}

/** R18: with the turn's run live its capture is still to come; the sentence goes with the run. */
export const DesktopNotWrittenYet: Story = {
  beforeEach: beforeAFirstTakesCapture,
  play: at('desktop', walkNotYet),
}
export const PhoneNotWrittenYet: Story = {
  globals: PHONE,
  beforeEach: beforeAFirstTakesCapture,
  play: at('phone', walkNotYet),
}

// The hub's own region, not a toast's: mounted ahead of what it says, or it would say nothing.
const spoken = () => within(body()).getByRole('status')
const OPENED = "This turn's capture is open."

/** No press led to it, so a screen reader is told; of the same capture's card, pressed, nothing. */
export const TheCaptureThatOpensItselfIsAnnounced: Story = {
  beforeEach: () => {
    beforeAFirstTakesCapture()
    probe = createProbeStoryReads(ROWS)
    const { id, branchId, capturedAt, actionId, targetEntryId } = LANDED
    probe.setCapture(id, lightCaptureRow({ id, branchId, capturedAt, actionId, targetEntryId }))
    __setProbeReads(probe.reads)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectNotYet()
    const region = spoken()
    await expect(region).toBeEmptyDOMElement()

    probe.addRow(LANDED)
    capturesChanged()
    await waitFor(() => expect(title()).toHaveTextContent('Diagnostics · entry #48'), WAIT)
    await waitFor(() => expect(region).toHaveTextContent(OPENED), WAIT)
    await expect(region).toBeInTheDocument()
    // Said, and not drawn.
    await expect(getComputedStyle(region).clip).toBe('rect(0px, 0px, 0px, 0px)')

    diagnosticsHubStore.setSlot('probe', withAllCapturesShown)
    await waitFor(() => expect(region).toBeEmptyDOMElement(), WAIT)
    await userEvent.click(await screen.findByRole('button', { name: /^entry #48/ }, WAIT))
    await waitFor(() => expect(title()).toHaveTextContent('Diagnostics · entry #48'), WAIT)
    await expect(region).toBeEmptyDOMElement()
  },
}

/** Another branch's turn, or a pass on this one, writes no capture for this entry. */
export const OtherRunsKeepTheReasons: Story = {
  beforeEach: () => {
    show(UNANSWERED)
    generationStore.startRun(liveRun({ runId: 'run_fork', branchId: 'br_fork' }))
    generationStore.startRun(
      liveRun({ runId: 'run_pass', kind: 'periodic-classifier', gateBehavior: 'no-gate' }),
    )
  },
  play: at('desktop', async () => {
    await expectReasons()
    await expect(body()).not.toHaveTextContent(NOT_YET)
    // The turn's own, over the same two.
    generationStore.startRun(liveRun())
    await expectNotYet()
  }),
}

/** A run writes one capture, for the branch's last entry: an answered turn has none coming. */
export const AnAnsweredTurnKeepsTheReasons: Story = {
  beforeEach: () => {
    generationStore.startRun(liveRun())
  },
  play: at('desktop', async () => {
    await expectReasons()
    await expect(body()).not.toHaveTextContent(NOT_YET)
  }),
}

/** The button goes with its state: Tab goes on in the list that takes its place. */
export const ShowAllLeavesTheFocusInTheTab: Story = {
  play: at('desktop', async () => {
    button(SHOW_ALL).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(list()).toBeVisible(), WAIT)
    await waitFor(() => expect(document.activeElement).toContainElement(list()), WAIT)
    await expect(body()).not.toHaveFocus()
    await expect(body()).toContainElement(document.activeElement as HTMLElement)

    await userEvent.tab()
    await expect(button('All')).toHaveFocus()
  }),
}

/** A window too short for the state scrolls to its button. */
export const ScrollsInAShortWindow: Story = {
  decorators: [
    (Story) => (
      <ShortWindow height={240}>
        <Story />
      </ShortWindow>
    ),
  ],
  play: async () => {
    await waitForTier('desktop', WAIT)
    const showAllCaptures = await findButton(SHOW_ALL)
    await expectScrollsIntoView(showAllCaptures)
    await userEvent.click(showAllCaptures)
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull(), WAIT)
  },
}
