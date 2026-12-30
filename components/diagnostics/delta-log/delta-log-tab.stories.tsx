import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Delta } from '@/lib/db'
import { diagnosticsHubStore, type DeltaLogSlot } from '@/lib/stores'

import { DeltaLogTab } from './delta-log-tab'
import { __setDeltaLogReads } from './reads'
import { HubTabStrip } from '../hub-tab-strip'
import { __setProbeReads } from '../probe/reads'
import { storyDelta } from '../stories/delta-fixtures'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import { stubNavigation } from '../stories/stub-navigation'
import {
  button,
  closeMenu,
  expectAtTheTop,
  expectNoDialog,
  expectShown,
  expectText,
  findButton,
  listScroller,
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
import { HUB_TABS } from '../tabs'

const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: 'br_tower_main' },
    { id: 'story_harbor', currentBranchId: 'br_harbor_main' },
  ],
  branches: [
    {
      id: 'br_tower_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_tower_fork',
      storyId: 'story_tower',
      name: 'fork-1',
      parentBranchId: 'br_tower_main',
      forkEntryId: 'entry_7',
      createdAt: 2,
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

const MINUTE_MS = 60_000
const START = Date.now() - 180 * MINUTE_MS

/** Creates, whose wording is the lookups' alone: an update's diff needs a database. */
function created(branchId: string, position: number, over: Partial<Delta>): Delta {
  return storyDelta({
    id: `d_${position}`,
    branchId,
    logPosition: position,
    actionId: 'act_a1b2c3d4',
    source: 'ai_classifier',
    targetTable: 'entities',
    entryId: null,
    op: 'create',
    undoPayload: null,
    createdAt: START + position * MINUTE_MS,
    ...over,
  })
}

const KAEL = { targetId: 'char_kael' }
const ARIA = { targetId: 'char_aria' }
const KEEP = { targetTable: 'lore', targetId: 'lore_keep', source: 'lore_agent' } as const

const ROWS: readonly Delta[] = [
  created('br_tower_main', 1, KAEL),
  created('br_tower_main', 2, ARIA),
  created('br_tower_main', 3, KEEP),
  // The fork's copies keep their id, position and time.
  created('br_tower_fork', 1, KAEL),
  created('br_tower_fork', 2, ARIA),
  created('br_tower_fork', 3, KEEP),
  created('br_tower_fork', 4, { targetId: 'char_wren' }),
  created('br_harbor_main', 1, { targetId: 'char_mara', actionId: 'act_0dd5ee01' }),
]

const NAMES: Readonly<Record<string, string>> = {
  char_kael: 'Entity · Kael',
  char_aria: 'Entity · Aria',
  char_wren: 'Entity · Wren',
  char_mara: 'Entity · Mara',
  lore_keep: 'Lore · The Keep',
}

const ON_MAIN = ['create Lore · The Keep', 'create Entity · Aria', 'create Entity · Kael']
const ON_ALL = [
  'create Entity · Wren, fork-1',
  'create Lore · The Keep, fork-1',
  'create Lore · The Keep, main',
  'create Entity · Aria, fork-1',
  'create Entity · Aria, main',
  'create Entity · Kael, fork-1',
  'create Entity · Kael, main',
]

const SCOPE_EMPTY = 'No deltas in this scope yet — turns produce deltas after the classifier runs.'
const NO_MATCH = 'No deltas match your filters'
const FAILED = "The delta log couldn't be read"
const LOADING = 'Loading the delta log…'

const positionsTo = (count: number) => Array.from({ length: count }, (_, index) => index + 1)

/** One turn's `count` rows on main. */
const longRows = (count: number): Delta[] =>
  positionsTo(count).map((position) =>
    created('br_tower_main', position, {
      targetId: `row_${position}`,
      actionId: 'act_f00d0001',
      createdAt: START + position * 1000,
    }),
  )

const LONG_NAMES = Object.fromEntries(
  positionsTo(130).map((position) => [`row_${position}`, `Entity · Row ${position}`]),
)

const longLog = (count: number) => createDeltaLogStoryReads(longRows(count), LONG_NAMES)

let log = createDeltaLogStoryReads(ROWS, NAMES)

function installLog(next: ReturnType<typeof createDeltaLogStoryReads>): void {
  log = next
  __setDeltaLogReads(next.reads)
}

function Harness() {
  return (
    <TabFrame>
      <DeltaLogTab />
    </TabFrame>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/DeltaLogTab',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    resetHub()
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    installLog(createDeltaLogStoryReads(ROWS, NAMES))
    // The strip's own badges read too.
    __setProbeReads(createProbeStoryReads([]).reads)
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const slotNow = () => diagnosticsHubStore.getHub().slots.deltas
const writeSlot = (over: Partial<DeltaLogSlot>) =>
  diagnosticsHubStore.setSlot('deltas', (slot) => ({ ...slot, ...over }))
const searchField = () => screen.getByPlaceholderText('Filter by name or field path…')

const deltaRows = () => screen.queryAllByTestId('diagnostics-delta-row')
const pressOf = (row: HTMLElement) => within(row).getByTestId('delta-log-row')
/** A row's button is named by its op, its target and, across branches, its branch. */
const rowNames = () => deltaRows().map((row) => pressOf(row).getAttribute('aria-label'))

/** Exactly these rows, top to bottom, each once its names have landed. */
const expectRows = (names: readonly string[]) =>
  waitFor(() => expect(rowNames()).toEqual(names), WAIT)

function rowNamed(name: string): HTMLElement {
  const row = deltaRows().find((el) => pressOf(el).getAttribute('aria-label') === name)
  if (row === undefined) throw new Error(`no delta row named ${name}`)
  return row
}

/** What the list holds, drawn or not. */
const loaded = () => screen.getAllByRole('listitem')[0]?.getAttribute('aria-setsize')

/** The rows in view, top to bottom, and how far each is below the list's top. */
function rowsInView(): { name: string | null; top: number }[] {
  const view = listScroller().getBoundingClientRect()
  return deltaRows()
    .map((row) => ({
      name: pressOf(row).getAttribute('aria-label'),
      box: row.getBoundingClientRect(),
    }))
    .filter(({ box }) => box.bottom > view.top && box.top < view.bottom)
    .map(({ name, box }) => ({ name, top: Math.round(box.top - view.top) }))
}

/** The log each drawn row was read from: `Row N` of `longRows` is the Nth from the log's end. */
const logSizesDrawn = () =>
  deltaRows().map((row) => {
    const position = pressOf(row)
      .getAttribute('aria-label')
      ?.match(/ Row (\d+)$/)?.[1]
    const place = row.closest('[role="listitem"]')?.getAttribute('aria-posinset')
    return Number(position) + Number(place) - 1
  })

/** `count` rows in the log, once the list draws what it read from them. */
async function writeUpTo(count: number): Promise<void> {
  log.setRows(longRows(count))
  diagnosticsHubStore.bumpFocusTick()
  // Not how many are loaded: a refresh that drops rows must land here too, for the caller to see.
  await waitFor(() => expect([...new Set(logSizesDrawn())]).toEqual([count]), WAIT)
}

/** Scrolled down until the last loaded row is drawn at the end. */
async function scrollToTheEnd(lastRow: string): Promise<void> {
  await waitFor(() => {
    listScroller().scrollTop = listScroller().scrollHeight
    expect(rowsInView().at(-1)?.name).toBe(lastRow)
  }, WAIT)
  await pause(REST_MS)
}

/** Newest first; across branches each copy shows, named with its branch, and the list follows. */
export const RowsInBothScopes: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectRows(ON_MAIN)
    for (const row of deltaRows()) {
      await expect(within(row).getByRole('button', { name: 'Turn act_a1b2c3d4' })).toBeVisible()
    }
    await userEvent.click(screen.getByRole('radio', { name: 'All branches' }))
    await expectRows(ON_ALL)
    await userEvent.click(screen.getByRole('radio', { name: 'This branch' }))
    await expectRows(ON_MAIN)

    // A branch pick in the story row above moves the list with it.
    diagnosticsHubStore.pickBranch('br_tower_fork')
    await expectRows(['create Entity · Wren', ...ON_MAIN])
  },
}

/** Phone: the same rows, and the branch picker in the filter row moves them. */
export const PhoneRowsAndPicker: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectRows(ON_MAIN)
    await userEvent.click(button('Branch'))
    await userEvent.click(await screen.findByRole('option', { name: 'fork-1' }, WAIT))
    await expectRows(['create Entity · Wren', ...ON_MAIN])
  },
}

/** A typed text narrows the read to the names holding it. */
export const SearchNarrowsByName: Story = {
  play: async () => {
    await expectRows(ON_MAIN)
    await userEvent.type(searchField(), 'ael')
    await expectRows(['create Entity · Kael'])
    await userEvent.clear(searchField())
    await expectRows(ON_MAIN)
  },
}

/** One target picked narrows the read to its table's rows. */
export const OneTargetNarrowsTheRows: Story = {
  play: async () => {
    await expectRows(ON_MAIN)
    await openMenu('Target: all', 'Entity')
    await userEvent.click(button('Clear all'))
    await waitFor(() => expect(option('Lore')).toHaveAttribute('aria-checked', 'false'), WAIT)
    await userEvent.click(option('Lore'))
    await closeMenu()
    await expectRows(['create Lore · The Keep'])
  },
}

/** One source picked narrows the read to the rows it wrote. */
export const OneSourceNarrowsTheRows: Story = {
  play: async () => {
    await expectRows(ON_MAIN)
    await openMenu('Source: all', 'classifier')
    await userEvent.click(button('Clear all'))
    await waitFor(() => expect(option('lore agent')).toHaveAttribute('aria-checked', 'false'), WAIT)
    await userEvent.click(option('lore agent'))
    await closeMenu()
    await expectRows(['create Lore · The Keep'])
  },
}

/** No delta in the scope: canon's sentence whatever the filters, and a write brings the rows. */
export const ScopeEmpty: Story = {
  // The filter leaves the count alone to tell this from a filtered-out scope.
  beforeEach: () => {
    log.setRows([])
    writeSlot({ timeRange: '24h' })
  },
  play: async () => {
    await expectText(SCOPE_EMPTY)
    await expect(searchField()).toBeVisible()
    await expect(queryButton('Clear filters')).toBeNull()

    log.setRows(ROWS)
    diagnosticsHubStore.bumpFocusTick()
    await expectRows(ON_MAIN)
  },
}

/** Filters hide every row: `Clear filters` brings them back and keeps the scope. */
export const FiltersHideAll: Story = {
  beforeEach: () => writeSlot({ scope: 'all' }),
  play: async () => {
    await expectRows(ON_ALL)
    await openMenu('Source: all', 'classifier')
    await userEvent.click(button('Clear all'))
    await closeMenu()
    await expectText(NO_MATCH)
    await expect(searchField()).toBeVisible()
    await expect(deltaRows()).toHaveLength(0)

    await userEvent.click(button('Clear filters'))
    await expectRows(ON_ALL)
    await expect(slotNow().scope).toBe('all')
  },
}

/** A Turn tag survives a story switch; the other story's empty state offers to drop it. */
export const ATagFromAnotherStory: Story = {
  beforeEach: () => writeSlot({ actionId: 'act_a1b2c3d4' }),
  play: async () => {
    await expectRows(ON_MAIN)
    await diagnosticsHubStore.pickStory('story_harbor', HUB_STORY_DB)
    await expectText('No deltas match your filters for Turn a1b2c3')
    await expect(queryButton('Clear other filters')).toBeNull()
    await userEvent.click(button('Clear actionId'))
    await expectRows(['create Entity · Mara'])
  },
}

/** The text hides the arrival's row: named, and `Clear filter` lands on it, tinted. */
export const ClearFilterLandsOnTheRow: Story = {
  beforeEach: () => {
    installLog(longLog(60))
    writeSlot({ search: 'aria' })
  },
  play: async () => {
    await expectText(NO_MATCH)
    await diagnosticsHubStore.arrive(
      {
        tab: 'deltas',
        actionId: 'act_f00d0001',
        focusBranchId: 'br_tower_main',
        focusDeltaId: 'd_20',
      },
      HUB_STORY_DB,
    )
    await expectText('The filter “aria” hides the delta you came to see.')
    await expect(searchField()).toBeVisible()
    await expect(deltaRows()).toHaveLength(0)

    await userEvent.click(button('Clear filter'))
    // First: the tint lasts 1.5 s.
    const tint = await screen.findByTestId('diagnostics-focus-tint', undefined, WAIT)
    await expect(
      within(tint.parentElement!).getByTestId('delta-log-row').getAttribute('aria-label'),
    ).toBe('create Entity · Row 20')
    await expectAtTheTop(() => rowNamed('create Entity · Row 20'))
    await expect(rowNamed('create Entity · Row 20')).toBeVisible()
    await expect(screen.queryByText(LOADING)).toBeNull()
    await expect(slotNow()).toMatchObject({ search: '', focus: null, actionId: 'act_f00d0001' })
    await waitFor(() => expect(screen.queryByTestId('diagnostics-focus-tint')).toBeNull(), WAIT)
  },
}

/** Under another screen a list never sets off for its row, so what shows meanwhile holds still. */
const coveredHub = stubNavigation(false)

/** On its way to the arrival's row the list is out of sight and takes no press. */
export const AnArrivalUnderWayShowsTheLoadingLine: Story = {
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={coveredHub.value as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  beforeEach: () => {
    coveredHub.reset(false)
    // Row 120 is the eleventh, so a page past it leaves some for `Load older`.
    const rows = longRows(130)
    installLog(createDeltaLogStoryReads(rows, LONG_NAMES))
    writeSlot({ focus: { row: rows[119], hiddenBy: null } })
  },
  play: async () => {
    await waitFor(() => expect(deltaRows().length).toBeGreaterThan(5), WAIT)
    await expectText(LOADING)
    const list = deltaRows()[0].closest('[aria-hidden="true"]')!
    await expect(getComputedStyle(list).opacity).toBe('0')
    const hitAt = (target: Element) => {
      const { left, top, width, height } = target.getBoundingClientRect()
      return document.elementFromPoint(left + width / 2, top + height / 2)
    }
    // Not in what is pressed, but still in the list, so a wheel or a drag scrolls it.
    const row = deltaRows()[3]
    await expect(row.contains(hitAt(row))).toBe(false)
    await expect(list.contains(hitAt(row))).toBe(true)
    // By its style: the rows above it still take their heights, which moves it about.
    const loadOlder = screen.getByRole('button', { name: 'Load older', hidden: true })
    await expect(getComputedStyle(loadOlder).pointerEvents).toBe('none')
    // Nor can Tab reach what nobody sees.
    const reachable = [row, loadOlder].flatMap((part) => [
      part,
      ...Array.from(part.querySelectorAll<HTMLElement>('[tabindex], a, button')),
    ])
    for (const stop of reachable) {
      stop.focus()
      await expect(document.activeElement).not.toBe(stop)
    }
  },
}

/** A reversal takes the arrival's row before the list reads; a redo brings back a plain row. */
export const TheArrivalsRowIsTaken: Story = {
  play: async () => {
    await expectRows(ON_MAIN)
    const wren = created('br_tower_main', 4, { targetId: 'char_wren', actionId: 'act_5010ab00' })
    log.setRows([...ROWS, wren])
    const taken = Promise.withResolvers<void>()
    __setDeltaLogReads({
      ...log.reads,
      page: async (query) => {
        await taken.promise
        return log.reads.page(query)
      },
    })
    await diagnosticsHubStore.arrive(
      {
        tab: 'deltas',
        actionId: 'act_5010ab00',
        focusBranchId: 'br_tower_main',
        focusDeltaId: 'd_4',
      },
      HUB_STORY_DB,
    )
    await waitFor(() => expect(slotNow().focus?.row.id).toBe('d_4'), WAIT)
    log.setRows(ROWS)
    taken.resolve()
    await expectText('No deltas match your filters for Turn 5010ab')
    await waitFor(() => expect(slotNow().focus).toBeNull(), WAIT)

    log.setRows([...ROWS, wren])
    diagnosticsHubStore.bumpFocusTick()
    await expectRows(['create Entity · Wren'])
    await pause(REST_MS)
    await expect(screen.queryByTestId('diagnostics-focus-tint')).toBeNull()
  },
}

/** Both reads refused, with a filter set: the failed state, never an endless loading line. */
export const FailedLoadRetries: Story = {
  beforeEach: () => {
    log.setFailing(true)
    writeSlot({ timeRange: '24h' })
  },
  play: async () => {
    await expectText(FAILED)
    await expect(searchField()).toBeVisible()
    await userEvent.click(button('Retry'))
    await expectText(FAILED)
    log.setFailing(false)
    await userEvent.click(button('Retry'))
    await expectRows(ON_MAIN)
  },
}

/** A failed `Load older` keeps the rows and the button, which then loads the next page. */
export const FailedLoadOlderKeepsTheRows: Story = {
  beforeEach: () => installLog(longLog(120)),
  play: async () => {
    const loadOlder = await findButton('Load older')
    await expect(loaded()).toBe('50')
    log.setFailing(true)
    const asked = log.pageQueries.length
    await userEvent.click(loadOlder)
    await waitFor(() => expect(log.pageQueries.length).toBe(asked + 1), WAIT)
    await waitFor(() => expect(button('Load older')).toBeEnabled(), WAIT)
    await expect(loaded()).toBe('50')

    log.setFailing(false)
    await userEvent.click(button('Load older'))
    await waitFor(() => expect(loaded()).toBe('100'), WAIT)
  },
}

/** Past 100 loaded rows a window of them is drawn; the button goes with the last page. */
export const OverAHundredRowsDrawAWindow: Story = {
  beforeEach: () => installLog(longLog(130)),
  play: async () => {
    for (const next of ['100', '130']) {
      await userEvent.click(await findButton('Load older'))
      await waitFor(() => expect(loaded()).toBe(next), WAIT)
    }
    await waitFor(() => expect(queryButton('Load older')).toBeNull(), WAIT)
    await expect(deltaRows().length).toBeGreaterThan(0)
    await expect(deltaRows().length).toBeLessThan(40)
  },
}

/** A write leaves the viewer open; a reversal of its row closes it, and a redo leaves it closed. */
export const TheViewerClosesWithItsRow: Story = {
  play: async () => {
    await expectRows(ON_MAIN)
    await userEvent.click(pressOf(rowNamed('create Entity · Kael')))
    const viewer = () => screen.getByRole('dialog', { name: /^Delta · create · Entity · Kael · / })
    await expectShown(viewer)

    log.setRows([...ROWS, created('br_tower_main', 9, { targetId: 'char_wren' })])
    diagnosticsHubStore.bumpFocusTick()
    await expectRows(['create Entity · Wren', ...ON_MAIN])
    await expect(viewer()).toBeVisible()

    log.setRows(ROWS.filter((row) => row.id !== 'd_1'))
    diagnosticsHubStore.bumpFocusTick()
    await expectNoDialog()
    await expectRows(['create Lore · The Keep', 'create Entity · Aria'])

    log.setRows(ROWS)
    diagnosticsHubStore.bumpFocusTick()
    await expectRows(ON_MAIN)
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** The viewer of the oldest loaded row stays open through a write that lands above it. */
export const AWriteKeepsTheOldestRowsViewer: Story = {
  beforeEach: () => installLog(longLog(60)),
  play: async () => {
    await findButton('Load older')
    await scrollToTheEnd('create Entity · Row 11')
    await userEvent.click(pressOf(rowNamed('create Entity · Row 11')))
    const viewer = () =>
      screen.getByRole('dialog', { name: /^Delta · create · Entity · Row 11 · / })
    await expectShown(viewer)

    await writeUpTo(61)
    await expect(viewer()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expectNoDialog()
    await waitFor(() => expect(loaded()).toBe('51'), WAIT)
  },
}

/** Scrolled to the end of the loaded rows, 40 writes leave the same rows in the same places. */
export const FortyWritesKeepTheEndInView: Story = {
  beforeEach: () => installLog(longLog(60)),
  play: async () => {
    await findButton('Load older')
    await scrollToTheEnd('create Entity · Row 11')
    const before = rowsInView()
    await expect(before.length).toBeGreaterThan(2)
    for (const count of [70, 85, 100]) {
      await writeUpTo(count)
      // At rest: the list can still correct its offset after it has drawn the rows.
      await pause(REST_MS)
      await expect(rowsInView()).toEqual(before)
    }
    await waitFor(() => expect(loaded()).toBe('90'), WAIT)
    await expect(rowsInView()).toEqual(before)
  },
}

function Strip() {
  return (
    <TabFrame>
      <HubTabStrip entries={HUB_TABS} panelId="panel" />
    </TabFrame>
  )
}

const deltaTab = (name: string | RegExp) => screen.findByRole('tab', { name }, WAIT)

/** The badge counts the scope, whatever else filters it, and hides with no story selected. */
export const BadgeInTheStrip: Story = {
  render: () => <Strip />,
  beforeEach: () => writeSlot({ sources: [], actionId: 'act_ffffff00' }),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(await deltaTab(/^Delta log\s+3$/)).toBeVisible()
    writeSlot({ scope: 'all' })
    await expect(await deltaTab(/^Delta log\s+7$/)).toBeVisible()
    diagnosticsHubStore.reset()
    await expect(await deltaTab('Delta log')).toBeVisible()
  },
}

/** Phone: the badge draws in the Select's portaled rows, which have no navigation context. */
export const BadgeInThePhoneSelect: Story = {
  globals: PHONE,
  render: () => <Strip />,
  play: async ({ canvasElement }) => {
    await waitForTier('phone', WAIT)
    await userEvent.click(await findButton('Diagnostics tab'))
    const row = await screen.findByRole('option', { name: /^Delta log\s+3$/ }, WAIT)
    await expect(canvasElement.contains(row)).toBe(false)
    await expectShown(() => within(row).getByRole('img', { name: '3' }))

    diagnosticsHubStore.reset()
    await expect(await screen.findByRole('option', { name: 'Delta log' }, WAIT)).toBeVisible()
  },
}
