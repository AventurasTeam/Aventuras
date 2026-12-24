import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  logger,
  type LogKind,
  type LogLevel,
} from '@/lib/diagnostics'
import { appSettingsStore, diagnosticsHubStore, hydrateAppSettings } from '@/lib/stores'

import { LogsBadge } from './logs-badge'
import { LogsTab } from './logs-tab'
import { atTime } from '../stories/at-time'
import { HUB_STORY_DB } from '../stories/hub-story-reads'
import { sheetAtRest } from '../stories/sheet-at-rest'
import { stubNavigation } from '../stories/stub-navigation'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
// Past the list's 150 ms rest window, with room for CI's slower clock.
const REST_MS = 400
const FRAME_STYLE = { height: 520 } as const
const PHONE = { viewport: { value: 'mobile1' } }
const LOG_ROW = 'diagnostics-log-row'
// Local time, so the clock text is a literal in every zone.
const T0 = new Date(2026, 11, 23, 14, 2, 17).getTime()
const REOPEN_HUB = 'Close and reopen the hub'

const BUFFER_EMPTY =
  'No log entries captured yet — trigger a turn or wait for a background event to populate the log.'
const NO_MATCH = 'No entries match your filters'
const FOCUS_HIDDEN = 'The Kind filter “provider” hides the entry you came to see.'
const SHEET_TITLE = 'Log fields · provider.reply_cut_off · 14:02:17'

function Harness() {
  return (
    <View className="bg-bg-base" style={FRAME_STYLE}>
      <TierMark />
      <LogsTab />
    </View>
  )
}

/** The tab unmounts and mounts again, as it does when the hub is left and opened anew. */
function ReopenableHarness() {
  const [opening, setOpening] = useState(0)
  return (
    <View>
      <Button onPress={() => setOpening(opening + 1)}>
        <Text>{REOPEN_HUB}</Text>
      </Button>
      <Harness key={opening} />
    </View>
  )
}

function resetAll() {
  clearBuffers()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __resetDiagnosticsGate()
  appSettingsStore.__reset()
}

const coveredHub = stubNavigation(false)

/** The `debug` chip reads the stored setting; the gate the sinks ask is set apart, in the meta. */
async function setDebugCapture(on: boolean): Promise<void> {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    diagnostics: { enabled: true, debug_level_enabled: on },
  }))
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

type SeedOptions = { fields?: Record<string, unknown>; actionId?: string; at?: number }

function seed(
  level: LogLevel,
  kind: LogKind,
  { fields = {}, actionId, at = T0 }: SeedOptions = {},
): string {
  atTime(at, () => logger[level](kind, fields, actionId === undefined ? undefined : { actionId }))
  const id = getDiagnosticsSnapshot().logEntries.at(-1)?.id
  if (id === undefined) throw new Error('the logger dropped the seeded entry')
  return id
}

const arriveLogs = (actionId: string, focusEntryId?: string): Promise<void> =>
  diagnosticsHubStore.arrive({ tab: 'logs', actionId, focusEntryId }, HUB_STORY_DB)

const slotNow = () => diagnosticsHubStore.getHub().slots.logs
const logRows = (): HTMLElement[] => screen.queryAllByTestId(LOG_ROW)

function logRow(text: string): HTMLElement {
  const row = logRows().find((el) => el.textContent?.includes(text))
  if (row === undefined) throw new Error(`no log row showing ${text}`)
  return row
}

const findRow = (text: string) => waitFor(() => logRow(text), WAIT)
const rowTrigger = (event: string) =>
  within(logRow(event)).getByRole('button', { name: new RegExp(event) })

/** The kind is a row's first dotted lowercase word: the time and the level before it have none. */
const shownKind = (row: HTMLElement) => /[a-z_]+\.[a-z_]+/.exec(row.textContent ?? '')?.[0]

/** Exactly these rows, top to bottom. */
const expectRows = (kinds: string[]) =>
  waitFor(() => expect(logRows().map(shownKind)).toEqual(kinds), WAIT)

function listScroller(): HTMLElement {
  const track = screen.getByRole('list')
  if (track.parentElement === null) throw new Error('The list has no scroller')
  return track.parentElement
}

/** At the top of the view, scrolled there. */
const expectAtTheTop = (text: string) =>
  waitFor(() => {
    const row = logRow(text).getBoundingClientRect()
    expect(Math.abs(row.top - listScroller().getBoundingClientRect().top)).toBeLessThanOrEqual(1)
    expect(listScroller().scrollTop).toBeGreaterThan(0)
  }, WAIT)

const kindField = () => screen.getByPlaceholderText('Filter by kind…')

function kindBox(): DOMRect {
  for (let node = kindField().parentElement; node != null; node = node.parentElement) {
    if (getComputedStyle(node).borderTopWidth !== '0px') return node.getBoundingClientRect()
  }
  throw new Error('the Kind field has no bordered box')
}

const button = (name: string) => screen.getByRole('button', { name })
const findButton = (name: string) => screen.findByRole('button', { name }, WAIT)
const queryButton = (name: string) => screen.queryByRole('button', { name })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Overlays fade in, so a found one may not be visible yet. */
const expectShown = (find: () => HTMLElement) => waitFor(() => expect(find()).toBeVisible(), WAIT)
const expectText = (text: string) => expectShown(() => screen.getByText(text))
const expectPressed = (name: string, pressed: boolean) =>
  waitFor(() => expect(button(name)).toHaveAttribute('aria-pressed', String(pressed)), WAIT)
const expectFocusDone = () => waitFor(() => expect(slotNow().focusId).toBeNull(), WAIT)
const expectNoDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
const expectSheet = () => expectShown(() => screen.getByRole('dialog', { name: SHEET_TITLE }))

const option = (name: string) => screen.getByRole('checkbox', { name })

async function openSubsystems(trigger: string) {
  await userEvent.click(button(trigger))
  await expectShown(() => option('pipeline'))
}

async function closeMenu() {
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull(), WAIT)
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/LogsTab',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    resetAll()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    return resetAll
  },
}

export default meta
type Story = StoryObj<typeof Harness>

/** Master on, nothing logged: canon's sentence, no clearing button, the filter row above it. */
export const BufferEmpty: Story = {
  play: async () => {
    await expectText(BUFFER_EMPTY)
    await expect(kindField()).toBeVisible()
    await expect(queryButton('Clear filters')).toBeNull()

    seed('warn', 'provider.reply_cut_off')
    await findRow('reply_cut_off')
    await expect(screen.queryByText(BUFFER_EMPTY)).toBeNull()
  },
}

/** Capture on, no debug row yet: three Level chips in their tones, and the Kind search's scope. */
export const DebugChipListedWithCapture: Story = {
  beforeEach: () => setDebugCapture(true),
  play: async () => {
    seed('warn', 'provider.reply_cut_off')
    await findRow('reply_cut_off')
    const levels = screen.getByRole('group', { name: 'Level' })
    await expect(within(levels).getByText('Level')).toHaveClass('text-fg-muted')
    await expect(
      within(levels)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['warn', 'error', 'debug'])
    await expect(button('warn')).toHaveClass('bg-warning')
    await expect(button('error')).toHaveClass('bg-danger')
    await expect(button('debug')).toHaveClass('bg-fg-primary')
    await expectPressed('debug', true)
    await expect(button('Subsystem: all')).toBeVisible()

    // The filter row is inset from the hub body's edges, which have no padding of their own.
    const above = screen.getByTestId('tier').getBoundingClientRect()
    await expect(kindBox().left - above.left).toBe(12)
    await expect(kindBox().top - above.bottom).toBe(12)

    await userEvent.click(button('Search scope'))
    await expectText('Searches: Kind')
  },
}

/** Capture off, but a debug row is resident: the chip stays listed, the row hidden or not. */
export const DebugChipListedForAResidentDebugRow: Story = {
  beforeEach: () => setDebugCapture(false),
  play: async () => {
    seed('debug', 'pipeline.phase_timing', { fields: { ms: 42 } })
    await findRow('phase_timing')
    await userEvent.click(button('debug'))
    await expectText(NO_MATCH)
    await expect(logRows()).toHaveLength(0)
    await expectPressed('debug', false)

    await userEvent.click(button('debug'))
    await expectRows(['pipeline.phase_timing'])
  },
}

/** Capture off and no debug row: the chip is unlisted beside the other two. */
export const DebugChipUnlistedWithNeither: Story = {
  beforeEach: () => setDebugCapture(false),
  play: async () => {
    seed('warn', 'provider.reply_cut_off')
    await findRow('reply_cut_off')
    await expect(button('warn')).toBeVisible()
    await expect(button('error')).toBeVisible()
    await expect(queryButton('debug')).toBeNull()
  },
}

/** Unlisted, `debug` keeps its selection: the chip returns as left, and still counts as off. */
export const UnlistedDebugKeepsItsSelection: Story = {
  beforeEach: () => setDebugCapture(true),
  play: async () => {
    seed('warn', 'provider.reply_cut_off')
    await findRow('reply_cut_off')
    await userEvent.click(button('debug'))
    await expectPressed('debug', false)

    await setDebugCapture(false)
    await waitFor(() => expect(queryButton('debug')).toBeNull(), WAIT)
    await expect(slotNow().levels).toEqual(['warn', 'error'])

    await setDebugCapture(true)
    await findButton('debug')
    await expectPressed('debug', false)

    await setDebugCapture(false)
    await waitFor(() => expect(queryButton('debug')).toBeNull(), WAIT)
    await arriveLogs('act_ffffff00')
    await expectText('No entries match your filters for Turn ffffff')
    await userEvent.click(button('Clear other filters'))
    await waitFor(() => expect(queryButton('Clear other filters')).toBeNull(), WAIT)
    await expect(slotNow().levels).toEqual(['warn', 'error', 'debug'])
  },
}

/** Newest first by each entry's own stamp, which needn't be the order they arrived in. */
export const NewestFirstByEmittedAt: Story = {
  play: async () => {
    seed('warn', 'provider.reply_cut_off', { at: T0 })
    seed('error', 'retrieval.knn_error', { at: T0 + 1000 })
    seed('warn', 'app.late_arrival', { at: T0 - 1000 })
    await expectRows(['retrieval.knn_error', 'provider.reply_cut_off', 'app.late_arrival'])

    seed('warn', 'memory.newest_one', { at: T0 + 2000 })
    await expectRows([
      'memory.newest_one',
      'retrieval.knn_error',
      'provider.reply_cut_off',
      'app.late_arrival',
    ])
  },
}

/** Kind, each Level chip and each Subsystem hide their own rows, and any may end with none. */
export const KindLevelAndSubsystemFilter: Story = {
  play: async () => {
    seed('debug', 'pipeline.phase_timing')
    seed('warn', 'provider.reply_cut_off')
    seed('error', 'retrieval.knn_error')
    const all = ['retrieval.knn_error', 'provider.reply_cut_off', 'pipeline.phase_timing']
    await expectRows(all)

    await userEvent.type(kindField(), ' Y_CUT ')
    await expectRows(['provider.reply_cut_off'])
    await expect(kindField()).toHaveValue(' Y_CUT ')
    await userEvent.clear(kindField())
    await expectRows(all)

    const hides: Record<string, string> = {
      warn: 'provider.reply_cut_off',
      error: 'retrieval.knn_error',
      debug: 'pipeline.phase_timing',
    }
    for (const [level, kind] of Object.entries(hides)) {
      await userEvent.click(button(level))
      await expectRows(all.filter((shown) => shown !== kind))
      await userEvent.click(button(level))
      await expectRows(all)
    }

    await openSubsystems('Subsystem: all')
    await expect(screen.getAllByRole('checkbox').map((row) => row.textContent)).toEqual([
      'pipeline',
      'action_layer',
      'classifier',
      'retrieval',
      'provider',
      'embedder',
      'translation',
      'memory',
      'bootstrap',
      'calendar',
      'app',
      'reader',
      'history',
    ])
    await userEvent.click(option('provider'))
    await expectRows(['retrieval.knn_error', 'pipeline.phase_timing'])
    await expect(screen.getByText('12 of 13')).toBeInTheDocument()
    await userEvent.click(button('Clear all'))
    await expectText(NO_MATCH)
    await userEvent.click(option('provider'))
    await expectRows(['provider.reply_cut_off'])
    await closeMenu()

    for (const level of ['warn', 'error', 'debug']) await userEvent.click(button(level))
    await expectText(NO_MATCH)
    for (const level of ['warn', 'error', 'debug']) await expectPressed(level, false)
  },
}

/** Every filter off its default, then `Clear filters` puts Kind, Level and Subsystem back. */
export const FiltersHideAllClearFilters: Story = {
  play: async () => {
    seed('warn', 'provider.reply_cut_off')
    await findRow('reply_cut_off')
    await userEvent.click(button('warn'))
    await expectText(NO_MATCH)
    await expect(queryButton('Clear actionId')).toBeNull()
    await expect(queryButton('Clear other filters')).toBeNull()
    await expect(kindField()).toBeVisible()
    await userEvent.type(kindField(), 'zzz')
    await openSubsystems('Subsystem: all')
    await userEvent.click(button('Clear all'))
    await closeMenu()
    await expect(button('Subsystem: none')).toBeVisible()

    await userEvent.click(button('Clear filters'))
    await findRow('reply_cut_off')
    await expect(kindField()).toHaveValue('')
    await expectPressed('warn', true)
    await expect(button('Subsystem: all')).toBeVisible()
  },
}

/** With a Turn tag: `Clear other filters` shows only off the defaults, and keeps the tag. */
export const FiltersHideAllWithTurn: Story = {
  play: async () => {
    seed('warn', 'provider.reply_cut_off', { actionId: 'act_a1b2c3d4' })
    seed('error', 'retrieval.knn_error')
    await expectRows(['retrieval.knn_error', 'provider.reply_cut_off'])

    await arriveLogs('act_ffffff00')
    await expectText('No entries match your filters for Turn ffffff')
    await expect(button('Clear actionId')).toBeVisible()
    await expect(queryButton('Clear other filters')).toBeNull()
    await expect(queryButton('Clear filters')).toBeNull()

    await arriveLogs('act_a1b2c3d4')
    await expectRows(['provider.reply_cut_off'])
    await userEvent.type(kindField(), 'zzz')
    await expectText('No entries match your filters for Turn a1b2c3')
    await userEvent.click(button('Clear other filters'))
    await expectRows(['provider.reply_cut_off'])
    await expect(kindField()).toHaveValue('')
    await expect(screen.getByText('Turn: a1b2c3')).toBeVisible()

    // An arrival with no row to show leaves the user's filters as they are.
    await userEvent.click(button('warn'))
    await arriveLogs('act_a1b2c3d4')
    await expectText('No entries match your filters for Turn a1b2c3')
    await expectPressed('warn', false)

    await userEvent.type(kindField(), 'zzz')
    await userEvent.click(await findButton('Clear actionId'))
    await expectText(NO_MATCH)
    await expect(screen.queryByText('Turn: a1b2c3')).toBeNull()
    await expect(kindField()).toHaveValue('zzz')
    await userEvent.click(button('Clear filters'))
    await expectRows(['retrieval.knn_error', 'provider.reply_cut_off'])
  },
}

/** The Kind text hides the arrival's focus row: named, and `Clear Kind` keeps the focus to land on. */
export const FocusHiddenByKind: Story = {
  beforeEach: () => setDebugCapture(true),
  play: async () => {
    const ids = Array.from({ length: 40 }, (_, index) =>
      seed('error', 'retrieval.knn_error', { fields: { index }, actionId: 'act_f00d0001' }),
    )
    seed('warn', 'provider.reply_cut_off', { actionId: 'act_f00d0001' })
    await findRow('reply_cut_off')
    await userEvent.click(button('debug'))
    await userEvent.type(kindField(), 'provider')
    await expectRows(['provider.reply_cut_off'])

    await arriveLogs('act_f00d0001', ids[10])
    // Said even while another of the turn's entries matches.
    await expectText(FOCUS_HIDDEN)
    await expect(logRows()).toHaveLength(0)
    await expect(queryButton('Clear filters')).toBeNull()
    await expect(queryButton('Clear actionId')).toBeNull()
    await expect(slotNow().focusId).toBe(ids[10])

    await userEvent.click(button('Clear Kind'))
    await findRow('{"index":10}')
    await expectFocusDone()
    await expectAtTheTop('{"index":10}')
    await expect(within(logRow('{"index":10}')).getByText(/"index": 10/)).toBeVisible()
    await expect(kindField()).toHaveValue('')
    await expect(screen.getByText('Turn: f00d00')).toBeVisible()
    await expectPressed('debug', false)
  },
}

/** `Clear Kind` lands the arrival though filters changed since hide its entry too. */
export const ClearKindShowsAFocusOtherFiltersHide: Story = {
  beforeEach: () => setDebugCapture(true),
  play: async () => {
    const id = seed('error', 'retrieval.knn_error', {
      fields: { cause: 'unknown' },
      actionId: 'act_f00d0001',
    })
    seed('warn', 'provider.reply_cut_off', { actionId: 'act_f00d0001' })
    await expectRows(['provider.reply_cut_off', 'retrieval.knn_error'])
    await userEvent.type(kindField(), 'provider')
    await arriveLogs('act_f00d0001', id)
    await expectText(FOCUS_HIDDEN)
    await userEvent.click(button('error'))
    await userEvent.click(button('debug'))
    await openSubsystems('Subsystem: all')
    await userEvent.click(option('retrieval'))
    await userEvent.click(option('embedder'))
    await closeMenu()
    await expect(button('Subsystem: 11 of 13')).toBeVisible()

    await userEvent.click(button('Clear Kind'))
    await expectRows(['provider.reply_cut_off', 'retrieval.knn_error'])
    await expectFocusDone()
    await expect(within(logRow('knn_error')).getByText(/"cause": "unknown"/)).toBeVisible()
    // Its own values are back; what else the user hid stays hidden.
    await expectPressed('error', true)
    await expectPressed('debug', false)
    await expect(button('Subsystem: 12 of 13')).toBeVisible()
    await expect(screen.getByText('Turn: f00d00')).toBeVisible()
  },
}

/** Phone, no other row to show: the Sheet opens at `Clear Kind`, and a removed tag stays removed. */
export const PhoneClearKindOpensTheOnlyRowsSheet: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const id = seed('warn', 'provider.reply_cut_off', { actionId: 'act_9a9a9a01' })
    await findRow('reply_cut_off')
    await userEvent.type(kindField(), 'knn')
    await arriveLogs('act_9a9a9a01', id)
    await expectText('The Kind filter “knn” hides the entry you came to see.')
    await userEvent.click(button('warn'))
    await userEvent.click(button('Remove'))
    await expect(slotNow().actionId).toBeNull()

    await userEvent.click(button('Clear Kind'))
    await expectSheet()
    await expectFocusDone()
    await expect(slotNow().actionId).toBeNull()
  },
}

/** Typing in the Kind drops the focus, so the focus-hidden state gives way. */
export const TypingInKindDropsTheFocus: Story = {
  play: async () => {
    const id = seed('error', 'retrieval.knn_error', { actionId: 'act_f00d0001' })
    await findRow('knn_error')
    await userEvent.type(kindField(), 'provider')
    await arriveLogs('act_f00d0001', id)
    await expectText(FOCUS_HIDDEN)
    await userEvent.type(kindField(), 'x')
    await expectText('No entries match your filters for Turn f00d00')
    await expect(slotNow().focusId).toBeNull()
    // The row the arrival opened closes with it.
    await expect(slotNow().expandedId).toBeNull()
  },
}

/** An arrival adds its row's level and subsystem, leaves the Kind as typed; × keeps both. */
export const ArrivalNudgesLevelAndSubsystem: Story = {
  beforeEach: () => setDebugCapture(true),
  play: async () => {
    const id = seed('warn', 'provider.reply_cut_off', {
      fields: { cause: 'unknown' },
      actionId: 'act_0dd5ee01',
    })
    seed('error', 'app.other_run')
    await findRow('reply_cut_off')
    await userEvent.type(kindField(), 'reply')
    diagnosticsHubStore.setSlot('logs', (slot) => ({
      ...slot,
      levels: ['error'],
      subsystems: ['app'],
    }))
    await expectText(NO_MATCH)

    await arriveLogs('act_0dd5ee01', id)
    await expectRows(['provider.reply_cut_off'])
    await expect(within(logRow('reply_cut_off')).getByText(/"cause": "unknown"/)).toBeVisible()
    await expect(screen.getByText('Turn: 0dd5ee')).toBeVisible()
    const expectNudged = async () => {
      await expectPressed('warn', true)
      await expectPressed('error', true)
      await expectPressed('debug', false)
      await expect(button('Subsystem: 2 of 13')).toBeVisible()
      await expect(kindField()).toHaveValue('reply')
    }
    await expectNudged()

    await userEvent.click(button('Remove'))
    await waitFor(() => expect(screen.queryByText('Turn: 0dd5ee')).toBeNull(), WAIT)
    await expect(slotNow().actionId).toBeNull()
    await expectRows(['provider.reply_cut_off'])
    await expectNudged()
  },
}

/** Newest first; an arrival's focus far down is scrolled into view, expanded, then let go. */
export const ArrivalScrollsTheFocusRowIntoViewExpanded: Story = {
  play: async () => {
    const ids = Array.from({ length: 60 }, (_, index) =>
      seed('warn', 'pipeline.phase_timing', { fields: { index }, actionId: 'act_fa400001' }),
    )
    await findRow('{"index":59}')
    await expect(logRows()[0]).toHaveTextContent('{"index":59}')
    await expect(logRows().some((row) => row.textContent?.includes('{"index":0}'))).toBe(false)

    await arriveLogs('act_fa400001', ids[20])
    await expectFocusDone()
    await expectAtTheTop('{"index":20}')
    const row = logRow('{"index":20}')
    await expect(within(row).getByText(/"index": 20/)).toBeVisible()
    await expect(screen.getAllByText(/"index": \d/)).toHaveLength(1)
    await expect(within(row).getByRole('button', { name: 'Turn act_fa400001' })).toBeVisible()
  },
}

/** One row open at a time, kept in the slot with the filters: all there when the hub reopens. */
export const OneRowOpenKeptAcrossAReopen: Story = {
  render: () => <ReopenableHarness />,
  play: async () => {
    const first = seed('warn', 'provider.reply_cut_off', { fields: { cause: 'first' } })
    const second = seed('warn', 'provider.retry_scheduled', { fields: { cause: 'second' } })
    const open = (event: string, cause: string) =>
      expectShown(() => within(logRow(event)).getByText(new RegExp(`"cause": "${cause}"`)))
    await findRow('reply_cut_off')
    await userEvent.click(rowTrigger('reply_cut_off'))
    await open('reply_cut_off', 'first')
    await expect(slotNow().expandedId).toBe(first)
    await userEvent.click(rowTrigger('retry_scheduled'))
    await open('retry_scheduled', 'second')
    await expect(screen.getAllByText(/"cause": "/)).toHaveLength(1)
    await expect(slotNow().expandedId).toBe(second)
    await userEvent.type(kindField(), 'retry')
    await expectRows(['provider.retry_scheduled'])

    const before = logRow('retry_scheduled')
    fireEvent.click(button(REOPEN_HUB))
    await waitFor(() => expect(before.isConnected).toBe(false), WAIT)
    await open('retry_scheduled', 'second')
    await expect(kindField()).toHaveValue('retry')

    await userEvent.click(rowTrigger('retry_scheduled'))
    await waitFor(() => expect(screen.queryByText(/"cause": "/)).toBeNull(), WAIT)
    await expect(slotNow().expandedId).toBeNull()
  },
}

let serialisations = 0
/** Fields that count how often anything stringifies them. */
const COUNTED_FIELDS = {
  probe: {
    toJSON: () => {
      serialisations += 1
      return 'counted'
    },
  },
}

/** Rows get the buffer's own entries: a row's fields aren't serialised again on each append. */
export const AnAppendLeavesOtherRowsFieldsAlone: Story = {
  play: async () => {
    seed('warn', 'memory.count_probe', { fields: COUNTED_FIELDS })
    // The logger's console mirror serialises too: count from after it.
    serialisations = 0
    await findRow('count_probe')
    await expect(serialisations).toBe(1)

    for (const event of ['memory.one', 'memory.two', 'memory.three'] as const) {
      seed('warn', event)
      await findRow(event)
    }
    await expect(serialisations).toBe(1)
  },
}

/** Phone: a press opens the row's Sheet, never the slot's open row, and a reopen shows none. */
export const PhoneSheetStaysOutOfTheSlot: Story = {
  globals: PHONE,
  render: () => <ReopenableHarness />,
  play: async () => {
    await waitForTier('phone', WAIT)
    seed('warn', 'provider.reply_cut_off', { fields: { cause: 'unknown' } })
    await findRow('reply_cut_off')
    await userEvent.click(rowTrigger('reply_cut_off'))
    await expectSheet()
    await sheetAtRest()
    await expect(slotNow().expandedId).toBeNull()

    const before = logRow('reply_cut_off')
    fireEvent.click(screen.getByText(REOPEN_HUB))
    await waitFor(() => expect(before.isConnected).toBe(false), WAIT)
    await findRow('reply_cut_off')
    await pause(REST_MS)
    await expectNoDialog()
  },
}

/** Phone: an arrival's focus row opens its Sheet once; closed, a live update doesn't reopen it. */
export const PhoneFocusOpensItsSheetOnce: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const id = seed('warn', 'provider.reply_cut_off', { actionId: 'act_9a9a9a01' })
    await findRow('reply_cut_off')
    await arriveLogs('act_9a9a9a01', id)
    await expectSheet()
    await expectFocusDone()
    await expect(slotNow().expandedId).toBeNull()

    await userEvent.keyboard('{Escape}')
    await expectNoDialog()
    seed('warn', 'provider.retry_scheduled', { actionId: 'act_9a9a9a01' })
    await findRow('retry_scheduled')
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** Phone: a row that leaves the filtered list takes its Sheet with it, and returns without one. */
export const PhoneSheetEndsWithItsRow: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    seed('warn', 'provider.reply_cut_off')
    seed('error', 'retrieval.knn_error')
    await findRow('reply_cut_off')
    await userEvent.click(rowTrigger('reply_cut_off'))
    await expectSheet()
    await sheetAtRest()

    // The Sheet covers the filter row: the filter changes under it.
    diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, levels: ['error'] }))
    await expectNoDialog()
    await expectRows(['retrieval.knn_error'])
    await userEvent.click(await findButton('warn'))
    await expectRows(['retrieval.knn_error', 'provider.reply_cut_off'])
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** A Sheet closed by the window widening stays shut when it narrows; a press opens one again. */
export const PhoneSheetEndsWithTheTier: Story = {
  globals: PHONE,
  play: async () => {
    // Storybook's own page can't resize the window.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser === null) return
    const { innerWidth, innerHeight } = window
    try {
      await waitForTier('phone', WAIT)
      seed('warn', 'provider.reply_cut_off')
      await findRow('reply_cut_off')
      await userEvent.click(rowTrigger('reply_cut_off'))
      await expectSheet()
      await sheetAtRest()

      await browser.page.viewport(1200, innerHeight)
      await waitForTier('desktop', WAIT)
      await expectNoDialog()
      await expect(rowTrigger('reply_cut_off')).toHaveAttribute('aria-expanded', 'false')

      await browser.page.viewport(innerWidth, innerHeight)
      await waitForTier('phone', WAIT)
      await pause(REST_MS)
      await expect(screen.queryByRole('dialog')).toBeNull()
      await userEvent.click(rowTrigger('reply_cut_off'))
      await expectSheet()
    } finally {
      await browser.page.viewport(innerWidth, innerHeight)
    }
  },
}

/** Phone, under another screen: no Sheet and the focus is kept; focused again, it opens. */
export const CoveredHubOpensNoSheet: Story = {
  globals: PHONE,
  beforeEach: () => {
    coveredHub.reset(false)
  },
  render: () => (
    <NavigationContext.Provider value={coveredHub.value as never}>
      <Harness />
    </NavigationContext.Provider>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const id = seed('warn', 'provider.reply_cut_off', { actionId: 'act_c0c0c001' })
    await findRow('reply_cut_off')
    await arriveLogs('act_c0c0c001', id)
    await pause(800)
    await expect(screen.queryByRole('dialog')).toBeNull()
    await expect(slotNow().focusId).toBe(id)

    coveredHub.emit('focus')
    await expectSheet()
    await expectFocusDone()

    coveredHub.emit('blur')
    await expectNoDialog()
    coveredHub.emit('focus')
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** The badge counts the whole buffer, 0 included, and takes the worst level's tone. */
export const BadgeFollowsTheBuffer: Story = {
  render: () => <LogsBadge />,
  play: async () => {
    // Neither a filter nor a hidden row changes the count.
    diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, kind: 'zzz', levels: [] }))
    const badge = (label: string) => screen.findByRole('img', { name: label }, WAIT)
    await expect(await badge('0')).toHaveTextContent(/^0$/)
    seed('debug', 'pipeline.phase_timing')
    await expect(await badge('1')).toHaveTextContent(/^1$/)
    seed('warn', 'provider.reply_cut_off')
    await expect(await badge('2, warnings present')).toBeVisible()
    seed('error', 'retrieval.knn_error')
    await expect(await badge('3, errors present')).toBeVisible()
    seed('warn', 'provider.retry_scheduled')
    await expect(await badge('4, errors present')).toBeVisible()
    await waitFor(
      () => expect(diagnosticsHubStore.getHub().badgeLabels.logs).toBe('4, errors present'),
      WAIT,
    )
  },
}
