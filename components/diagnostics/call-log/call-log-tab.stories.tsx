import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  httpCallSink,
} from '@/lib/diagnostics'
import { appSettingsStore, diagnosticsHubStore, hydrateAppSettings } from '@/lib/stores'

import { CallLogBadge } from './call-log-badge'
import { CallLogTab } from './call-log-tab'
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
const CALL_ROW = 'diagnostics-call-row'
// Local time, so the clock text is a literal in every zone.
const T0 = new Date(2026, 11, 23, 14, 2, 17).getTime()
const REOPEN_HUB = 'Close and reopen the hub'

const WAITING = 'Waiting for response…'
const NO_MATCH = 'No calls match your filters'
const FOCUS_HIDDEN = 'The URL or body filter “anthropic” hides the call you came to see.'
const SHEET_TITLE = 'HTTP · GET · api.example.com · 14:02:17'
// Taller than the frame once expanded.
const TALL_BODY = JSON.stringify({
  messages: Array.from({ length: 40 }, (_, i) => ({ role: 'user', content: `Line ${i}` })),
})

const LOCAL_PROVIDER: ProviderInstance = {
  id: 'p1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:4321/v1',
  favoriteModelIds: [],
}

function Harness() {
  return (
    <View className="bg-bg-base" style={FRAME_STYLE}>
      <TierMark />
      <CallLogTab />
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

type BeginOptions = { actionId?: string; source?: string; requestBody?: string }

function beginCall(
  path: string,
  { actionId, source = 'provider:p1', requestBody }: BeginOptions = {},
): string {
  return atTime(T0, () =>
    httpCallSink.beginCall({
      method: requestBody === undefined ? 'GET' : 'POST',
      url: `https://api.example.com/v1/${path}`,
      requestHeaders: {},
      source,
      ...(actionId === undefined ? {} : { actionId }),
      ...(requestBody === undefined ? {} : { requestBody }),
    }),
  )
}

function completeCall(id: string, status: number): void {
  atTime(T0 + 1840, () => httpCallSink.completeCall(id, { status, responseHeaders: {} }))
}

/** `call-000` is the oldest: a padded path is no other's substring. */
function seedCalls(count: number, options: BeginOptions = {}): string[] {
  return Array.from({ length: count }, (_, i) =>
    beginCall(`call-${String(i).padStart(3, '0')}`, options),
  )
}

const arriveCalls = (actionId: string, focusEntryId?: string): Promise<void> =>
  diagnosticsHubStore.arrive({ tab: 'calls', actionId, focusEntryId }, HUB_STORY_DB)

const slotNow = () => diagnosticsHubStore.getHub().slots.calls
const callRows = (): HTMLElement[] => screen.queryAllByTestId(CALL_ROW)

function callRow(path: string): HTMLElement {
  const row = callRows().find((el) => el.textContent?.includes(path))
  if (row === undefined) throw new Error(`no call row showing ${path}`)
  return row
}

const findRow = (path: string) => waitFor(() => callRow(path), WAIT)
const rowTrigger = (path: string) =>
  within(callRow(path)).getByRole('button', { name: new RegExp(path) })
const rowTop = (path: string) => rowTrigger(path).getBoundingClientRect().top

/** From the URL column, which comes before an open row's own URL line. */
const shownPath = (row: HTMLElement) =>
  within(row)
    .getAllByText(/api\.example\.com\/v1\//)[0]
    ?.textContent?.split('/v1/')[1]

/** Exactly these rows, top to bottom. */
const expectRows = (paths: string[]) =>
  waitFor(() => expect(callRows().map(shownPath)).toEqual(paths), WAIT)

function listScroller(): HTMLElement {
  const track = screen.getByRole('list')
  if (track.parentElement === null) throw new Error('The list has no scroller')
  return track.parentElement
}

/** At the top of the view, scrolled there. */
const expectAtTheTop = (path: string) =>
  waitFor(() => {
    const row = callRow(path).getBoundingClientRect()
    expect(Math.abs(row.top - listScroller().getBoundingClientRect().top)).toBeLessThanOrEqual(1)
    expect(listScroller().scrollTop).toBeGreaterThan(0)
  }, WAIT)

const searchField = () => screen.getByPlaceholderText('Filter URL or body…')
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

async function openMenu(trigger: string, firstOption: string) {
  await userEvent.click(button(trigger))
  await expectShown(() => option(firstOption))
}

async function closeMenu() {
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull(), WAIT)
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/CallLogTab',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    resetAll()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    return resetAll
  },
}

export default meta
type Story = StoryObj<typeof Harness>

/** Master on, nothing captured: canon's sentence, no clearing button, the filter row above it. */
export const BufferEmpty: Story = {
  play: async () => {
    await expectText('No HTTP calls captured yet — trigger a turn or wait for a background call.')
    await expect(searchField()).toBeVisible()
    // No source yet, so none is filtered out.
    await expect(button('Source: all')).toBeVisible()
    await expect(button('Status: all')).toBeVisible()
    await expect(queryButton('Clear filters')).toBeNull()

    beginCall('call-001')
    await findRow('call-001')
    await expect(screen.queryByText(/No HTTP calls captured yet/)).toBeNull()
  },
}

/** The State chips in their tones, the Status dots in theirs, and the search's named scope. */
export const FilterRowTones: Story = {
  play: async () => {
    beginCall('call-001')
    await findRow('call-001')
    const states = screen.getByRole('group', { name: 'State' })
    await expect(within(states).getByText('State')).toBeVisible()
    await expect(
      within(states)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['in-flight', 'completed', 'failed'])
    await expect(button('in-flight')).toHaveClass('bg-fg-primary')
    await expect(button('completed')).toHaveClass('bg-success')
    await expect(button('failed')).toHaveClass('bg-danger')

    await userEvent.click(button('Search scope'))
    await expectText('Searches: URL · Request body')
    await userEvent.keyboard('{Escape}')

    await openMenu('Status: all', '1xx')
    const dots = {
      '1xx': 'bg-fg-muted',
      '2xx': 'bg-success',
      '3xx': 'bg-info',
      '4xx': 'bg-warning',
      '5xx': 'bg-danger',
    }
    for (const [bucket, dotClass] of Object.entries(dots)) {
      const dot = option(bucket).querySelector('.size-2')
      await expect(dot).toHaveClass(dotClass)
      await expect(dot?.getBoundingClientRect().width).toBe(8)
    }
  },
}

/** Each State chip and Status bucket hides its own calls, and either may end with none picked. */
export const StateAndStatusFilter: Story = {
  play: async () => {
    beginCall('call-waiting')
    completeCall(beginCall('call-ok'), 200)
    completeCall(beginCall('call-missing'), 404)
    await expectRows(['call-missing', 'call-ok', 'call-waiting'])

    await userEvent.click(button('completed'))
    await expectPressed('completed', false)
    await expectRows(['call-waiting'])
    await userEvent.click(button('completed'))
    await expectPressed('completed', true)
    await expectRows(['call-missing', 'call-ok', 'call-waiting'])

    await openMenu('Status: all', '4xx')
    await userEvent.click(option('4xx'))
    await expectRows(['call-ok', 'call-waiting'])
    await expect(screen.getByText('4 of 5')).toBeInTheDocument()
    await userEvent.click(button('Clear all'))
    // A call with no status yet passes whatever is picked.
    await expectRows(['call-waiting'])
    await userEvent.click(option('4xx'))
    await expectRows(['call-missing', 'call-waiting'])
    await closeMenu()

    for (const state of ['in-flight', 'completed', 'failed']) await userEvent.click(button(state))
    await expectText(NO_MATCH)
    for (const state of ['in-flight', 'completed', 'failed']) await expectPressed(state, false)
  },
}

/** Source names a provider the settings hold, keeps a removed one's raw id, and shows a new one. */
export const SourceNamesAndLaterSources: Story = {
  beforeEach: async () => {
    const result = await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers: [LOCAL_PROVIDER],
    }))
    if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
  },
  play: async () => {
    beginCall('call-local', { source: 'provider:p1' })
    beginCall('call-gone', { source: 'provider:removed' })
    await expectRows(['call-gone', 'call-local'])
    await openMenu('Source: all', 'provider:removed')
    await userEvent.click(option('Local'))
    await expectRows(['call-gone'])
    await closeMenu()

    beginCall('call-new-source', { source: 'provider:p2' })
    await expectRows(['call-new-source', 'call-gone'])
    await expect(button('Source: 2 of 3')).toBeVisible()
    await expect(slotNow().hiddenSources).toEqual(['provider:p1'])
  },
}

/** Picking among the sources present keeps one hidden that has left the buffer. */
export const AHiddenSourceThatLeftStaysHidden: Story = {
  play: async () => {
    beginCall('call-a', { source: 'provider:a' })
    beginCall('call-b', { source: 'provider:b' })
    await expectRows(['call-b', 'call-a'])
    await openMenu('Source: all', 'provider:a')
    await userEvent.click(option('provider:a'))
    await expectRows(['call-b'])
    await closeMenu()

    clearBuffers()
    beginCall('call-b2', { source: 'provider:b' })
    beginCall('call-c', { source: 'provider:c' })
    await expectRows(['call-c', 'call-b2'])
    await openMenu('Source: all', 'provider:c')
    await userEvent.click(option('provider:c'))
    await expectRows(['call-b2'])
    await userEvent.click(option('provider:c'))
    await expectRows(['call-c', 'call-b2'])

    beginCall('call-a2', { source: 'provider:a' })
    await waitFor(() => expect(option('provider:a')).toHaveAttribute('aria-checked', 'false'), WAIT)
    await expectRows(['call-c', 'call-b2'])
  },
}

/** Every filter off its default, then `Clear filters` puts search, State, Source and Status back. */
export const FiltersHideAllClearFilters: Story = {
  play: async () => {
    beginCall('call-001')
    await findRow('call-001')
    await userEvent.click(button('in-flight'))
    await expectText(NO_MATCH)
    await expect(queryButton('Clear actionId')).toBeNull()
    await expect(queryButton('Clear other filters')).toBeNull()
    await expect(searchField()).toBeVisible()
    await userEvent.type(searchField(), 'zzz')
    await openMenu('Source: all', 'provider:p1')
    await userEvent.click(button('Clear all'))
    await closeMenu()
    await openMenu('Status: all', '5xx')
    await userEvent.click(option('5xx'))
    await closeMenu()
    await expect(button('Source: none')).toBeVisible()
    await expect(button('Status: 4 of 5')).toBeVisible()

    await userEvent.click(button('Clear filters'))
    await findRow('call-001')
    await expect(searchField()).toHaveValue('')
    await expectPressed('in-flight', true)
    await expect(button('Source: all')).toBeVisible()
    await expect(button('Status: all')).toBeVisible()
  },
}

/** With a Turn tag: `Clear other filters` shows only off the defaults, and keeps the tag. */
export const FiltersHideAllWithTurn: Story = {
  play: async () => {
    beginCall('call-tagged', { actionId: 'act_a1b2c3d4' })
    beginCall('call-other')
    await expectRows(['call-other', 'call-tagged'])

    await arriveCalls('act_ffffff00')
    await expectText('No calls match your filters for Turn ffffff')
    await expect(button('Clear actionId')).toBeVisible()
    await expect(queryButton('Clear other filters')).toBeNull()
    await expect(queryButton('Clear filters')).toBeNull()

    await arriveCalls('act_a1b2c3d4')
    await expectRows(['call-tagged'])
    await userEvent.type(searchField(), 'zzz')
    await expectText('No calls match your filters for Turn a1b2c3')
    await userEvent.click(button('Clear other filters'))
    await expectRows(['call-tagged'])
    await expect(searchField()).toHaveValue('')
    await expect(screen.getByText('Turn: a1b2c3')).toBeVisible()

    await userEvent.type(searchField(), ' zzz ')
    await userEvent.click(await findButton('Clear actionId'))
    await expectText(NO_MATCH)
    await expect(screen.queryByText('Turn: a1b2c3')).toBeNull()
    await expect(searchField()).toHaveValue(' zzz ')
    await userEvent.click(button('Clear filters'))
    await expectRows(['call-other', 'call-tagged'])
  },
}

/** The search hides the arrival's focus row: named, and `Clear URL` keeps the focus to land on. */
export const FocusHiddenBySearch: Story = {
  play: async () => {
    const ids = seedCalls(40, { actionId: 'act_f00d0001' })
    beginCall('anthropic-call', { actionId: 'act_f00d0001' })
    await findRow('anthropic-call')
    await userEvent.click(button('failed'))
    await userEvent.type(searchField(), 'anthropic')
    await expectRows(['anthropic-call'])

    await arriveCalls('act_f00d0001', ids[10])
    // Said even while another of the turn's calls matches.
    await expectText(FOCUS_HIDDEN)
    await expect(callRows()).toHaveLength(0)
    await expect(queryButton('Clear filters')).toBeNull()
    await expect(queryButton('Clear actionId')).toBeNull()
    await expect(slotNow().focusId).toBe(ids[10])

    await userEvent.click(button('Clear URL'))
    await findRow('call-010')
    await expectFocusDone()
    await expectAtTheTop('call-010')
    await expect(within(callRow('call-010')).getByText(WAITING)).toBeVisible()
    await expect(searchField()).toHaveValue('')
    await expect(screen.getByText('Turn: f00d00')).toBeVisible()
    await expectPressed('failed', false)
  },
}

/** `Clear URL` lands the arrival though filters changed since hide its call too. */
export const ClearUrlShowsAFocusOtherFiltersHide: Story = {
  play: async () => {
    const id = beginCall('call-focus', { actionId: 'act_f00d0001' })
    completeCall(id, 200)
    beginCall('call-other', { actionId: 'act_f00d0001', source: 'provider:p2' })
    await expectRows(['call-other', 'call-focus'])
    await userEvent.type(searchField(), 'anthropic')
    await arriveCalls('act_f00d0001', id)
    await expectText(FOCUS_HIDDEN)
    await userEvent.click(button('completed'))
    await userEvent.click(button('failed'))
    await openMenu('Source: all', 'provider:p1')
    await userEvent.click(option('provider:p1'))
    await closeMenu()
    await openMenu('Status: all', '2xx')
    await userEvent.click(option('2xx'))
    await userEvent.click(option('5xx'))
    await closeMenu()
    await expect(button('Status: 3 of 5')).toBeVisible()

    await userEvent.click(button('Clear URL'))
    await expectRows(['call-other', 'call-focus'])
    await expectFocusDone()
    await expect(within(callRow('call-focus')).getByText(/"status": 200/)).toBeVisible()
    // Its own values are back; what else the user hid stays hidden.
    await expectPressed('completed', true)
    await expectPressed('failed', false)
    await expect(button('Source: all')).toBeVisible()
    await expect(button('Status: 4 of 5')).toBeVisible()
    await expect(screen.getByText('Turn: f00d00')).toBeVisible()
  },
}

/** Phone, no other row to show: the Sheet opens at `Clear URL`, and a removed tag stays removed. */
export const PhoneClearUrlOpensTheOnlyRowsSheet: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const id = beginCall('call-phone', { actionId: 'act_9a9a9a01' })
    await findRow('call-phone')
    await userEvent.type(searchField(), 'anthropic')
    await arriveCalls('act_9a9a9a01', id)
    await expectText(FOCUS_HIDDEN)
    await userEvent.click(button('in-flight'))
    await userEvent.click(button('Remove'))
    await expect(slotNow().actionId).toBeNull()

    await userEvent.click(button('Clear URL'))
    await expectSheet()
    await expectFocusDone()
    await expect(slotNow().actionId).toBeNull()
  },
}

/** Typing in the search drops the focus, so the focus-hidden state gives way. */
export const TypingInTheSearchDropsTheFocus: Story = {
  play: async () => {
    const id = beginCall('call-focus', { actionId: 'act_f00d0001' })
    await findRow('call-focus')
    await userEvent.type(searchField(), 'anthropic')
    await arriveCalls('act_f00d0001', id)
    await expectText(FOCUS_HIDDEN)
    await userEvent.type(searchField(), 'x')
    await expectText('No calls match your filters for Turn f00d00')
    await expect(slotNow().focusId).toBeNull()
    // The row the arrival opened closes with it.
    await expect(slotNow().expandedId).toBeNull()
  },
}

/** The Turn tag's × clears the tag alone: the values the arrival added stay. */
export const TurnTagClearKeepsTheNudges: Story = {
  play: async () => {
    const id = beginCall('call-nudged', { actionId: 'act_0dd5ee01' })
    beginCall('call-other')
    diagnosticsHubStore.setSlot('calls', (slot) => ({
      ...slot,
      states: ['completed'],
      hiddenSources: ['provider:p1'],
      buckets: ['5xx'],
    }))
    await expectText(NO_MATCH)

    await arriveCalls('act_0dd5ee01', id)
    await expectRows(['call-nudged'])
    await expect(screen.getByText('Turn: 0dd5ee')).toBeVisible()
    const expectNudged = async () => {
      await expectPressed('in-flight', true)
      await expectPressed('completed', true)
      await expectPressed('failed', false)
      await expect(button('Source: all')).toBeVisible()
      await expect(button('Status: 1 of 5')).toBeVisible()
    }
    await expectNudged()

    await userEvent.click(button('Remove'))
    await expectRows(['call-other', 'call-nudged'])
    await expect(screen.queryByText('Turn: 0dd5ee')).toBeNull()
    await expect(slotNow().actionId).toBeNull()
    await expectNudged()
  },
}

/** Newest first; an arrival's focus far down is scrolled into view, expanded, then let go. */
export const ArrivalScrollsTheFocusRowIntoViewExpanded: Story = {
  play: async () => {
    const ids = seedCalls(60, { actionId: 'act_fa400001' })
    await findRow('call-059')
    await expect(callRows()[0]).toHaveTextContent('call-059')
    await expect(callRows().some((row) => row.textContent?.includes('call-000'))).toBe(false)

    await arriveCalls('act_fa400001', ids[20])
    await expectFocusDone()
    await expectAtTheTop('call-020')
    await expect(within(callRow('call-020')).getByText(WAITING)).toBeVisible()
    await expect(screen.getAllByText(WAITING)).toHaveLength(1)
    await expect(
      within(callRow('call-020')).getByRole('button', { name: 'Turn act_fa400001' }),
    ).toBeVisible()
  },
}

/** One row open at a time, kept in the slot: still open when the hub is opened again. */
export const OneRowOpenKeptAcrossAReopen: Story = {
  render: () => <ReopenableHarness />,
  play: async () => {
    const first = beginCall('call-001')
    const second = beginCall('call-002')
    await findRow('call-001')
    await userEvent.click(rowTrigger('call-001'))
    await waitFor(() => expect(within(callRow('call-001')).getByText(WAITING)).toBeVisible(), WAIT)
    await expect(slotNow().expandedId).toBe(first)
    await userEvent.click(rowTrigger('call-002'))
    await waitFor(() => expect(within(callRow('call-002')).getByText(WAITING)).toBeVisible(), WAIT)
    await expect(screen.getAllByText(WAITING)).toHaveLength(1)
    await expect(slotNow().expandedId).toBe(second)

    const before = callRow('call-002')
    fireEvent.click(button(REOPEN_HUB))
    await waitFor(() => expect(before.isConnected).toBe(false), WAIT)
    await findRow('call-002')
    await expect(within(callRow('call-002')).getByText(WAITING)).toBeVisible()

    await userEvent.click(rowTrigger('call-002'))
    await waitFor(() => expect(screen.queryByText(WAITING)).toBeNull(), WAIT)
    await expect(slotNow().expandedId).toBeNull()
  },
}

/** A row open while its call is in flight keeps its element, open, and shows the response. */
export const AnOpenRowStaysOpenAsItsCallCompletes: Story = {
  play: async () => {
    const id = beginCall('call-live')
    await findRow('call-live')
    await userEvent.click(rowTrigger('call-live'))
    await waitFor(() => expect(within(callRow('call-live')).getByText(WAITING)).toBeVisible(), WAIT)
    const row = callRow('call-live')

    completeCall(id, 200)
    await expectShown(() => within(callRow('call-live')).getByText(/"status": 200/))
    await expect(callRow('call-live')).toBe(row)
    await expect(rowTrigger('call-live')).toHaveAttribute('aria-expanded', 'true')
    await expect(screen.queryByText(WAITING)).toBeNull()
  },
}

/** Web: a call landing on top while the list is scrolled down leaves the row in view in place. */
export const InsertAboveKeepsTheVisibleRow: Story = {
  play: async () => {
    seedCalls(60)
    await findRow('call-059')
    listScroller().scrollTop = 900
    await pause(REST_MS)
    const view = listScroller().getBoundingClientRect().top
    const anchor = callRows().find((row) => row.getBoundingClientRect().top >= view)
    if (anchor === undefined) throw new Error('no call row in view')
    const { top } = anchor.getBoundingClientRect()

    beginCall('call-new')
    await expect(getDiagnosticsSnapshot().httpCalls).toHaveLength(61)
    await waitFor(() => expect(listScroller().scrollTop).toBeGreaterThan(900), WAIT)
    await pause(REST_MS)
    await expect(anchor.isConnected).toBe(true)
    await expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1)
  },
}

/** Pressing the row after an open one with a body taller than the view holds the pressed row. */
export const OpeningTheNextRowPastATallBodyHoldsIt: Story = {
  play: async () => {
    const ids = seedCalls(60, { actionId: 'act_7a110001', requestBody: TALL_BODY })
    await findRow('call-059')
    await arriveCalls('act_7a110001', ids[30])
    await expectFocusDone()
    await waitFor(() => rowTrigger('call-029'), WAIT)
    await pause(REST_MS)
    const viewTop = listScroller().getBoundingClientRect().top
    await expect(callRow('call-030').offsetHeight).toBeGreaterThan(listScroller().clientHeight)
    listScroller().scrollTop += rowTop('call-029') - viewTop - 200
    await pause(REST_MS)
    await expect(rowTop('call-030')).toBeLessThan(viewTop)
    const pressedAt = rowTop('call-029')
    await expect(Math.abs(pressedAt - viewTop - 200)).toBeLessThanOrEqual(1)

    let furthest = 0
    let watching = true
    const sample = () => {
      if (!watching) return
      furthest = Math.max(furthest, Math.abs(rowTop('call-029') - pressedAt))
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
    await userEvent.click(rowTrigger('call-029'))
    await waitFor(
      () => expect(within(callRow('call-029')).getByText(WAITING)).toBeInTheDocument(),
      WAIT,
    )
    await expect(rowTrigger('call-030')).toHaveAttribute('aria-expanded', 'false')
    await pause(REST_MS)
    watching = false
    await expect(furthest).toBeLessThanOrEqual(1)
  },
}

/** Counts how often `text` is parsed until the release. */
function countParses(text: string) {
  const { parse } = JSON
  const counted = { times: 0, release: () => void (JSON.parse = parse) }
  JSON.parse = (source, reviver) => {
    if (source === text) counted.times += 1
    return parse(source, reviver)
  }
  return counted
}

/** Rows get the buffer's own call objects: a body is parsed once it opens, not on each append. */
export const ABodyIsParsedOnceAndOnlyWhenOpen: Story = {
  play: async () => {
    beginCall('call-big', { requestBody: TALL_BODY })
    const parses = countParses(TALL_BODY)
    try {
      await findRow('call-big')
      beginCall('call-001')
      await findRow('call-001')
      await expect(parses.times).toBe(0)

      await userEvent.click(rowTrigger('call-big'))
      await waitFor(
        () => expect(within(callRow('call-big')).getByText(WAITING)).toBeVisible(),
        WAIT,
      )
      for (const path of ['call-002', 'call-003', 'call-004']) {
        beginCall(path)
        await findRow(path)
      }
      await expect(parses.times).toBe(1)
    } finally {
      parses.release()
    }
  },
}

/** Phone: a press opens the row's Sheet, never the slot's open row, and a reopen shows none. */
export const PhoneSheetStaysOutOfTheSlot: Story = {
  globals: PHONE,
  render: () => <ReopenableHarness />,
  play: async () => {
    await waitForTier('phone', WAIT)
    beginCall('call-phone')
    await findRow('call-phone')
    await userEvent.click(rowTrigger('call-phone'))
    await expectSheet()
    await sheetAtRest()
    await expect(slotNow().expandedId).toBeNull()

    const before = callRow('call-phone')
    fireEvent.click(screen.getByText(REOPEN_HUB))
    await waitFor(() => expect(before.isConnected).toBe(false), WAIT)
    await findRow('call-phone')
    await pause(REST_MS)
    await expectNoDialog()
  },
}

/** Phone: an arrival's focus row opens its Sheet once; closed, a live update doesn't reopen it. */
export const PhoneFocusOpensItsSheetOnce: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const id = beginCall('call-phone', { actionId: 'act_9a9a9a01' })
    await findRow('call-phone')
    await arriveCalls('act_9a9a9a01', id)
    await expectSheet()
    await expectFocusDone()
    await expect(slotNow().expandedId).toBeNull()

    await userEvent.keyboard('{Escape}')
    await expectNoDialog()
    beginCall('call-later', { actionId: 'act_9a9a9a01' })
    await findRow('call-later')
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** Phone: a call that leaves the filtered list takes its Sheet with it, and returns without one. */
export const PhoneSheetEndsWithItsRow: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const id = beginCall('call-phone')
    beginCall('call-other')
    await findRow('call-phone')
    await userEvent.click(button('completed'))
    await userEvent.click(rowTrigger('call-phone'))
    await expectSheet()
    await sheetAtRest()

    completeCall(id, 200)
    await expectNoDialog()
    await expectRows(['call-other'])
    await userEvent.click(await findButton('completed'))
    await expectRows(['call-other', 'call-phone'])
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
      beginCall('call-phone')
      await findRow('call-phone')
      await userEvent.click(rowTrigger('call-phone'))
      await expectSheet()
      await sheetAtRest()

      await browser.page.viewport(1200, innerHeight)
      await waitForTier('desktop', WAIT)
      await expectNoDialog()
      await expect(rowTrigger('call-phone')).toHaveAttribute('aria-expanded', 'false')

      await browser.page.viewport(innerWidth, innerHeight)
      await waitForTier('phone', WAIT)
      await pause(REST_MS)
      await expect(screen.queryByRole('dialog')).toBeNull()
      await userEvent.click(rowTrigger('call-phone'))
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
    const id = beginCall('call-covered', { actionId: 'act_c0c0c001' })
    await findRow('call-covered')
    await arriveCalls('act_c0c0c001', id)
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

/** The badge counts the whole buffer, 0 included, and takes the worst outcome's tone. */
export const BadgeCountsTheBuffer: Story = {
  render: () => <CallLogBadge />,
  play: async () => {
    // Neither a filter nor a hidden row changes the count.
    diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, search: 'zzz', states: [] }))
    const badge = (label: string) => screen.findByRole('img', { name: label }, WAIT)
    await expect(await badge('0')).toHaveTextContent(/^0$/)
    completeCall(beginCall('call-ok'), 200)
    await expect(await badge('1')).toHaveTextContent(/^1$/)
    completeCall(beginCall('call-missing'), 404)
    await expect(await badge('2, warnings present')).toBeVisible()
    httpCallSink.failCall(beginCall('call-broken'), new TypeError('fetch failed'))
    await expect(await badge('3, errors present')).toBeVisible()
    await waitFor(
      () => expect(diagnosticsHubStore.getHub().badgeLabels.calls).toBe('3, errors present'),
      WAIT,
    )
  },
}
