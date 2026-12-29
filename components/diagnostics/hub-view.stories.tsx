import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ComponentType } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  httpCallSink,
} from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { escapeRegExp } from '@/lib/regexp'
import { diagnosticsHubStore, rehydrateStories, storiesStore, type HubTabId } from '@/lib/stores'

import { HubView } from './hub-view'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from './stories/hub-story-reads'
import { storiesDb } from './stories/stories-db'
import { HubTabBadge } from './tab-badge'
import { HUB_TABS, type HubTabEntry } from './tabs'

const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 'story_tower', currentBranchId: 'br_tower_main' }],
  branches: [
    {
      id: 'br_tower_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
  ],
}

const BADGE_COUNTS: Record<HubTabId, number> = { probe: 1, turns: 2, calls: 12, logs: 3, deltas: 7 }
const STUB_PUSHED = 'stub-pushed'
const LOADING = 'Loading the story…'
const PICK_A_STORY = 'Pick a story'
const NO_STORIES = 'No stories yet'

// A plain spy: Storybook restores every fn() before each story, implementation included.
const stepBackCalls = fn()

function StubSubtitle() {
  return <Text>Stub detail</Text>
}

// Borrows the calls slot's `expandedId`, so the shell's plays lean on no tab's own push.
const STUB_BACK: NonNullable<HubTabEntry['back']> = {
  isPushed: (state) => state.slots.calls.expandedId === STUB_PUSHED,
  stepBack: () => {
    stepBackCalls()
    diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, expandedId: null }))
  },
  Subtitle: StubSubtitle,
}

function pushStubDetail(): void {
  diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, expandedId: STUB_PUSHED }))
}

function stubBody(id: HubTabId): ComponentType {
  return function StubBody() {
    return <Text testID={`stub-body-${id}`}>{`${id} body`}</Text>
  }
}

function stubBadge(id: HubTabId): ComponentType {
  return function StubBadge() {
    return <HubTabBadge tab={id} count={BADGE_COUNTS[id]} tone="neutral" />
  }
}

// The registry's ids, labels and anchoring, with stub bodies and badges; only the probe can push.
const STUB_ENTRIES: readonly HubTabEntry[] = HUB_TABS.map((entry) => ({
  ...entry,
  Body: stubBody(entry.id),
  Badge: stubBadge(entry.id),
  back: entry.id === 'probe' ? STUB_BACK : undefined,
}))

// A fresh port per story, so a hold a failed play left open never reaches the next one.
let reads = createHubStoryReads(FIXTURE)

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/HubView',
  component: HubView,
  parameters: { layout: 'fullscreen' },
  args: {
    entries: STUB_ENTRIES,
    enabled: true,
    onLeave: fn(),
    onOpenSettings: fn(),
    actions: <Text>Stub actions</Text>,
  },
  decorators: [
    (Story) => (
      <View>
        <TierMark />
        <View style={{ height: 720 }}>
          <Story />
        </View>
      </View>
    ),
  ],
  beforeEach: async () => {
    reads = createHubStoryReads(FIXTURE)
    diagnosticsHubStore.reset()
    diagnosticsHubStore.__setReads(reads)
    await rehydrateStories(
      storiesDb([
        { id: 'story_tower', title: 'The Tower of Aria', currentBranchId: 'br_tower_main' },
      ]),
    )
    return () => {
      diagnosticsHubStore.reset()
      diagnosticsHubStore.__setReads()
      storiesStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof HubView>

const title = () => screen.getByTestId('diagnostics-hub-title')
const body = () => screen.getByTestId('diagnostics-hub-body')
const stubBodyOf = (id: HubTabId) => screen.queryByTestId(`stub-body-${id}`)
const storyRow = () => screen.queryByRole('button', { name: 'Story' })
const branchPicker = () => screen.queryByRole('button', { name: 'Branch' })
const tabSelect = () => screen.queryByRole('button', { name: t('diagnostics:tabSelect.label') })
const backButton = () => screen.getByRole('button', { name: 'Back' })
const tab = (id: HubTabId) =>
  screen.getByRole('tab', { name: new RegExp(`^${escapeRegExp(t(`diagnostics:tabs.${id}`))}`) })

/** Criterion 12: the gate off shows canon's master-off state; its link is the Diagnostics tab's. */
export const MasterOff: Story = {
  args: { enabled: false },
  // A detail left pushed takes neither the bar nor Back while the hub is off.
  beforeEach: pushStubDetail,
  play: async ({ args }) => {
    expect(
      await screen.findByText('Diagnostics is off — turn on the master toggle to enable capture'),
    ).toBeInTheDocument()
    // As close as a filtered-out list's sentence and buttons.
    const sentence = screen.getByText(/^Diagnostics is off/).getBoundingClientRect()
    const link = screen.getByRole('button', { name: 'Open App Settings · Diagnostics' })
    expect(link.getBoundingClientRect().top - sentence.bottom).toBe(16)
    expect(title()).toHaveTextContent(/^Diagnostics$/)
    expect(screen.getByText('Stub actions')).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(storyRow()).toBeNull()
    expect(screen.queryByTestId('diagnostics-hub-body')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Open App Settings · Diagnostics' }))
    expect(args.onOpenSettings).toHaveBeenCalledTimes(1)
    expect(args.onOpenSettings).toHaveBeenCalledWith('/settings?tab=diagnostics')
    expect(args.onLeave).not.toHaveBeenCalled()
    await userEvent.click(backButton())
    expect(args.onLeave).toHaveBeenCalledTimes(1)
    expect(stepBackCalls).not.toHaveBeenCalled()
  },
}

/** Criterion 12: five tabs with badges; no stored tab opens the probe, which prompts a pick. */
export const DesktopStripOpensOnTheProbe: Story = {
  play: async () => {
    await waitForTier('desktop')
    const tabs = await screen.findAllByRole('tab')
    expect(tabs).toHaveLength(5)
    expect(screen.getByText('Stub actions')).toBeInTheDocument()
    // App chrome: an in-story bar draws a chapter strip.
    expect(screen.queryByRole('progressbar')).toBeNull()
    STUB_ENTRIES.forEach((entry, i) => {
      expect(tabs[i]).toHaveTextContent(entry.label())
      expect(within(tabs[i]!).getByText(String(BADGE_COUNTS[entry.id]))).toBeInTheDocument()
    })
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(within(body()).getByText(PICK_A_STORY)).toBeInTheDocument()
    expect(stubBodyOf('probe')).toBeNull()
    // The row comes and goes with the tab, so above the strip it would move the tabs.
    const strip = screen.getByRole('tablist').getBoundingClientRect()
    expect(storyRow()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(strip.bottom)
    expect(branchPicker()).toHaveAttribute('aria-disabled', 'true')
  },
}

/** Desktop: the body is the active tab's panel, controlled by every tab, one per mounted hub. */
export const DesktopBodyIsTheTabPanel: Story = {
  render: (args) => (
    <View className="flex-1">
      <HubView {...args} />
      <HubView {...args} />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop')
    const panels = await screen.findAllByRole('tabpanel')
    expect(panels).toEqual(screen.getAllByTestId('diagnostics-hub-body'))
    const strips = screen.getAllByRole('tablist')
    expect(panels).toHaveLength(2)
    expect(panels[0]!.id).not.toBe(panels[1]!.id)

    const expectNamedBy = (id: HubTabId) => {
      panels.forEach((panel, i) => {
        const tabs = within(strips[i]!).getAllByRole('tab')
        expect(new Set(tabs.map((el) => el.id)).size).toBe(tabs.length)
        for (const el of tabs) expect(el.getAttribute('aria-controls')).toBe(panel.id)
        const active = tabs[STUB_ENTRIES.findIndex((entry) => entry.id === id)]!
        expect(panel.getAttribute('aria-labelledby')).toBe(active.id)
        expect(document.getElementById(active.id)).toBe(active)
        expect(panel).toHaveAccessibleName(`${t(`diagnostics:tabs.${id}`)} ${BADGE_COUNTS[id]}`)
      })
    }
    expectNamedBy('probe')
    diagnosticsHubStore.openTab('logs')
    await waitFor(() => expect(screen.getAllByTestId('stub-body-logs')).toHaveLength(2))
    expectNamedBy('logs')
  },
}

/** Criterion 12: only the active body mounts; Call log shows neither the prompt nor the strip. */
export const OnlyTheActiveBodyMounts: Story = {
  play: async () => {
    diagnosticsHubStore.openTab('calls')
    expect(await screen.findByTestId('stub-body-calls')).toBeInTheDocument()
    for (const id of ['probe', 'turns', 'logs', 'deltas'] as const) {
      expect(stubBodyOf(id)).toBeNull()
    }
    expect(screen.queryByText(PICK_A_STORY)).toBeNull()
    expect(storyRow()).toBeNull()
  },
}

/** An app-global body mounts whatever the selection is, a held read included. */
export const AppGlobalBodyMountsWhileResolving: Story = {
  play: async () => {
    const release = reads.hold()
    const picked = diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    expect(await within(body()).findByText(LOADING)).toBeInTheDocument()
    diagnosticsHubStore.openTab('logs')
    expect(await screen.findByTestId('stub-body-logs')).toBeInTheDocument()
    expect(within(body()).queryByText(LOADING)).toBeNull()
    expect(diagnosticsHubStore.getHub().selection.status).toBe('resolving')
    release()
    await picked
  },
}

/** Criterion 12: `resolving` shows the loading line and no body, with or without a held arrival. */
export const ResolvingShowsTheLoadingLine: Story = {
  play: async () => {
    const release = reads.hold()
    const picked = diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    expect(await within(body()).findByText(LOADING)).toBeInTheDocument()
    expect(stubBodyOf('probe')).toBeNull()

    await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, HUB_STORY_DB)
    await waitFor(() => expect(tab('deltas')).toHaveAttribute('aria-selected', 'true'))
    expect(within(body()).getByText(LOADING)).toBeInTheDocument()
    expect(stubBodyOf('deltas')).toBeNull()

    release()
    await picked
    expect(await screen.findByTestId('stub-body-deltas')).toBeInTheDocument()
    expect(within(body()).queryByText(LOADING)).toBeNull()
  },
}

/** Criterion 12: `none` with an arrival held for the tab mounts its body, with no prompt. */
export const NoneWithAHeldArrivalMountsTheBody: Story = {
  play: async () => {
    await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, HUB_STORY_DB)
    expect(await screen.findByTestId('stub-body-deltas')).toBeInTheDocument()
    expect(diagnosticsHubStore.getHub().selection).toEqual({ status: 'none' })
    expect(within(body()).queryByText(PICK_A_STORY)).toBeNull()
  },
}

// Another screen has the focus: the hub under it reads no held arrival.
const COVERED = { isFocused: () => false, addListener: () => () => {} }

/** A covered hub leaves the held arrival to the focused one, so it still prompts for a pick. */
export const CoveredHubStillPrompts: Story = {
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={COVERED as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  play: async () => {
    await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, HUB_STORY_DB)
    await waitFor(() => expect(tab('deltas')).toHaveAttribute('aria-selected', 'true'))
    expect(diagnosticsHubStore.getHub().arrival).toEqual({ tab: 'deltas', actionId: 'act_1' })
    expect(within(body()).getByText(PICK_A_STORY)).toBeInTheDocument()
    expect(stubBodyOf('deltas')).toBeNull()
  },
}

/** With no story to pick, the picker and the body under it say the same. */
export const NoStoriesToPick: Story = {
  play: async () => {
    expect(storyRow()).toHaveTextContent(PICK_A_STORY)
    expect(within(body()).getByText(PICK_A_STORY)).toBeInTheDocument()

    // A draft with no branch can't be picked, so it is no story here.
    await rehydrateStories(storiesDb([{ id: 'story_draft', title: 'Unfinished', status: 'draft' }]))
    await waitFor(() => expect(storyRow()).toHaveTextContent(NO_STORIES))
    expect(within(body()).getByText(NO_STORIES)).toBeInTheDocument()
    expect(screen.queryByText(PICK_A_STORY)).toBeNull()
  },
}

/** Criterion 12: a `ready` selection mounts the story-anchored body. */
export const ReadyMountsTheBody: Story = {
  play: async () => {
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    expect(await screen.findByTestId('stub-body-probe')).toBeInTheDocument()
    expect(within(body()).queryByText(PICK_A_STORY)).toBeNull()
  },
}

/** Criterion 13: a pushed detail titles the bar and Back steps it back; then Back leaves. */
export const PushedDetailTitleAndBack: Story = {
  play: async ({ args }) => {
    await waitForTier('desktop')
    expect(title()).toHaveTextContent(/^Diagnostics$/)
    pushStubDetail()
    await waitFor(() => expect(title()).toHaveTextContent('Diagnostics · Stub detail'))
    // Desktop keeps both rows with a detail pushed.
    expect(screen.getByRole('tablist')).toBeInTheDocument()
    expect(storyRow()).toBeInTheDocument()

    await userEvent.click(backButton())
    expect(stepBackCalls).toHaveBeenCalledTimes(1)
    expect(args.onLeave).not.toHaveBeenCalled()
    await waitFor(() => expect(title()).toHaveTextContent(/^Diagnostics$/))

    await userEvent.click(backButton())
    expect(args.onLeave).toHaveBeenCalledTimes(1)
    expect(stepBackCalls).toHaveBeenCalledTimes(1)
  },
}

/** Criterion 13, phone: a pushed detail hides the tab Select and the story row; Back shows both. */
export const PhonePushedHidesTheRows: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone')
    expect(tabSelect()).toBeInTheDocument()
    expect(storyRow()).toBeInTheDocument()
    // No tab here to name a panel.
    expect(screen.queryByRole('tabpanel')).toBeNull()

    pushStubDetail()
    await waitFor(() => expect(tabSelect()).toBeNull())
    expect(storyRow()).toBeNull()
    expect(title()).toHaveTextContent('Diagnostics · Stub detail')

    await userEvent.click(backButton())
    await waitFor(() => expect(tabSelect()).toBeInTheDocument())
    expect(storyRow()).toBeInTheDocument()
  },
}

function LongSubtitle() {
  return (
    <Text testID="long-subtitle" numberOfLines={1} className="shrink">
      Chapter close · tr_92mp · failed · chapter 3 · re-run after an edit
    </Text>
  )
}

const LONG_SUBTITLE_ENTRIES: readonly HubTabEntry[] = STUB_ENTRIES.map((entry) =>
  entry.id === 'probe' ? { ...entry, back: { ...STUB_BACK, Subtitle: LongSubtitle } } : entry,
)

/** A one-line subtitle too long for the phone bar truncates before the actions. */
export const PhoneLongSubtitleTruncates: Story = {
  globals: PHONE,
  args: { entries: LONG_SUBTITLE_ENTRIES },
  beforeEach: pushStubDetail,
  play: async () => {
    await waitForTier('phone')
    const subtitle = await screen.findByTestId('long-subtitle')
    const actionsLeft = screen.getByText('Stub actions').getBoundingClientRect().left
    expect(title().getBoundingClientRect().right).toBeLessThanOrEqual(actionsLeft)
    expect(subtitle.getBoundingClientRect().right).toBeLessThanOrEqual(actionsLeft)
    expect(subtitle.clientWidth).toBeGreaterThan(0)
    expect(subtitle.scrollWidth).toBeGreaterThan(subtitle.clientWidth)
    expect(screen.getByText('Diagnostics ·')).toBeVisible()
  },
}

/** Criterion 13, tablet: both rows stay with a detail pushed. */
export const TabletPushedKeepsTheRows: Story = {
  globals: TABLET,
  play: async () => {
    await waitForTier('tablet')
    expect(tabSelect()).toBeInTheDocument()
    expect(screen.queryByRole('tabpanel')).toBeNull()
    pushStubDetail()
    await waitFor(() => expect(title()).toHaveTextContent('Diagnostics · Stub detail'))
    expect(tabSelect()).toBeInTheDocument()
    expect(storyRow()).toBeInTheDocument()
  },
}

/** Criterion 14, phone: the story row shows on story-anchored tabs only, with no branch picker. */
export const PhoneSelectorRowOnAnchoredTabsOnly: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone')
    expect(storyRow()).toHaveTextContent(PICK_A_STORY)
    expect(branchPicker()).toBeNull()

    for (const id of ['calls', 'logs'] as const) {
      diagnosticsHubStore.openTab(id)
      expect(await screen.findByTestId(`stub-body-${id}`)).toBeInTheDocument()
      expect(storyRow()).toBeNull()
    }

    diagnosticsHubStore.openTab('deltas')
    await waitFor(() => expect(storyRow()).toBeInTheDocument())
    expect(branchPicker()).toBeNull()
  },
}

// CI runs plays several times slower than local.
const WAIT = { timeout: 5000 }

/** A body whose one control opens another tab, as the inspector's `↗` does. */
function jumpBody(to: HubTabId): ComponentType {
  return function JumpBody() {
    return (
      <Button onPress={() => diagnosticsHubStore.openTab(to)}>
        <Text>{`to ${to}`}</Text>
      </Button>
    )
  }
}

const JUMPING_ENTRIES: readonly HubTabEntry[] = STUB_ENTRIES.map((entry) => {
  if (entry.id === 'calls') return { ...entry, Body: jumpBody('logs') }
  if (entry.id === 'logs') return { ...entry, Body: jumpBody('calls') }
  return entry
})
const jump = (to: HubTabId) => screen.getByRole('button', { name: `to ${to}` })
const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

/** What was pressed goes with its tab: the body takes the focus, so Tab goes on inside it. */
export const AJumpToAnotherTabLeavesTheFocusInItsBody: Story = {
  args: { entries: JUMPING_ENTRIES },
  beforeEach: () => diagnosticsHubStore.openTab('calls'),
  play: async () => {
    await waitForTier('desktop')
    jump('logs').focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(jump('calls')).toBeVisible(), WAIT)
    await waitFor(() => expect(body()).toHaveFocus(), WAIT)
    // No ring round the whole body.
    await expect(getComputedStyle(body()).outlineColor).toBe('rgba(0, 0, 0, 0)')

    await userEvent.tab()
    await expect(jump('calls')).toHaveFocus()
    // Focusable for the hand-off alone: a click beside the controls must not land on it.
    await expect(body()).not.toHaveAttribute('tabindex')
  },
}

/** A press on the strip keeps the focus there, and a tab opened with none held takes none. */
export const ATabStripPressKeepsItsFocus: Story = {
  args: { entries: JUMPING_ENTRIES },
  beforeEach: () => diagnosticsHubStore.openTab('calls'),
  play: async () => {
    await waitForTier('desktop')
    diagnosticsHubStore.openTab('logs')
    await waitFor(() => expect(jump('calls')).toBeVisible(), WAIT)
    await twoFrames()
    await expect(document.body).toHaveFocus()

    await userEvent.click(tab('calls'))
    await waitFor(() => expect(jump('logs')).toBeVisible(), WAIT)
    await twoFrames()
    await expect(tab('calls')).toHaveFocus()
  },
}

/** The phone's Select takes its focus back as it closes, over the body of the tab picked in it. */
export const PhoneATabPickKeepsTheSelectsFocus: Story = {
  globals: PHONE,
  args: { entries: JUMPING_ENTRIES },
  beforeEach: () => diagnosticsHubStore.openTab('calls'),
  play: async () => {
    await waitForTier('phone')
    await userEvent.click(tabSelect()!)
    await userEvent.click(await screen.findByRole('option', { name: /^Logs/ }, WAIT))
    await waitFor(() => expect(jump('calls')).toBeVisible(), WAIT)
    await waitFor(() => expect(tabSelect()).toHaveFocus(), WAIT)
  },
}
const ARRIVAL_TURN = 'act_fa400001'

function resetCapture(): void {
  clearBuffers()
  __resetDiagnosticsGate()
}

/** An arrival opens the tab, so the body mounts with its focus held: far down, landed on, open. */
export const ArrivalOpensTheCallLogOnItsRow: Story = {
  args: { entries: HUB_TABS },
  beforeEach: () => {
    resetCapture()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    return resetCapture
  },
  play: async () => {
    const ids = Array.from({ length: 60 }, (_, i) =>
      httpCallSink.beginCall({
        method: 'GET',
        url: `https://api.example.com/v1/call-${String(i).padStart(3, '0')}`,
        requestHeaders: {},
        source: 'provider:p1',
        actionId: ARRIVAL_TURN,
      }),
    )
    expect(await within(body()).findByText(PICK_A_STORY, undefined, WAIT)).toBeInTheDocument()
    expect(screen.queryByTestId('diagnostics-call-row')).toBeNull()

    const arrival = { tab: 'calls', actionId: ARRIVAL_TURN, focusEntryId: ids[20] } as const
    await diagnosticsHubStore.arrive(arrival, HUB_STORY_DB)
    await waitFor(() => {
      const row = screen
        .getAllByTestId('diagnostics-call-row')
        .find((el) => el.textContent?.includes('call-020'))
      expect(within(row!).getByText(t('diagnostics:calls.expansion.waiting'))).toBeVisible()
      const scroller = screen.getByRole('list').parentElement!
      expect(scroller.scrollTop).toBeGreaterThan(0)
      const gap = row!.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      expect(Math.abs(gap)).toBeLessThanOrEqual(1)
    }, WAIT)
    expect(screen.getAllByText(t('diagnostics:calls.expansion.waiting'))).toHaveLength(1)
    await waitFor(() => expect(diagnosticsHubStore.getHub().slots.calls.focusId).toBeNull(), WAIT)
  },
}
