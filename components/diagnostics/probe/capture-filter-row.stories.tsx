import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { viewportSettled, waitForTier } from '@/hooks/tier-probe'
import { diagnosticsHubStore, type ProbeFilter, type ProbeSort } from '@/lib/stores'

import { CaptureFilterRow } from './capture-filter-row'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { box, isBefore, spread } from '../stories/row-frame'
import { button, expectPressed, findButton, resetHub, TabFrame, WAIT } from '../stories/tab-plays'

const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }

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
  ],
}

const onFilter = fn<(filter: ProbeFilter) => void>()
const onSort = fn<(sort: ProbeSort) => void>()
const onClear = fn<() => void>()

function RowHarness({ clearDisabled = false }: { clearDisabled?: boolean }) {
  const [filter, setFilter] = useState<ProbeFilter>('all')
  const [sort, setSort] = useState<ProbeSort>('newest')
  return (
    <TabFrame>
      <CaptureFilterRow
        filter={filter}
        sort={sort}
        onFilter={(next) => {
          onFilter(next)
          setFilter(next)
        }}
        onSort={(next) => {
          onSort(next)
          setSort(next)
        }}
        onClear={onClear}
        clearDisabled={clearDisabled}
      />
    </TabFrame>
  )
}

const meta: Meta<typeof RowHarness> = {
  title: 'Compounds/Diagnostics/CaptureFilterRow',
  component: RowHarness,
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    resetHub()
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    onFilter.mockClear()
    onSort.mockClear()
    onClear.mockClear()
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof RowHarness>

const CLEAR = 'Clear all captures'

const chips = () => ['All', 'Failed', 'Deep'].map(button)
const sortTrigger = () => screen.getByRole('button', { name: /^Sort: / })
const middleOf = (element: Element) => box(element).top + box(element).height / 2

async function expectInOrder(controls: readonly HTMLElement[]): Promise<void> {
  for (const [index, control] of controls.slice(1).entries()) {
    await expect(isBefore(controls[index]!, control)).toBe(true)
  }
}

/** One line: the chips and the sort together at the left edge, the clear button at the right one. */
async function expectOneLineFromTheLeft(): Promise<void> {
  const [all, failed, deep] = chips() as [HTMLElement, HTMLElement, HTMLElement]
  const controls = [all, failed, deep, sortTrigger(), button(CLEAR)]
  await expectInOrder(controls)
  await expect(spread(controls.map(middleOf))).toBeLessThan(1)

  await expect(box(all).left).toBeCloseTo(12, 0)
  for (const [index, control] of [failed, deep, sortTrigger()].entries()) {
    await expect(box(control).left - box(controls[index]!).right).toBeLessThanOrEqual(12)
  }
  await expect(box(button(CLEAR)).right).toBeCloseTo(window.innerWidth - 12, 0)
  // The hub's story row holds the picker off the phone tier.
  await expect(screen.queryByRole('button', { name: 'Branch' })).toBeNull()
}

export const DesktopLeadsFromTheLeft: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOneLineFromTheLeft()
  },
}

export const TabletLeadsFromTheLeft: Story = {
  globals: TABLET,
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectOneLineFromTheLeft()
  },
}

/** The branch picker and the sort first, the filters and the clear button under them. */
export const PhoneStacks: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const first = [await findButton('Branch'), sortTrigger()]
    const second = [...chips(), button(CLEAR)]
    await expectInOrder([...first, ...second])

    const firstEnds = Math.max(...first.map((control) => box(control).bottom))
    for (const control of second) {
      await expect(box(control).top).toBeGreaterThanOrEqual(firstEnds)
    }
    await expect(spread(first.map(middleOf))).toBeLessThan(1)
    await expect(spread(second.map(middleOf))).toBeLessThan(1)
    for (const control of [...first, ...second]) {
      await expect(box(control).left).toBeGreaterThanOrEqual(11.5)
      await expect(box(control).right).toBeLessThanOrEqual(window.innerWidth - 11.5)
    }

    await expect(box(first[0]!).width).toBe(144)
    await expect(first[0]!).toHaveTextContent('main')
    await expect(box(button(CLEAR)).height).toBeGreaterThanOrEqual(44)
  },
}

/** The three filters are one named group, as the other tabs' are, with no words drawn for it. */
export const TheFiltersStandInANamedGroup: Story = {
  play: async () => {
    const group = screen.getByRole('group', { name: 'Show' })
    await expect(within(group).getAllByRole('button')).toEqual(chips())
    await expect(group).toHaveTextContent(/^All\W*Failed\W*Deep\W*$/)
  },
}

/** At the narrowest phone the picker and the sort still share a line: the sort's value is cut. */
export const PhoneSharesItsFirstLine: Story = {
  globals: { viewport: { value: 'mobile1' } },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(window.innerWidth).toBe(320)
    const first = [await findButton('Branch'), sortTrigger()]
    await expect(spread(first.map(middleOf))).toBeLessThan(1)
    await expect(box(first[0]!).width).toBe(144)
    await expect(box(first[1]!).right).toBeLessThanOrEqual(window.innerWidth - 11.5)
    // The value gives way inside the trigger, not the caret.
    const caret = first[1]!.querySelector('svg')!
    await expect(box(caret).right).toBeLessThan(box(first[1]!).right)
    await expect(first[1]!).toHaveAccessibleName('Sort: Newest')

    // Its list isn't held to that width: each order stays on one line, in the window.
    await viewportSettled()
    await userEvent.click(first[1]!)
    const list = await screen.findByRole('listbox', {}, WAIT)
    const lineOf = (order: string) => box(within(list).getByText(order)).height
    await expect(lineOf('Skipped for budget')).toBe(lineOf('Size'))
    await expect(box(list).right).toBeLessThanOrEqual(window.innerWidth)
  },
}

/** One filter at a time, each press naming its own. */
export const ChipsReportTheirFilter: Story = {
  play: async () => {
    await expectPressed('All', true)

    await userEvent.click(button('Failed'))
    await expectPressed('Failed', true)
    await expectPressed('All', false)
    await userEvent.click(button('Deep'))
    await expectPressed('Deep', true)
    await expectPressed('Failed', false)
    await userEvent.click(button('All'))

    await expect(onFilter.mock.calls).toEqual([['failed'], ['deep'], ['all']])
    await expect(onSort).not.toHaveBeenCalled()
  },
}

/** Canon's four orders, newest first, by the value the slot stores. */
export const SortReportsItsValue: Story = {
  play: async () => {
    await expect(sortTrigger()).toHaveAccessibleName('Sort: Newest')
    await userEvent.click(sortTrigger())
    const target = await screen.findByRole('option', { name: 'Skipped for budget' }, WAIT)
    await expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Newest',
      'Tokens used',
      'Skipped for budget',
      'Size',
    ])

    await userEvent.click(target)
    await waitFor(() => expect(onSort.mock.calls).toEqual([['skipped']]), WAIT)
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull(), WAIT)
    await expect(sortTrigger()).toHaveAccessibleName('Sort: Skipped for budget')
    await expect(onFilter).not.toHaveBeenCalled()
  },
}

export const ClearReportsItsPress: Story = {
  play: async () => {
    await userEvent.click(button(CLEAR))
    await expect(onClear).toHaveBeenCalledTimes(1)
  },
}

/** While there is nothing to clear, or no count to confirm with. */
export const ClearIsDisabledWhenTold: Story = {
  args: { clearDisabled: true },
  play: async () => {
    await expect(button(CLEAR)).toBeDisabled()
    // Not userEvent, which refuses a target the pointer can't reach.
    await fireEvent.click(button(CLEAR))
    await expect(onClear).not.toHaveBeenCalled()
    await expect(button('Failed')).toBeEnabled()
  },
}
