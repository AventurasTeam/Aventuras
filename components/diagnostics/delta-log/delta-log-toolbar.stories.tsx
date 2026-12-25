import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Delta } from '@/lib/db'
import { DIFF_TABLES } from '@/lib/history'
import {
  DELTA_LOG_SLOT_DEFAULTS,
  diagnosticsHubStore,
  type DeltaLogFocus,
  type DeltaLogSlot,
} from '@/lib/stores'

import { DeltaLogEmpty } from './delta-log-empty'
import { DELTA_SOURCES, deltaLogEmptyState } from './delta-log-model'
import { DeltaLogToolbar } from './delta-log-toolbar'
import { atTime, T0 } from '../stories/at-time'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { box, isBefore, spread } from '../stories/row-frame'
import {
  button,
  closeMenu,
  expectShown,
  expectText,
  findButton,
  openMenu,
  option,
  PHONE,
  queryButton,
  resetHub,
  TabFrame,
  WAIT,
} from '../stories/tab-plays'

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

const KAEL: Delta = {
  id: 'd_kael',
  branchId: 'br_tower_main',
  entryId: null,
  actionId: 'act_a1b2c3d4',
  logPosition: 40,
  source: 'lore_agent',
  targetTable: 'entities',
  targetId: 'char_kael',
  op: 'create',
  undoPayload: null,
  encodingVersion: 1,
  createdAt: Date.now(),
}
const PENDING_FOCUS: DeltaLogFocus = { row: KAEL, hiddenBy: null }

const SCOPE_EMPTY = 'No deltas in this scope yet — turns produce deltas after the classifier runs.'
const NO_MATCH = 'No deltas match your filters'
const NO_MATCH_FOR_TURN = 'No deltas match your filters for Turn a1b2c3'
const FOCUS_HIDDEN = 'The filter “Aria” hides the delta you came to see.'

function ToolbarHarness() {
  return (
    <TabFrame>
      <DeltaLogToolbar />
    </TabFrame>
  )
}

/** The toolbar over what the tab shows for a scope of three deltas with none in the read. */
function EmptyHarness() {
  const slot = diagnosticsHubStore.useHub((state) => state.slots.deltas)
  const state = deltaLogEmptyState({ slot, focus: slot.focus, rows: 0, count: 3 })
  return (
    <TabFrame>
      <DeltaLogToolbar />
      {state !== null ? <DeltaLogEmpty state={state} /> : null}
    </TabFrame>
  )
}

async function openStory(fixture: HubStoryFixture): Promise<void> {
  resetHub()
  diagnosticsHubStore.__setReads(createHubStoryReads(fixture))
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
}

const meta: Meta<typeof ToolbarHarness> = {
  title: 'Compounds/Diagnostics/DeltaLogToolbar',
  component: ToolbarHarness,
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    await openStory(FIXTURE)
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof ToolbarHarness>

const slotNow = () => diagnosticsHubStore.getHub().slots.deltas
const writeSlot = (over: Partial<DeltaLogSlot>) =>
  diagnosticsHubStore.setSlot('deltas', (slot) => ({ ...slot, ...over }))

const searchField = () => screen.getByPlaceholderText('Filter by name or field path…')
const segment = () => screen.getByRole('radiogroup', { name: 'Branches' })
const scopeCell = (name: string) => screen.getByRole('radio', { name })
const timeTrigger = () => screen.getByRole('button', { name: /^Time: / })
const turnTag = () => screen.getByText('Turn: a1b2c3').parentElement!

function searchBox(): DOMRect {
  for (let node = searchField().parentElement; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).borderTopWidth !== '0px') return box(node)
  }
  throw new Error('the search field has no bordered box')
}

/** The text input and then the info button, both within the field's border, the button pressable. */
async function expectSearchHoldsItsContents(): Promise<void> {
  const field = searchBox()
  const info = button('Search scope')
  const { left, right, top, bottom, width, height } = box(info)
  await expect(box(searchField()).right).toBeLessThanOrEqual(left)
  await expect(left).toBeGreaterThanOrEqual(field.left)
  await expect(right).toBeLessThanOrEqual(field.right)
  await expect(top).toBeGreaterThanOrEqual(field.top)
  await expect(bottom).toBeLessThanOrEqual(field.bottom)
  await expect(info.contains(document.elementFromPoint(left + width / 2, top + height / 2))).toBe(
    true,
  )
}

/** The nearest element around every one of `controls`. */
function clusterOf(controls: readonly HTMLElement[]): HTMLElement {
  const holdsAll = (node: HTMLElement) => controls.every((control) => node.contains(control))
  for (let node = controls[0]!.parentElement; node !== null; node = node.parentElement) {
    if (holdsAll(node)) return node
  }
  throw new Error('the controls share no ancestor')
}

async function expectInOrder(controls: readonly HTMLElement[]): Promise<void> {
  for (const [index, control] of controls.slice(1).entries()) {
    await expect(isBefore(controls[index]!, control)).toBe(true)
  }
}

/** Every control but the search wraps as one cluster, level at `xs`, nothing cut off. */
async function expectPhoneCluster(branchName: string): Promise<void> {
  await waitForTier('phone', WAIT)
  await expectShown(turnTag)
  const chrome = [
    button('Source: all'),
    button('Target: all'),
    segment(),
    button('Branch'),
    timeTrigger(),
  ]
  const all = [...chrome.slice(0, 3), turnTag(), ...chrome.slice(3)]
  await expectInOrder(all)

  const cluster = clusterOf(all)
  await expect(cluster.contains(searchField())).toBe(false)
  await expect(getComputedStyle(cluster).flexWrap).toBe('wrap')
  await expect(new Set(chrome.map((control) => box(control).top)).size).toBeGreaterThan(1)

  await expect(button('Source: all')).toHaveClass('h-control-xs')
  await expect(spread(chrome.map((control) => box(control).height))).toBeLessThan(0.5)
  for (const control of all) {
    await expect(box(control).left).toBeGreaterThanOrEqual(12)
    await expect(box(control).right).toBeLessThanOrEqual(window.innerWidth - 12)
  }
  const picker = button('Branch')
  await expect(box(picker).width).toBe(144)
  const name = within(picker).getByText(branchName)
  await expect(box(name).width).toBeGreaterThan(0)
  await expect(box(name).right).toBeLessThanOrEqual(box(picker.querySelector('svg')!).left)
  await expect(box(picker.querySelector('svg')!).right).toBeLessThanOrEqual(box(picker).right)
}

/** Phone: the chips, the picker and the time presets under the search. */
export const PhoneWrapsOneClusterAtXs: Story = {
  globals: PHONE,
  beforeEach: () => writeSlot({ actionId: 'act_a1b2c3d4' }),
  play: () => expectPhoneCluster('main'),
}

const LONG_BRANCH_NAME = 'What if Kael had never opened the gate under the drowned lantern'

/** A branch name has no length cap: the picker cuts it, and stays inside the screen. */
export const PhoneKeepsALongBranchNameInside: Story = {
  globals: PHONE,
  beforeEach: async () => {
    await openStory({
      ...FIXTURE,
      branches: FIXTURE.branches.map((branch) => ({ ...branch, name: LONG_BRANCH_NAME })),
    })
    writeSlot({ actionId: 'act_a1b2c3d4' })
  },
  play: () => expectPhoneCluster(LONG_BRANCH_NAME),
}

const DESKTOP_1024 = { width: 1024 } as const

async function expectOneLineWithRoomToType(controls: readonly HTMLElement[]): Promise<void> {
  await expectInOrder([searchField(), ...controls])
  const boxes = [searchBox(), ...controls.map(box)]
  const middles = boxes.map(({ top, height }) => top + height / 2)
  await expect(spread(middles)).toBeLessThan(1)
  await expect(searchBox().width).toBeGreaterThanOrEqual(160)
  await expectSearchHoldsItsContents()
}

/** Desktop at 1024 px with a tag set: one line, and still room to type. */
export const DesktopHoldsOneLineAt1024: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_a1b2c3d4' }),
  render: () => (
    <View style={DESKTOP_1024}>
      <ToolbarHarness />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOneLineWithRoomToType([
      button('Source: all'),
      button('Target: all'),
      segment(),
      turnTag(),
      timeTrigger(),
    ])
    // The story row above the body holds the picker off the phone tier.
    await expect(queryButton('Branch')).toBeNull()

    // The longest each chip can read.
    writeSlot({
      sources: DELTA_SOURCES.slice(1),
      tables: DIFF_TABLES.slice(1),
      timeRange: '24h',
    })
    await waitFor(() => expect(queryButton('Target: 11 of 12')).not.toBeNull(), WAIT)
    await expectOneLineWithRoomToType([
      button('Source: 6 of 7'),
      button('Target: 11 of 12'),
      segment(),
      turnTag(),
      timeTrigger(),
    ])
  },
}

/** The search names its two fields, and writes the text as typed. */
export const SearchWritesTheText: Story = {
  play: async () => {
    await userEvent.type(searchField(), 'Kael ')
    await expect(slotNow().search).toBe('Kael ')
    await userEvent.click(button('Search scope'))
    await expectText('Searches: names · field paths')
  },
}

/** Source and Target store every value as null, and none as an empty selection. */
export const MultiSelectsWriteTheirSelections: Story = {
  play: async () => {
    await openMenu('Source: all', 'classifier')
    await expect(screen.getAllByRole('checkbox').map((row) => row.textContent)).toEqual([
      'classifier',
      'piggyback',
      'per-turn classifier',
      'periodic classifier',
      'user',
      'lore agent',
      'chapter close',
    ])
    await userEvent.click(option('user'))
    await expect(slotNow().sources).toEqual([
      'ai_classifier',
      'piggyback_tagged_block',
      'per_turn_classifier',
      'periodic_classifier',
      'lore_agent',
      'chapter_close',
    ])
    await waitFor(() => expect(option('user')).toHaveAttribute('aria-checked', 'false'), WAIT)
    await userEvent.click(option('user'))
    await expect(slotNow().sources).toBeNull()
    await closeMenu()

    await openMenu('Target: all', 'Entity')
    await expect(screen.getAllByRole('checkbox')).toHaveLength(12)
    await userEvent.click(button('Clear all'))
    await expect(slotNow().tables).toEqual([])
    await waitFor(() => expect(option('Lore')).toHaveAttribute('aria-checked', 'false'), WAIT)
    await userEvent.click(option('Lore'))
    await expect(slotNow().tables).toEqual(['lore'])
    await closeMenu()
    await expect(button('Target: 1 of 12')).toBeVisible()

    await openMenu('Target: 1 of 12', 'Entity')
    await userEvent.click(button('Select all'))
    await expect(slotNow().tables).toBeNull()
    await closeMenu()
  },
}

/** The scope segment, the time presets and the tag's × each write their own field. */
export const ScopeTimeAndTagWriteTheSlot: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_a1b2c3d4', tables: ['lore'] }),
  play: async () => {
    await expect(scopeCell('This branch')).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(scopeCell('All branches'))
    await expect(slotNow().scope).toBe('all')
    await waitFor(
      () => expect(scopeCell('All branches')).toHaveAttribute('aria-checked', 'true'),
      WAIT,
    )

    await userEvent.click(timeTrigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Last 1h' }, WAIT))
    await waitFor(() => expect(slotNow().timeRange).toBe('1h'), WAIT)
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull(), WAIT)
    await expect(timeTrigger()).toHaveTextContent('Last 1h')

    await userEvent.click(button('Remove'))
    await waitFor(() => expect(screen.queryByText('Turn: a1b2c3')).toBeNull(), WAIT)
    // The tag alone goes: a value an arrival nudged in stays.
    await expect(slotNow()).toEqual({
      ...DELTA_LOG_SLOT_DEFAULTS,
      scope: 'all',
      timeRange: '1h',
      tables: ['lore'],
    })
  },
}

/** Every control but the search keeps an arrival's focus; typing drops it. */
export const TypingAloneDropsTheFocus: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_a1b2c3d4', focus: PENDING_FOCUS }),
  play: async () => {
    await userEvent.click(scopeCell('All branches'))
    await openMenu('Source: all', 'classifier')
    await userEvent.click(option('user'))
    await closeMenu()
    await openMenu('Target: all', 'Entity')
    await userEvent.click(option('Lore'))
    await closeMenu()
    await userEvent.click(timeTrigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Last 1h' }, WAIT))
    await waitFor(() => expect(slotNow().timeRange).toBe('1h'), WAIT)
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull(), WAIT)
    await userEvent.click(button('Remove'))
    await expect(slotNow().scope).toBe('all')
    await expect(slotNow().sources).toHaveLength(6)
    await expect(slotNow().tables).toHaveLength(11)
    await expect(slotNow().actionId).toBeNull()
    await expect(slotNow().focus).toBe(PENDING_FOCUS)

    await userEvent.type(searchField(), 'K')
    await expect(slotNow()).toMatchObject({ search: 'K', focus: null })
  },
}

/** Nothing filtered and nothing there: canon's sentence, with no button to clear anything. */
export const ScopeEmptyOffersNoButton: Story = {
  render: () => <EmptyHarness />,
  play: async () => {
    await expectText(SCOPE_EMPTY)
    for (const name of ['Clear filters', 'Clear other filters', 'Clear actionId']) {
      await expect(queryButton(name)).toBeNull()
    }
  },
}

/** `Clear filters` puts the text, Source, Target and Time back, and keeps the scope. */
export const ClearFiltersKeepsTheScope: Story = {
  render: () => <EmptyHarness />,
  beforeEach: () =>
    writeSlot({ scope: 'all', search: 'zzz', sources: [], tables: ['lore'], timeRange: '5m' }),
  play: async () => {
    await expectText(NO_MATCH)
    await expect(queryButton('Clear actionId')).toBeNull()
    await userEvent.click(button('Clear filters'))
    await expect(slotNow()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, scope: 'all' })
  },
}

/** Under a Turn tag each button clears its own half; the first shows only off the defaults. */
export const TaggedStateClearsEitherHalf: Story = {
  render: () => <EmptyHarness />,
  beforeEach: () => writeSlot({ actionId: 'act_a1b2c3d4', timeRange: '5m' }),
  play: async () => {
    await expectText(NO_MATCH_FOR_TURN)
    await expect(queryButton('Clear filters')).toBeNull()
    await userEvent.click(button('Clear other filters'))
    await expect(slotNow()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, actionId: 'act_a1b2c3d4' })
    await waitFor(() => expect(queryButton('Clear other filters')).toBeNull(), WAIT)
    await userEvent.click(button('Clear actionId'))
    await expect(slotNow()).toEqual(DELTA_LOG_SLOT_DEFAULTS)

    writeSlot({ actionId: 'act_a1b2c3d4', timeRange: '5m' })
    await userEvent.click(await findButton('Clear actionId'))
    await expect(slotNow()).toEqual({ ...DELTA_LOG_SLOT_DEFAULTS, timeRange: '5m' })
  },
}

/** `Clear filter` empties the text, adds the row's own values back and keeps the focus to land. */
export const ClearFilterKeepsTheFocusToLand: Story = {
  render: () => <EmptyHarness />,
  beforeEach: () =>
    writeSlot({
      actionId: 'act_a1b2c3d4',
      search: 'Aria',
      sources: ['user_edit'],
      tables: ['lore'],
      focus: { row: KAEL, hiddenBy: 'Aria' },
    }),
  play: async () => {
    await expectText(FOCUS_HIDDEN)
    await expect(queryButton('Clear filters')).toBeNull()
    await expect(queryButton('Clear actionId')).toBeNull()
    await userEvent.click(button('Clear filter'))
    const { sources, tables, ...rest } = slotNow()
    await expect(rest).toEqual({
      scope: 'branch',
      search: '',
      timeRange: 'all',
      actionId: 'act_a1b2c3d4',
      focus: PENDING_FOCUS,
    })
    await expect([...(sources ?? [])].sort()).toEqual(['lore_agent', 'user_edit'])
    await expect([...(tables ?? [])].sort()).toEqual(['entities', 'lore'])
  },
}

/** A row off the selected branch widens the scope to hold it. */
export const ClearFilterWidensTheScopeToTheRowsBranch: Story = {
  render: () => <EmptyHarness />,
  beforeEach: () =>
    writeSlot({
      search: 'Aria',
      focus: { row: { ...KAEL, branchId: 'br_tower_fork' }, hiddenBy: 'Aria' },
    }),
  play: async () => {
    await expectText(FOCUS_HIDDEN)
    await userEvent.click(button('Clear filter'))
    await expect(slotNow()).toMatchObject({ scope: 'all', search: '' })
  },
}

/** The list reads its window a moment later, so a row about to leave it gets `All time`. */
export const ClearFilterWidensAWindowAboutToDropTheRow: Story = {
  render: () => <EmptyHarness />,
  play: async () => {
    for (const [age, timeRange] of [
      [291_000, 'all'],
      [289_000, '5m'],
    ] as const) {
      const row = { ...KAEL, createdAt: T0 - age }
      writeSlot({ search: 'Aria', timeRange: '5m', focus: { row, hiddenBy: 'Aria' } })
      const clear = await findButton('Clear filter')
      await atTime(T0, () => fireEvent.click(clear))
      await expect(slotNow()).toMatchObject({ search: '', timeRange })
      await waitFor(() => expect(queryButton('Clear filter')).toBeNull(), WAIT)
    }
  },
}
