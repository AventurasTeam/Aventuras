import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { StoryDefinition, StorySettings } from '@/lib/db'

import { AdvancedPanel, type AdvancedPanelProps } from './advanced-panel'
import { externalCell } from './external-cell'
import type { BranchLine } from './use-branch-line'

// CI runs plays several times slower than local.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone360' } }
const TOUCH_FLOOR_PX = 44
// Long enough for a viewer that came back by itself to have mounted.
const REOPEN_MS = 300

const STORY_ID = 'story_0197f3a2-5c1e-7b40-9d3f-2a6e8c41b7d5'
const VIEW_RAW = 'View raw settings JSON'
const VIEW_RAW_HINT =
  'Shows custom JSON and model names as stored. Check them before you share a copy.'

const DEFINITION: StoryDefinition = {
  mode: 'adventure',
  narration: 'third',
  genre: { label: 'Noir', promptBody: '' },
  tone: { label: 'Bleak', promptBody: '' },
  setting: 'A harbour city.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 1948 },
}

const STORY: AdvancedPanelProps['story'] = {
  id: STORY_ID,
  title: 'The Long Night',
  createdAt: new Date(2026, 1, 14, 19, 4).getTime(),
  updatedAt: new Date(2026, 2, 2, 21, 40).getTime(),
  // As an old row can be: the panels' parse would fill the rest in, and the viewer must not.
  settings: { chapterTokenThreshold: 24_000 } as StorySettings,
  definition: DEFINITION,
}

const READY: BranchLine = {
  status: 'ready',
  branches: 3,
  current: { name: 'main', entries: 26, chapters: 2 },
}

const meta: Meta<typeof AdvancedPanel> = {
  title: 'Compounds/StorySettings/AdvancedPanel',
  component: AdvancedPanel,
  parameters: { layout: 'padded' },
  args: { story: STORY, branchLine: READY, active: true },
  decorators: [
    (Inner) => (
      <View className="rounded-md bg-bg-base p-4" style={{ maxWidth: 720, width: '100%' }}>
        <Inner />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof AdvancedPanel>

const panel = () => screen.getByTestId('advanced-panel')
const expectRow = (label: string, value: string) =>
  waitFor(() => expect(panel()).toHaveTextContent(`${label}${value}`), WAIT)

async function expectRowsBesideTheBranch() {
  await expectRow('Story ID', STORY_ID)
  await expectRow('Created', '14 Feb 2026, 19:04')
  await expectRow('Updated', '2 Mar 2026, 21:40')
  await expect(screen.getByRole('button', { name: VIEW_RAW })).toBeVisible()
}

async function openViewer(): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole('button', { name: VIEW_RAW }))
  return screen.findByRole('dialog', {}, WAIT)
}
const expectNoViewer = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)

/** Every row, each value selectable, and one control: nothing here exports or edits. */
export const Ready: Story = {
  play: async () => {
    await expect(await screen.findByRole('heading', { name: 'Advanced' }, WAIT)).toBeVisible()
    await expect(screen.getByText('Identifiers and the raw settings view.')).toBeVisible()
    await expectRowsBesideTheBranch()
    await expectRow('Current branch', 'main · 26 entries · 2 chapters')
    await expectRow('Branches', '3')
    await expect(panel()).toHaveTextContent(`Diagnostics${VIEW_RAW}`)
    await expect(screen.getByText(VIEW_RAW_HINT)).toBeVisible()
    for (const value of [
      STORY_ID,
      '14 Feb 2026, 19:04',
      '2 Mar 2026, 21:40',
      'main · 26 entries · 2 chapters',
      '3',
    ]) {
      await expect(getComputedStyle(screen.getByText(value)).userSelect).toBe('text')
    }
    await expect(within(panel()).getAllByRole('button')).toHaveLength(1)
    await expect(screen.queryByText(/export/i)).toBeNull()
  },
}

export const OneOfEach: Story = {
  args: {
    branchLine: {
      status: 'ready',
      branches: 1,
      current: { name: 'main', entries: 1, chapters: 1 },
    },
  },
  play: async () => {
    await expectRow('Current branch', 'main · 1 entry · 1 chapter')
    // The row match is a substring one, which "1 chapters" passes.
    await expect(screen.getByText('main · 1 entry · 1 chapter')).toBeVisible()
    await expectRow('Branches', '1')
  },
}

/** A story still in its first chapter: an open chapter has no row to count. */
export const NoClosedChapter: Story = {
  args: {
    branchLine: {
      status: 'ready',
      branches: 1,
      current: { name: 'main', entries: 5, chapters: 0 },
    },
  },
  play: async () => {
    await expectRow('Current branch', 'main · 5 entries · 0 chapters')
  },
}

export const Loading: Story = {
  args: { branchLine: { status: 'loading' } },
  play: async () => {
    await expectRow('Current branch', 'Reading…')
    await expectRow('Branches', 'Reading…')
    await expectRowsBesideTheBranch()
  },
}

export const Failed: Story = {
  args: { branchLine: { status: 'failed' } },
  play: async () => {
    await expectRow('Current branch', "Couldn't read this story's branches")
    await expectRow('Branches', "Couldn't read this story's branches")
    await expectRowsBesideTheBranch()
  },
}

export const NoCurrentBranch: Story = {
  args: { branchLine: { status: 'ready', branches: 3, current: null } },
  play: async () => {
    await expectRow('Current branch', 'No current branch')
    await expectRow('Branches', '3')
  },
}

/** What the row stores, defaults not filled in, under the story's title with a Copy. */
export const ViewerShowsTheStoredRow: Story = {
  play: async () => {
    await expect(screen.queryByRole('dialog')).toBeNull()
    await openViewer()
    const dialog = screen.getByRole('dialog', { name: 'Raw JSON · The Long Night' })
    await expect(dialog).toHaveTextContent('"settings": { "chapterTokenThreshold": 24000 }')
    await expect(dialog).toHaveTextContent('"definition": { "mode": "adventure"')
    await expect(dialog).not.toHaveTextContent(STORY_ID)
    await expect(within(dialog).getByRole('button', { name: 'Copy' })).toBeVisible()
    await expect(dialog).toHaveTextContent('Edit raw — coming later')
    await expect(within(dialog).queryByRole('button', { name: /export/i })).toBeNull()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close raw JSON viewer' }))
    await expectNoViewer()
  },
}

export const ViewerNamesAnUntitledStory: Story = {
  args: { story: { ...STORY, title: '' } },
  play: async () => {
    await openViewer()
    await expect(screen.getByRole('dialog', { name: 'Raw JSON · Untitled story' })).toBeVisible()
  },
}

const tabShown = externalCell(true)

/** The tab goes, by a root prompt's link or a covered screen: its viewer goes too, for good. */
export const ViewerClosesWithItsTab: Story = {
  beforeEach: () => {
    tabShown.set(true)
  },
  render: function Render(args) {
    const active = useSyncExternalStore(tabShown.subscribe, tabShown.get)
    return <AdvancedPanel {...args} active={active} />
  },
  play: async () => {
    await openViewer()
    tabShown.set(false)
    await expectNoViewer()

    tabShown.set(true)
    await new Promise((resolve) => setTimeout(resolve, REOPEN_MS))
    await expect(screen.queryByRole('dialog')).toBeNull()

    // Closed, not stuck: the next press opens it again.
    await openViewer()
  },
}

const LONG_TITLE =
  'The Extraordinarily Long and Winding Account of the Lighthouse Keeper Who Refused to Sleep'
// Its first word is wider than the pane by itself.
const LONG_BRANCH =
  'WhereMiraNeverLeavesTheHarborAndTheTowerBurnsAnywayWithNobodyLeft, a second try after the storm'

const height = (element: HTMLElement) => element.getBoundingClientRect().height

// Padding left out: in both heights, it hides much of what a second line adds.
function textHeight(element: HTMLElement) {
  const { paddingTop, paddingBottom } = getComputedStyle(element)
  return height(element) - parseFloat(paddingTop) - parseFloat(paddingBottom)
}

function expectWholeInsideThePane(value: HTMLElement) {
  expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(
    panel().getBoundingClientRect().right + 0.5,
  )
  expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth)
  expect(getComputedStyle(value).textOverflow).not.toBe('ellipsis')
}

/** The line and the id wrap whole on a phone, no value passes the pane, and the viewer fits. */
export const LongNamesOnPhone: Story = {
  globals: PHONE,
  args: {
    story: { ...STORY, title: LONG_TITLE },
    branchLine: {
      status: 'ready',
      branches: 12,
      current: { name: LONG_BRANCH, entries: 1204, chapters: 12 },
    },
  },
  render: (args) => (
    <View>
      <TierMark />
      <AdvancedPanel {...args} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const line = await screen.findByText(`${LONG_BRANCH} · 1,204 entries · 12 chapters`, {}, WAIT)
    const created = screen.getByText('14 Feb 2026, 19:04')
    const id = screen.getByText(STORY_ID)
    for (const wrapped of [line, id]) {
      expect(textHeight(wrapped)).toBeGreaterThan(textHeight(created) * 1.5)
    }
    for (const value of [line, created, id, screen.getByText('12')]) {
      expectWholeInsideThePane(value)
    }
    const button = screen.getByRole('button', { name: VIEW_RAW })
    expect(height(button)).toBeGreaterThanOrEqual(TOUCH_FLOOR_PX)
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
      panel().getBoundingClientRect().right,
    )

    const dialog = await openViewer()
    await expect(dialog).toHaveTextContent(LONG_TITLE)
    await waitFor(() => {
      const { left, right } = dialog.getBoundingClientRect()
      expect(left).toBeGreaterThanOrEqual(0)
      expect(right).toBeLessThanOrEqual(window.innerWidth)
      expect(
        within(dialog).getByText(LONG_TITLE).getBoundingClientRect().right,
      ).toBeLessThanOrEqual(right)
    }, WAIT)
  },
}
