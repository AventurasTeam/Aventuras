import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { db } from '@/lib/db'
import { diagnosticsHubStore, rehydrateStories, storiesStore } from '@/lib/stores'

import { HubBranchPicker } from './branch-picker'
import { HubSelectorStrip, HubSelectorStripView, type HubStoryOption } from './selector-strip'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from './stories/hub-story-reads'
import { storiesDb } from './stories/stories-db'

const PHONE = { viewport: { value: 'phone390' } }

// The fork is listed first: the port, like the real read, orders by creation.
const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: 'br_tower_main' },
    { id: 'story_harbor', currentBranchId: 'br_harbor_main' },
  ],
  branches: [
    {
      id: 'br_tower_fork',
      storyId: 'story_tower',
      name: 'Kael lives',
      parentBranchId: 'br_tower_main',
      forkEntryId: 'entry_7',
      createdAt: 2,
    },
    {
      id: 'br_tower_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_harbor_main',
      storyId: 'story_harbor',
      name: 'Dockside',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 3,
    },
  ],
}

const STORIES: readonly HubStoryOption[] = [
  { id: 'story_harbor', title: 'Harbor Lights' },
  { id: 'story_tower', title: 'The Tower of Aria' },
]

// A fresh port per story, so a hold a failed play left open never reaches the next one.
let reads = createHubStoryReads(FIXTURE)

function pickThroughTheStore(storyId: string): void {
  void diagnosticsHubStore.pickStory(storyId, HUB_STORY_DB)
}

const meta: Meta<typeof HubSelectorStripView> = {
  title: 'Compounds/Diagnostics/SelectorStrip',
  component: HubSelectorStripView,
  parameters: { layout: 'padded' },
  args: { stories: STORIES, onPickStory: fn(pickThroughTheStore) },
  beforeEach: () => {
    reads = createHubStoryReads(FIXTURE)
    diagnosticsHubStore.reset()
    diagnosticsHubStore.__setReads(reads)
    return () => {
      diagnosticsHubStore.reset()
      diagnosticsHubStore.__setReads()
    }
  },
}

export default meta
type Story = StoryObj<typeof HubSelectorStripView>

const storyTrigger = () => screen.getByRole('button', { name: 'Story' })
const branchTrigger = () => screen.getByRole('button', { name: 'Branch' })
const optionNames = async () =>
  (await screen.findAllByRole('option')).map((option) => option.textContent)
const menuClosed = () => waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument())

const marked: Story['render'] = (args) => (
  <View>
    <TierMark />
    <HubSelectorStripView {...args} />
  </View>
)

/** Criterion 15: a story pick selects its current branch, and the branch Select lists its branches. */
export const PickingAStorySelectsItsCurrentBranch: Story = {
  play: async ({ args }) => {
    const story = storyTrigger()
    expect(story).toHaveTextContent('Pick a story')
    expect(story).toHaveClass('h-control-sm')
    expect(branchTrigger()).toHaveAttribute('aria-disabled', 'true')
    expect(branchTrigger().textContent).toBe('—')
    expect(branchTrigger()).toHaveClass('h-control-sm')
    expect(screen.getByText('Story')).toBeVisible()
    expect(screen.getByText('Branch')).toBeVisible()

    await userEvent.click(story)
    await userEvent.click(await screen.findByRole('option', { name: 'The Tower of Aria' }))
    expect(args.onPickStory).toHaveBeenCalledTimes(1)
    expect(args.onPickStory).toHaveBeenCalledWith('story_tower')
    await waitFor(() =>
      expect(diagnosticsHubStore.getHub().selection).toMatchObject({
        status: 'ready',
        storyId: 'story_tower',
        branchId: 'br_tower_main',
      }),
    )
    await menuClosed()
    expect(story).toHaveTextContent('The Tower of Aria')
    await waitFor(() => expect(branchTrigger()).toHaveTextContent('main'))

    await userEvent.click(branchTrigger())
    expect(await optionNames()).toEqual(['main', 'Kael lives'])
  },
}

/** With no story to pick, the picker says so and doesn't open. */
export const NoStoriesToPick: Story = {
  args: { stories: [] },
  play: async () => {
    expect(storyTrigger()).toHaveTextContent('No stories yet')
    expect(storyTrigger()).toHaveAttribute('aria-disabled', 'true')
  },
}

/** Criterion 15: a branch pick moves the ready selection, with no read. */
export const PickingABranchMovesTheSelection: Story = {
  play: async () => {
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    await waitFor(() => expect(branchTrigger()).toHaveTextContent('main'))
    const read = spyOn(reads, 'readStoryBranches')

    await userEvent.click(branchTrigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Kael lives' }))
    await waitFor(() =>
      expect(diagnosticsHubStore.getHub().selection).toMatchObject({
        status: 'ready',
        storyId: 'story_tower',
        branchId: 'br_tower_fork',
      }),
    )
    await menuClosed()
    expect(branchTrigger()).toHaveTextContent('Kael lives')
    expect(read).not.toHaveBeenCalled()
  },
}

/** Criterion 15: the exported picker at a Toolbar's `xs` moves the same selection. */
export const BranchPickerAtXs: Story = {
  render: () => (
    <View className="w-48">
      <HubBranchPicker size="xs" />
    </View>
  ),
  play: async () => {
    const trigger = branchTrigger()
    expect(trigger).toHaveClass('h-control-xs')
    expect(trigger).toHaveAttribute('aria-disabled', 'true')

    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-disabled', 'true'))
    expect(trigger).toHaveTextContent('main')

    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Kael lives' }))
    await waitFor(() =>
      expect(diagnosticsHubStore.getHub().selection).toMatchObject({ branchId: 'br_tower_fork' }),
    )
  },
}

/** `hold()` keeps a pick `resolving` until released. */
export const HeldReadKeepsTheSelectionResolving: Story = {
  play: async () => {
    const release = reads.hold()
    const picked = diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    // An unheld port answers in microtasks, all drained by the next timer.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(diagnosticsHubStore.getHub().selection).toMatchObject({
      status: 'resolving',
      storyId: 'story_tower',
    })
    await waitFor(() => expect(storyTrigger()).toHaveTextContent('The Tower of Aria'))
    expect(branchTrigger()).toHaveAttribute('aria-disabled', 'true')
    expect(branchTrigger().textContent).toBe('—')

    release()
    await picked
    expect(diagnosticsHubStore.getHub().selection).toMatchObject({
      status: 'ready',
      branchId: 'br_tower_main',
    })
    await waitFor(() => expect(branchTrigger()).toHaveTextContent('main'))
  },
}

/** Two holds at once: a read waits for both releases, in either order; the next one isn't held. */
export const TwoHoldsBothHoldARead: Story = {
  render: () => <View />,
  play: async () => {
    const answered = fn()
    for (const last of [0, 1]) {
      const port = createHubStoryReads(FIXTURE)
      const releases = [port.hold(), port.hold()]
      answered.mockClear()
      const read = port.readBranchStoryId(HUB_STORY_DB, 'br_tower_fork').then(answered)

      releases[1 - last]!()
      // As above: a read let go early would have answered by the next timer.
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(answered).not.toHaveBeenCalled()

      releases[last]!()
      await read
      expect(answered).toHaveBeenCalledWith('story_tower')
      expect(await port.readBranchStoryId(HUB_STORY_DB, 'br_harbor_main')).toBe('story_harbor')
    }
  },
}

/** Tablet keeps both labelled pickers. */
export const TabletRowHasBothPickers: Story = {
  globals: { viewport: { value: 'tablet' } },
  render: marked,
  play: async () => {
    await waitForTier('tablet')
    expect(storyTrigger()).toBeVisible()
    expect(branchTrigger()).toBeVisible()
    expect(screen.getByText('Story')).toBeVisible()
    expect(screen.getByText('Branch')).toBeVisible()
  },
}

/** Criterion 15, phone: the story row alone, reading "Pick a story" until a pick. */
export const PhoneRowHasNoBranchPicker: Story = {
  globals: PHONE,
  render: marked,
  play: async () => {
    await waitForTier('phone')
    const story = storyTrigger()
    expect(story).toHaveTextContent('Pick a story')
    // touch.md → Touch-target floor.
    expect(story.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    expect(screen.queryByRole('button', { name: 'Branch' })).not.toBeInTheDocument()
    expect(screen.queryByText('Story')).not.toBeInTheDocument()

    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    await waitFor(() => expect(story).toHaveTextContent('The Tower of Aria'))
    expect(screen.queryByRole('button', { name: 'Branch' })).not.toBeInTheDocument()
  },
}

/** The connected strip lists the stories with a current branch, by title, and picks through `db`. */
export const ConnectedListsStoriesWithACurrentBranch: Story = {
  render: () => <HubSelectorStrip />,
  beforeEach: () => () => {
    storiesStore.__reset()
  },
  play: async () => {
    const read = spyOn(reads, 'readStoryBranches')
    // Hydrated after the mount, as on a deep link; id order differs from title order, and decides
    // between two stories of one title.
    await rehydrateStories(
      storiesDb([
        { id: 'story_tower', title: 'The Tower of Aria', currentBranchId: 'br_tower_main' },
        { id: 'story_draft', title: 'An Unfinished Draft', currentBranchId: null },
        { id: 'story_harbor_2', title: 'Harbor Lights', currentBranchId: 'br_harbor_2' },
        { id: 'story_harbor', title: 'Harbor Lights', currentBranchId: 'br_harbor_main' },
        { id: 'story_zephyr', title: 'Amber Coast', currentBranchId: 'br_zephyr_main' },
      ]),
    )

    await userEvent.click(storyTrigger())
    const titles = ['Amber Coast', 'Harbor Lights', 'Harbor Lights', 'The Tower of Aria']
    expect(await optionNames()).toEqual(titles)

    await userEvent.click(screen.getAllByRole('option', { name: 'Harbor Lights' })[0]!)
    await waitFor(() =>
      expect(diagnosticsHubStore.getHub().selection).toMatchObject({
        status: 'ready',
        storyId: 'story_harbor',
        branchId: 'br_harbor_main',
      }),
    )
    expect(read.mock.calls[0]?.[0]).toBe(db)
  },
}

/** Each read answered from the fixture; branches made at once are ordered by id. */
export const PortAnswersTheThreeReads: Story = {
  render: () => <View />,
  play: async () => {
    const tied = { storyId: 'story_tie', parentBranchId: null, forkEntryId: null, createdAt: 5 }
    const port = createHubStoryReads({
      stories: [{ id: 'story_tie', currentBranchId: 'br_b' }],
      branches: [
        { ...tied, id: 'br_b', name: 'second' },
        { ...tied, id: 'br_a', name: 'first' },
        { ...tied, id: 'br_other', name: 'elsewhere', storyId: 'story_other' },
      ],
    })

    expect(await port.readStoryBranches(HUB_STORY_DB, 'story_tie')).toStrictEqual([
      { id: 'br_a', name: 'first', parentBranchId: null, forkEntryId: null, createdAt: 5 },
      { id: 'br_b', name: 'second', parentBranchId: null, forkEntryId: null, createdAt: 5 },
    ])
    expect(await port.readStoryCurrentBranchId(HUB_STORY_DB, 'story_tie')).toBe('br_b')
    expect(await port.readStoryCurrentBranchId(HUB_STORY_DB, 'story_gone')).toBeNull()
    expect(await port.readBranchStoryId(HUB_STORY_DB, 'br_other')).toBe('story_other')
    expect(await port.readBranchStoryId(HUB_STORY_DB, 'br_gone')).toBeNull()
  },
}

/** The stub's rows land in the stories store whole, null standing for what a row leaves out. */
export const StoriesStubFillsWhatARowLeavesOut: Story = {
  render: () => <View />,
  beforeEach: () => () => {
    storiesStore.__reset()
  },
  play: async () => {
    const settings = { probe_mode_active: true }
    await rehydrateStories(
      storiesDb([
        { id: 'story_tower', title: 'The Tower of Aria' },
        {
          id: 'story_harbor',
          title: 'Harbor Lights',
          currentBranchId: 'br_harbor_main',
          settings,
        },
      ]),
    )

    expect(storiesStore.getStories().rows).toMatchObject([
      { id: 'story_tower', currentBranchId: null, settings: null, tags: [] },
      { id: 'story_harbor', currentBranchId: 'br_harbor_main', settings, tags: [] },
    ])
  },
}
