import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, screen, waitFor } from 'storybook/test'

import { TierMark } from '@/hooks/tier-probe'
import { configureDiagnosticsGate, turnCaptureSink } from '@/lib/diagnostics'
import { diagnosticsHubStore } from '@/lib/stores'

import { TurnsBadge } from './turns-badge'
import { atTime, T0 } from '../stories/at-time'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { resetHub, WAIT } from '../stories/tab-plays'
import { recordRun, storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

const FORK = 'br_fork'
const OTHER_STORY_BRANCH = 'br_other'

const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: TURN_BRANCH },
    { id: 'story_other', currentBranchId: OTHER_STORY_BRANCH },
  ],
  branches: [
    {
      id: OTHER_STORY_BRANCH,
      storyId: 'story_other',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 3,
    },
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
      forkEntryId: 'entry_46',
      createdAt: 2,
    },
  ],
}

// A fresh port per story, so a hold a failed play left open never reaches the next one.
let reads = createHubStoryReads(FIXTURE)

const openStory = () => diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)

/** A completed reply, on a turn of its own. */
function recordReply(position: number, branchId: string = TURN_BRANCH): void {
  recordRun(
    storyRun({
      actionId: `act_${branchId}_${position}`,
      kind: 'per-turn',
      branchId,
      anchorEntryId: `entry_${position}`,
      targetEntryId: `entry_${position}`,
      startedAt: T0 + position * 1000,
      endedAt: T0 + position * 1000 + 500,
    }),
  )
}

/** A run that ended with no entry: a turn of its own too. */
function recordStray(
  actionId: string,
  outcome: 'aborted' | 'failed',
  branchId: string = TURN_BRANCH,
): void {
  recordRun(
    storyRun({
      actionId,
      kind: 'per-turn',
      branchId,
      anchorEntryId: undefined,
      targetEntryId: undefined,
      startedAt: T0 + 90_000,
      endedAt: T0 + 91_000,
      outcome,
      outcomeReason: 'HTTP 500',
    }),
  )
}

function Harness() {
  return (
    <View>
      <TierMark />
      <TurnsBadge />
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/Inspector/TurnsBadge',
  component: Harness,
  parameters: { layout: 'padded' },
  beforeEach: () => {
    resetHub()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    reads = createHubStoryReads(FIXTURE)
    diagnosticsHubStore.__setReads(reads)
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const badge = (label: string) => screen.findByRole('img', { name: label }, WAIT)
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))

async function expectNoBadge(): Promise<void> {
  await expect(screen.queryByRole('img')).toBeNull()
  await expect(diagnosticsHubStore.getHub().badgeLabels.turns).toBeUndefined()
}

/** Turns, not runs, 0 included; the worst outcome's tone; the outcome chips change neither. */
export const CountsThePickedBranchsTurns: Story = {
  play: async () => {
    await openStory()
    await expect(await badge('0')).toHaveTextContent(/^0$/)

    recordReply(46)
    await expect(await badge('1')).toHaveTextContent(/^1$/)
    recordReply(47)
    await expect(await badge('2')).toBeVisible()
    // A pass still running on a turn already counted: no new turn, and no severity of its own.
    atTime(T0 + 60_000, () =>
      turnCaptureSink.beginTurn({
        actionId: 'act_pass',
        kind: 'periodic-classifier',
        branchId: TURN_BRANCH,
        anchorEntryId: 'entry_47',
      }),
    )
    await frame()
    await expect(await badge('2')).toHaveTextContent(/^2$/)

    recordStray('act_stopped', 'aborted')
    await expect(await badge('3, warnings present')).toHaveTextContent(/^3$/)
    diagnosticsHubStore.setSlot('turns', (slot) => ({ ...slot, outcomes: [] }))
    await frame()
    await expect(await badge('3, warnings present')).toBeVisible()

    recordStray('act_broken', 'failed')
    await expect(await badge('4, errors present')).toBeVisible()
    await waitFor(
      () => expect(diagnosticsHubStore.getHub().badgeLabels.turns).toBe('4, errors present'),
      WAIT,
    )
  },
}

/** Another branch of the story has turns of its own: they count once it's picked. */
export const LeavesOutTheOtherBranches: Story = {
  play: async () => {
    await openStory()
    recordReply(47)
    recordReply(47, FORK)
    recordStray('act_fork_broken', 'failed', FORK)
    await expect(await badge('1')).toHaveTextContent(/^1$/)

    diagnosticsHubStore.pickBranch(FORK)
    await expect(await badge('2, errors present')).toHaveTextContent(/^2$/)
    diagnosticsHubStore.pickBranch(TURN_BRANCH)
    await expect(await badge('1')).toHaveTextContent(/^1$/)
  },
}

/** A failure on any run of any turn sets the badge's tone, wherever it sits among them. */
export const FailureOnAnyRunSetsTheTone: Story = {
  play: async () => {
    await openStory()
    recordReply(46)
    recordRun(
      storyRun({
        actionId: 'act_retry',
        kind: 'per-turn',
        branchId: TURN_BRANCH,
        anchorEntryId: 'entry_46',
        targetEntryId: 'entry_46',
        startedAt: T0 + 46_600,
        endedAt: T0 + 46_700,
        outcome: 'failed',
        outcomeReason: 'HTTP 500',
      }),
    )
    await expect(await badge('1, errors present')).toHaveTextContent(/^1$/)
    recordRun(
      storyRun({
        actionId: 'act_pass',
        kind: 'periodic-classifier',
        anchorEntryId: 'entry_46',
        startedAt: T0 + 46_800,
        endedAt: T0 + 46_900,
      }),
    )
    recordReply(47)
    await expect(await badge('2, errors present')).toHaveTextContent(/^2$/)
  },
}

/** An abort on any run of any turn warns, wherever it sits among them. */
export const AnAbortOnAnyRunSetsTheTone: Story = {
  play: async () => {
    await openStory()
    recordReply(46)
    recordRun(
      storyRun({
        actionId: 'act_close',
        kind: 'chapter-close',
        anchorEntryId: 'entry_46',
        startedAt: T0 + 46_800,
        endedAt: T0 + 46_900,
        outcome: 'aborted',
      }),
    )
    recordReply(47)
    await expect(await badge('2, warnings present')).toHaveTextContent(/^2$/)
  },
}

/** No story picked, or one still being read: no pill, and no spoken text for the Select. */
export const NothingWithoutAReadySelection: Story = {
  play: async () => {
    recordStray('act_broken', 'failed')
    await screen.findByTestId('tier', {}, WAIT)
    await expectNoBadge()

    const release = reads.hold()
    const picked = openStory()
    await waitFor(
      () => expect(diagnosticsHubStore.getHub().selection.status).toBe('resolving'),
      WAIT,
    )
    await frame()
    await expectNoBadge()

    release()
    await picked
    await expect(await badge('1, errors present')).toBeVisible()

    // A branch of another story, named by a link, is still being read until its story resolves.
    const releaseBranch = reads.hold()
    const branchPicked = diagnosticsHubStore.selectFromParam(
      { kind: 'branch', branchId: OTHER_STORY_BRANCH },
      HUB_STORY_DB,
    )
    await waitFor(
      () => expect(diagnosticsHubStore.getHub().selection.status).toBe('resolving'),
      WAIT,
    )
    await frame()
    await expectNoBadge()

    releaseBranch()
    await branchPicked
    await expect(await badge('0')).toHaveTextContent(/^0$/)
    diagnosticsHubStore.reset()
    await waitFor(() => expect(screen.queryByRole('img')).toBeNull(), WAIT)
  },
}
