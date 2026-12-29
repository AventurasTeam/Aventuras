import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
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
  pause,
  PHONE,
  queryButton,
  resetHub,
  REST_MS,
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
const turnTag = () => screen.getByText(/^Turn: /).parentElement!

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
  await expect(box(name).height).toBe(20)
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

/** The toolbar at `width`, inside the story's wider window. */
function atWidth(width: number) {
  return function SizedToolbar() {
    return (
      <View testID="sized" style={{ width }}>
        <ToolbarHarness />
      </View>
    )
  }
}

/** Every control after the search, by what it reads now. */
function chrome(source = 'Source: all', target = 'Target: all'): HTMLElement[] {
  const tag = slotNow().actionId === null ? [] : [turnTag()]
  return [button(source), button(target), segment(), ...tag, timeTrigger()]
}

/** The longest each chip can read. */
async function chromeAtItsLongest(): Promise<HTMLElement[]> {
  writeSlot({ sources: DELTA_SOURCES.slice(1), tables: DIFF_TABLES.slice(1), timeRange: '24h' })
  await waitFor(() => expect(queryButton('Target: 11 of 12')).not.toBeNull(), WAIT)
  return chrome('Source: 6 of 7', 'Target: 11 of 12')
}

const middleOf = (element: Element) => box(element).top + box(element).height / 2

async function expectRoomToType(): Promise<void> {
  await expect(box(searchField()).width).toBeGreaterThanOrEqual(160)
  await expectSearchHoldsItsContents()
}

async function expectOneLineWithRoomToType(controls: readonly HTMLElement[]): Promise<void> {
  await expectInOrder([searchField(), ...controls])
  const boxes = [searchBox(), ...controls.map(box)]
  const middles = boxes.map(({ top, height }) => top + height / 2)
  await expect(spread(middles)).toBeLessThan(1)
  await expectRoomToType()
}

/** The search across a bar of `width`, and every other control on one line under it. */
async function expectStackedWithRoomToType(
  controls: readonly HTMLElement[],
  width: number,
): Promise<void> {
  await expectInOrder([searchField(), ...controls])
  const field = searchBox()
  await expect(field.width).toBe(width - 24)
  await expect(spread(controls.map(middleOf))).toBeLessThan(1)
  for (const control of controls) {
    await expect(box(control).top).toBeGreaterThanOrEqual(field.bottom)
    await expect(box(control).left).toBeGreaterThanOrEqual(field.left)
    await expect(box(control).right).toBeLessThanOrEqual(field.right)
  }
  await expectRoomToType()
}

const oneLine = () => expect(middleOf(timeTrigger())).toBeCloseTo(middleOf(searchField()), 0)
const stacked = () =>
  expect(box(timeTrigger()).top).toBeGreaterThanOrEqual(box(searchField()).bottom)

/** With a Turn tag one line has no room at 1024 px: the search takes a row of its own. */
export const DesktopStacksAt1024WithATag: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_dddddd00' }),
  render: atWidth(1024),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(stacked, WAIT)
    await expectStackedWithRoomToType(chrome(), 1024)
    // The story row above the body holds the picker off the phone tier.
    await expect(queryButton('Branch')).toBeNull()

    await expectStackedWithRoomToType(await chromeAtItsLongest(), 1024)
  },
}

/** Short of the width the tag needs for one line, it still stacks. */
export const DesktopStacksAt1072WithATag: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_dddddd00' }),
  render: atWidth(1072),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const controls = await chromeAtItsLongest()
    await waitFor(stacked, WAIT)
    await expectStackedWithRoomToType(controls, 1072)
  },
}

export const DesktopHoldsOneLineAt1088WithATag: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_dddddd00' }),
  render: atWidth(1088),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(oneLine, WAIT)
    await expectOneLineWithRoomToType(chrome('Source: all', 'Target: all'))
    await expectOneLineWithRoomToType(await chromeAtItsLongest())
  },
}

export const DesktopHoldsOneLineAt1024WithoutATag: Story = {
  render: atWidth(1024),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(oneLine, WAIT)
    await expectOneLineWithRoomToType(chrome())
    await expectOneLineWithRoomToType(await chromeAtItsLongest())
  },
}

/** Under the desktop width the bar stacks with no tag at all. */
export const StacksBelowTheDesktopWidthWithoutATag: Story = {
  render: atWidth(1023),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(stacked, WAIT)
    await expectStackedWithRoomToType(chrome(), 1023)
  },
}

/** The tag decides alone: no filter moves the bar, and clearing the tag gives the line back. */
export const TurnTagAloneMovesTheToolbar: Story = {
  render: atWidth(1060),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(oneLine, WAIT)
    await expectOneLineWithRoomToType(await chromeAtItsLongest())

    writeSlot({ actionId: 'act_dddddd00', sources: null, tables: null, timeRange: 'all' })
    await waitFor(stacked, WAIT)
    await expectStackedWithRoomToType(chrome(), 1060)

    await userEvent.click(button('Remove'))
    await waitFor(oneLine, WAIT)
    await expectOneLineWithRoomToType(chrome())
  },
}

/** A window resized while the tag holds the bar stacked is still read once the tag goes. */
export const ResizeUnderATagIsFollowed: Story = {
  render: atWidth(1100),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(oneLine, WAIT)
    const frame = screen.getByTestId('sized')
    writeSlot({ actionId: 'act_dddddd00' })
    await expectShown(turnTag)
    await expectOneLineWithRoomToType(chrome())

    frame.style.width = '1000px'
    await waitFor(stacked, WAIT)
    await userEvent.click(button('Remove'))
    await pause(REST_MS)
    await expectStackedWithRoomToType(chrome(), 1000)

    frame.style.width = '1100px'
    await waitFor(oneLine, WAIT)
    await expectOneLineWithRoomToType(chrome())
  },
}

/** A screen covering the hub lays it out 0 px wide, which says nothing about its width. */
export const HiddenToolbarKeepsItsLayout: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_dddddd00' }),
  render: atWidth(1088),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(oneLine, WAIT)
    const input = searchField()
    const frame = screen.getByTestId('sized')

    frame.style.display = 'none'
    await pause(REST_MS)
    // A change of layout remounts the search.
    await expect(input.isConnected).toBe(true)

    frame.style.display = ''
    await pause(REST_MS)
    await expect(input.isConnected).toBe(true)
  },
}

/** Mounts the toolbar on a press, once RN's window width is the viewport's. */
function LateToolbar() {
  const [shown, setShown] = useState(false)
  const { width } = useWindowDimensions()
  return (
    <TabFrame>
      <Text testID="window-width">{width}</Text>
      <Button onPress={() => setShown(true)}>
        <Text>Show the toolbar</Text>
      </Button>
      {shown ? <DeltaLogToolbar /> : null}
    </TabFrame>
  )
}

export const FirstFrameReadsTheWindow: Story = {
  parameters: {
    viewport: {
      options: {
        desktop1060: {
          name: 'Desktop 1060',
          styles: { width: '1060px', height: '800px' },
          type: 'desktop',
        },
      },
    },
  },
  globals: { viewport: { value: 'desktop1060' } },
  beforeEach: () => writeSlot({ actionId: 'act_dddddd00' }),
  render: () => <LateToolbar />,
  play: async () => {
    // Same tier as the suite's default viewport, so the preview doesn't sync it.
    window.visualViewport?.dispatchEvent(new Event('resize'))
    await waitFor(() => expect(screen.getByTestId('window-width')).toHaveTextContent('1060'), WAIT)
    const inputs = new Set<Element>()
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (!(node instanceof Element)) continue
          if (node.matches('input')) inputs.add(node)
          for (const input of Array.from(node.querySelectorAll('input'))) inputs.add(input)
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    await userEvent.click(button('Show the toolbar'))
    await waitFor(stacked, WAIT)
    await pause(REST_MS)
    observer.disconnect()
    // A first frame in the other layout would have mounted a second search.
    await expect(inputs.size).toBe(1)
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
    await expect(timeTrigger()).toHaveAccessibleName('Time: Last 1h')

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
