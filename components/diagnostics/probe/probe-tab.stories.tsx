import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { configureDiagnosticsGate, getDiagnosticsSnapshot } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { t } from '@/lib/i18n'
import { pipelineEventBus } from '@/lib/pipeline'
import { __setFailedCaptureWrites, capturesChanged, type CaptureColumns } from '@/lib/probe'
import {
  diagnosticsHubStore,
  rehydrateStories,
  storiesStore,
  withCaptureOpen,
  withListShown,
} from '@/lib/stores'

import { CAPTURE_ROWS, captureRow, readableSummary } from './fixtures/capture-rows'
import { lightCaptureRow } from './fixtures/light-capture'
import { __setProbeReads, probeReads } from './reads'
import { __setDeltaLogReads } from '../delta-log/reads'
import { HubView } from '../hub-view'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import { storiesDb } from '../stories/stories-db'
import { stubNavigation } from '../stories/stub-navigation'
import {
  button,
  expectPressed,
  expectScrollsIntoView,
  expectShown,
  pause,
  PHONE,
  queryButton,
  resetHub,
  REST_MS,
  ShortWindow,
  WAIT,
} from '../stories/tab-plays'
import { installWrites } from '../stories/write-bridge'
import { HUB_TABS } from '../tabs'

const TABLET = { viewport: { value: 'tablet' } }
const FRAME_STYLE = { height: 720 } as const
const MINUTE_MS = 60_000
const LOADED_AT = Date.now()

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
    {
      id: 'br_fork',
      storyId: 'story_tower',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_1',
      createdAt: 2,
    },
  ],
}

/** The capture a turn's retrieval wrote for its user action: the higher the entry, the newer. */
function capture(entryNumber: number, over: Partial<CaptureColumns> = {}): CaptureColumns {
  return captureRow({
    id: `cap_${entryNumber}`,
    branchId: 'br_main',
    capturedAt: LOADED_AT - (100 - entryNumber) * MINUTE_MS,
    captureMode: 'light',
    failureReason: null,
    actionId: `act_run${entryNumber}`,
    targetEntryId: `entry_${entryNumber}`,
    storedSize: over.captureMode === 'deep' ? 5_700_000 : 15_000,
    summary: readableSummary({ entry_number: entryNumber }),
    ...over,
  })
}

const ENTRIES = [46, 44, 42] as const
const CAPTURES = ENTRIES.map((entryNumber) => capture(entryNumber))
const ON_THE_FORK = capture(46, { id: 'cap_fork', branchId: 'br_fork' })

/** `count` captures of 97.9 KB, twelve of them on main. */
const spread = (count: number): CaptureColumns[] =>
  Array.from({ length: count }, (_, index) =>
    capture(index + 1, { branchId: index < 12 ? 'br_main' : 'br_fork', storedSize: 97_900 }),
  )

/** A user action and the reply its run wrote after it. */
const turn = (entryNumber: number): TurnBoundary[] => [
  {
    entryId: `entry_${entryNumber}`,
    position: entryNumber,
    kind: 'user_action',
    createPosition: entryNumber * 10,
    createActionId: `act_run${entryNumber}`,
  },
  {
    entryId: `entry_${entryNumber + 1}`,
    position: entryNumber + 1,
    kind: 'ai_reply',
    createPosition: entryNumber * 10 + 1,
    createActionId: `act_run${entryNumber}`,
  },
]
const BOUNDARIES: Readonly<Record<string, readonly TurnBoundary[]>> = {
  br_main: ENTRIES.flatMap(turn),
  br_fork: [],
}

let probe = createProbeStoryReads(CAPTURES)

function installProbe(rows: readonly CaptureColumns[]): void {
  probe = createProbeStoryReads(rows)
  __setProbeReads(probe.reads)
}

/** As the writer and the deletes do it: the rows first, then the signal. */
function change(rows: readonly CaptureColumns[]): void {
  probe.setRows(rows)
  capturesChanged()
}

const setSwitch = (on: boolean) =>
  rehydrateStories(
    storiesDb([
      {
        id: 'story_tower',
        title: 'The Tower of Aria',
        currentBranchId: 'br_main',
        settings: { ...STORY_SETTINGS_DEFAULTS, probe_mode_active: on },
      },
    ]),
  )

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/ProbeTab',
  component: HubView,
  parameters: { layout: 'fullscreen' },
  args: { entries: HUB_TABS, enabled: true, onLeave: fn(), onOpenSettings: fn() },
  decorators: [
    (Story) => (
      <View>
        <TierMark />
        <View style={FRAME_STYLE}>
          <Story />
        </View>
      </View>
    ),
  ],
  beforeEach: async () => {
    resetHub()
    storiesStore.__reset()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    __setDeltaLogReads(createDeltaLogStoryReads([], {}, BOUNDARIES).reads)
    installProbe(CAPTURES)
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    await setSwitch(true)
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    return () => {
      resetHub()
      storiesStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof HubView>

const NONE_YET = 'No captures yet. The next turn in this story writes one.'
const NONE_PROBE_OFF =
  'The probe is off for this story, so its turns write no captures. Turn it on in Story Settings · Memory.'
const NONE_ON_BRANCH =
  'No captures on this branch. A fork starts with none; the branch it came from keeps its own.'
const NO_MATCH = 'No captures match this filter.'
/** Every empty state and both unreadable sentences: a failed read is none of them. */
const EMPTY_OR_DAMAGED = /No captures|The probe is off for this story|Unreadable/

const hub = () => diagnosticsHubStore.getHub()
const slotNow = () => hub().slots.probe
const title = () => screen.getByTestId('diagnostics-hub-title')
const body = () => screen.getByTestId('diagnostics-hub-body')
const expectTitle = (text: string | RegExp) =>
  waitFor(() => expect(title()).toHaveTextContent(text), WAIT)
const expectBody = (text: string | RegExp) =>
  waitFor(() => expect(body()).toHaveTextContent(text), WAIT)
const logKinds = () => getDiagnosticsSnapshot().logEntries.map((entry) => entry.kind)
const settingsLinks = () => screen.queryAllByRole('link', { name: 'Story Settings · Memory' })
const sortTrigger = () => screen.getByRole('button', { name: /^Sort: / })
const probeTab = (count: number) =>
  screen.findByRole('tab', { name: new RegExp(`^Memory probe\\s+${count}$`) }, WAIT)

/** The readable cards on screen, top to bottom: each is one button named by its entry. */
const cards = () => screen.queryAllByRole('button', { name: /^entry #\d+/ })
const entryOf = (card: HTMLElement) =>
  /^entry #\d+/.exec(card.getAttribute('aria-label') ?? '')?.[0]
const cardOf = (entryNumber: number) =>
  screen.getByRole('button', { name: new RegExp(`^entry #${entryNumber}\\b`) })
const expectCards = (entries: readonly number[]) =>
  waitFor(
    () => expect(cards().map(entryOf)).toEqual(entries.map((entry) => `entry #${entry}`)),
    WAIT,
  )

async function expectFilterRow(shown: boolean): Promise<void> {
  await waitFor(() => {
    expect(queryButton('All') !== null).toBe(shown)
    expect(queryButton('Clear all captures') !== null).toBe(shown)
  }, WAIT)
}

const at = (tier: Tier, walk: () => Promise<void>) => async (): Promise<void> => {
  await waitForTier(tier, WAIT)
  await walk()
}

async function walkStatusForms(): Promise<void> {
  change(spread(47))
  await expectBody('Probe on · 47 of 100 captures · 12 on this branch · 4.6 MB')
  await expect(body()).not.toHaveTextContent('each new capture replaces the oldest')
  await expect(settingsLinks()).toHaveLength(0)

  change(spread(100))
  await expectBody(
    'Probe on · 100 of 100 captures · 12 on this branch · 9.8 MB · each new capture replaces the oldest',
  )

  change([])
  await expectBody('Probe on · 0 of 100 captures')
  await expect(body()).not.toHaveTextContent('on this branch')

  await setSwitch(false)
  change(spread(47))
  await expectBody('Probe off for this story · 47 captures kept · 12 on this branch · 4.6 MB')
  await expect(settingsLinks()).toHaveLength(1)

  change([])
  await expectBody(NONE_PROBE_OFF)
  await expectBody('Probe off for this story')
  await expect(body()).not.toHaveTextContent('kept')
  // The status line's link and the empty state's.
  await expect(settingsLinks()).toHaveLength(2)
}

/** Each form of the status line, over one mounted hub. */
export const DesktopStatusForms: Story = { play: at('desktop', walkStatusForms) }
export const TabletStatusForms: Story = { globals: TABLET, play: at('tablet', walkStatusForms) }
export const PhoneStatusForms: Story = { globals: PHONE, play: at('phone', walkStatusForms) }

async function walkEmptyStates(): Promise<void> {
  change([])
  await expectBody(NONE_YET)
  await expectFilterRow(false)

  await setSwitch(false)
  await expectBody(NONE_PROBE_OFF)
  await expectFilterRow(false)

  change([ON_THE_FORK])
  await expectBody(NONE_ON_BRANCH)
  await expectFilterRow(true)

  change(CAPTURES)
  await expectShown(() => cardOf(46))
  await userEvent.click(button('Failed'))
  await expectBody(NO_MATCH)
  await expectFilterRow(true)
  await userEvent.click(button('All'))
  await expectCards(ENTRIES)
}

/** The four empty states: the filter row stays on the last two, the way back from them. */
export const DesktopEmptyStates: Story = { play: at('desktop', walkEmptyStates) }
export const TabletEmptyStates: Story = { globals: TABLET, play: at('tablet', walkEmptyStates) }
export const PhoneEmptyStates: Story = { globals: PHONE, play: at('phone', walkEmptyStates) }

async function walkFailedWrites(): Promise<void> {
  await expectShown(() => cardOf(46))
  __setFailedCaptureWrites('story_tower', 3)
  await expectBody("The last 3 captures couldn't be saved. The Logs tab has the errors.")
  const logsLink = () => screen.getByRole('link', { name: 'Logs' })
  await expect(logsLink().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    cardOf(46).getBoundingClientRect().top,
  )

  change([])
  await expectBody(NONE_YET)
  await expect(logsLink()).toBeVisible()

  __setFailedCaptureWrites('story_tower', 1)
  await expectBody("The last capture couldn't be saved. The Logs tab has the errors.")
  await userEvent.click(logsLink())
  await waitFor(() => expect(hub().activeTab).toBe('logs'), WAIT)
}

/** The failed-write line over the cards and over an empty list; its link opens the Logs tab. */
export const DesktopFailedWrites: Story = { play: at('desktop', walkFailedWrites) }
export const TabletFailedWrites: Story = { globals: TABLET, play: at('tablet', walkFailedWrites) }
export const PhoneFailedWrites: Story = { globals: PHONE, play: at('phone', walkFailedWrites) }

async function cancel(dialog: HTMLElement): Promise<void> {
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
}

async function askToClear(): Promise<void> {
  await expectCards(ENTRIES)
  // One on the fork, so the story's numbers aren't the branch's.
  change([...CAPTURES, ON_THE_FORK])
  await expectBody('4 of 100 captures')
  await waitFor(() => expect(button('Clear all captures')).toBeEnabled(), WAIT)
  await userEvent.click(button('Clear all captures'))
  const dialog = await screen.findByRole('alertdialog', {}, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  await expect(dialog).toHaveTextContent('Delete all captures for this story?')
  await expect(dialog).toHaveTextContent(/\b4 captures\b/)
  await expect(dialog).toHaveTextContent('60 KB')
  await expect(dialog).toHaveTextContent('The probe stays on')
  await cancel(dialog)

  await setSwitch(false)
  await expectBody('Probe off for this story')
  await userEvent.click(button('Clear all captures'))
  const whileOff = await screen.findByRole('alertdialog', {}, WAIT)
  await expect(whileOff).toHaveTextContent('Covers every branch of the story')
  await expect(whileOff).not.toHaveTextContent('The probe stays on')
  await cancel(whileOff)
  // The database has no bridge here: a clear that ran would have logged its failure.
  await expect(logKinds()).not.toContain('app.probe_captures_clear_failed')
  await expectCards(ENTRIES)
}

/** `Clear all captures` names what it would delete, and `Cancel` deletes nothing. */
export const DesktopClearConfirm: Story = { play: at('desktop', askToClear) }
export const TabletClearConfirm: Story = { globals: TABLET, play: at('tablet', askToClear) }
export const PhoneClearConfirm: Story = { globals: PHONE, play: at('phone', askToClear) }

/** Phone: the picker leads the stacked filter row, the one way off a branch with no captures. */
export const PhoneBranchPickerLeavesAnEmptyBranch: Story = {
  globals: PHONE,
  beforeEach: () => diagnosticsHubStore.pickBranch('br_fork'),
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectBody(NONE_ON_BRANCH)
    const chips = button('All').getBoundingClientRect()
    await expect(button('Branch').getBoundingClientRect().bottom).toBeLessThanOrEqual(chips.top)
    await expect(sortTrigger().getBoundingClientRect().bottom).toBeLessThanOrEqual(chips.top)

    await userEvent.click(button('Branch'))
    await userEvent.click(await screen.findByRole('option', { name: 'main' }, WAIT))
    await expectCards(ENTRIES)
    await expect(hub().selection).toMatchObject({ status: 'ready', branchId: 'br_main' })
  },
}

/** The filter and the sort drive the list, and the badge counts what the filter hides. */
export const TheFilterAndTheSortDriveTheList: Story = {
  beforeEach: () =>
    installProbe([
      capture(46, { storedSize: 10_000 }),
      capture(44, { captureMode: 'deep' }),
      capture(42, { storedSize: 20_000 }),
    ]),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectCards([46, 44, 42])
    // A press that changes nothing leaves the slot it found.
    const untouched = slotNow()
    await userEvent.click(button('All'))
    await expect(slotNow()).toBe(untouched)

    await userEvent.click(sortTrigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Size' }, WAIT))
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull(), WAIT)
    await expectCards([44, 42, 46])

    await userEvent.click(button('Deep'))
    await expectPressed('Deep', true)
    await expectCards([44])
    await expect(slotNow()).toMatchObject({ filter: 'deep', sort: 'size' })
    await expect(await probeTab(3)).toBeVisible()
  },
}

/** A capture written while the tab shows adds its card and its count, with no press. */
export const ANewCaptureShowsByItself: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectCards(ENTRIES)
    await expect(await probeTab(3)).toBeVisible()

    probe.addRow(capture(48, { capturedAt: Date.now() }))
    capturesChanged()
    await expectCards([48, ...ENTRIES])
    await expect(await probeTab(4)).toBeVisible()
  },
}

const navigation = stubNavigation(true)

/** Under another screen the list and the badge read nothing; both catch up as the hub shows. */
export const ACoveredHubRestsAndCatchesUp: Story = {
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={navigation.value as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  beforeEach: () => navigation.reset(true),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectCards(ENTRIES)
    await expect(await probeTab(3)).toBeVisible()

    navigation.emit('blur')
    // The readers unsubscribe in an effect, after the blur has rendered.
    await pause(REST_MS)
    const before = { ...probe.calls }
    probe.addRow(capture(48, { capturedAt: Date.now() }))
    capturesChanged()
    await pause(REST_MS)
    await expect({ ...probe.calls }).toEqual(before)
    await expect(cards()).toHaveLength(3)

    // As the hub's route does on focus.
    navigation.emit('focus')
    diagnosticsHubStore.bumpFocusTick()
    await expectCards([48, ...ENTRIES])
    await expect(await probeTab(4)).toBeVisible()
  },
}

async function expectTheFailedState(): Promise<void> {
  await expectBody(t('diagnostics:probe.list.failed'))
  await expect(button('Retry')).toBeVisible()
  await expect(body()).not.toHaveTextContent(EMPTY_OR_DAMAGED)
}

/** Criterion 18: the list's first read fails. It says so, and never that there are no captures. */
export const TheListsFirstReadFails: Story = {
  beforeEach: () => probe.setFailing('list', true),
  play: async () => {
    await expectTheFailedState()
    await expect(cards()).toHaveLength(0)

    probe.setFailing('list', false)
    await userEvent.click(button('Retry'))
    await expectCards(ENTRIES)
    await expect(queryButton('Retry')).toBeNull()
    await expectFocusRound(() => screen.getByTestId('diagnostics-capture-list'))
  },
}

/** A window too short for the failed state scrolls to its `Retry`. */
export const TheFailedListScrollsInAShortWindow: Story = {
  decorators: [
    (Story) => (
      <ShortWindow height={300}>
        <Story />
      </ShortWindow>
    ),
  ],
  beforeEach: () => probe.setFailing('list', true),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const retry = await screen.findByRole('button', { name: 'Retry' }, WAIT)
    await expectScrollsIntoView(retry)

    probe.setFailing('list', false)
    await userEvent.click(retry)
    await expectShown(() => cardOf(46))
  },
}

/** Criterion 18: only the totals tell the empty states apart, so an empty branch waits on them. */
export const TheTotalsFirstReadFailsOverAnEmptyBranch: Story = {
  beforeEach: () => {
    installProbe([ON_THE_FORK])
    probe.setFailing('totals', true)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectTheFailedState()
    await expect(screen.getByRole('tab', { name: 'Memory probe' })).toBeVisible()

    probe.setFailing('totals', false)
    await userEvent.click(button('Retry'))
    await expectBody(NONE_ON_BRANCH)
    await expect(await probeTab(0)).toBeVisible()
    await expect(queryButton('Retry')).toBeNull()
  },
}

/** Criterion 18: a refresh of the list that fails keeps the cards, and the next one reads again. */
export const AFailedRefreshKeepsTheCards: Story = {
  play: async () => {
    await expectCards(ENTRIES)
    probe.setFailing('list', true)
    probe.addRow(capture(48, { capturedAt: Date.now() }))
    capturesChanged()
    await waitFor(() => expect(logKinds()).toContain('app.probe_list_failed'), WAIT)
    await expectCards(ENTRIES)
    await expect(queryButton('Retry')).toBeNull()
    await expect(body()).not.toHaveTextContent(EMPTY_OR_DAMAGED)

    probe.setFailing('list', false)
    capturesChanged()
    await expectCards([48, ...ENTRIES])
  },
}

/** Criterion 18: over cards, totals that never landed cost the counts and `Clear all captures`. */
export const TotalsThatNeverLandedCostTheCounts: Story = {
  beforeEach: () => probe.setFailing('totals', true),
  play: async () => {
    await expectCards(ENTRIES)
    await waitFor(() => expect(logKinds()).toContain('app.probe_totals_failed'), WAIT)
    await expectBody('Probe on')
    await expect(body()).not.toHaveTextContent('of 100 captures')
    await expect(body()).not.toHaveTextContent('on this branch')
    await expect(button('Clear all captures')).toBeDisabled()
    await expect(queryButton('Retry')).toBeNull()

    probe.setFailing('totals', false)
    capturesChanged()
    await expectBody('Probe on · 3 of 100 captures · 3 on this branch · 45 KB')
    await waitFor(() => expect(button('Clear all captures')).toBeEnabled(), WAIT)
  },
}

/** Deep, so a chip other than `All` keeps them all. */
const MANY = Array.from({ length: 40 }, (_, index) =>
  capture(2 * (index + 1), { captureMode: 'deep' }),
)

function installManyWithTheirPayloads(): void {
  installProbe(MANY)
  for (const { id, branchId, capturedAt, actionId, targetEntryId } of MANY) {
    probe.setCapture(id, lightCaptureRow({ id, branchId, capturedAt, actionId, targetEntryId }))
  }
}

/** The nearest box around the cards that scrolls. */
function scroller(): HTMLElement {
  for (let el = cards()[0]?.parentElement; el != null; el = el.parentElement) {
    const scrolls = /auto|scroll/.test(getComputedStyle(el).overflowY)
    if (scrolls && el.scrollHeight > el.clientHeight) return el
  }
  throw new Error('The cards have no scroller')
}

/** Whole on screen, so the press's focus scrolls nothing. */
function cardInView(): HTMLElement {
  const view = scroller().getBoundingClientRect()
  const card = cards().find((el) => {
    const box = el.getBoundingClientRect()
    return box.top >= view.top && box.bottom <= view.bottom
  })
  if (card === undefined) throw new Error('No card is whole on screen')
  return card
}

/** `text` alone in its element, on screen: the hidden list keeps its own. */
const shownTexts = (text: string) =>
  within(body())
    .queryAllByText(text)
    .filter((el) => el.checkVisibility({ visibilityProperty: true }))

async function openACardAndComeBack(): Promise<void> {
  await expectShown(() => cardOf(80))
  await userEvent.click(button('Deep'))
  await expectPressed('Deep', true)
  diagnosticsHubStore.setSlot('probe', (slot) => ({ ...slot, sort: 'size' }))
  await expect(cards()).toHaveLength(40)
  scroller().scrollTop = 600
  await waitFor(() => expect(scroller().scrollTop).toBe(600), WAIT)

  const card = cardInView()
  const entry = entryOf(card)!
  await userEvent.click(card)
  await expectTitle(`Diagnostics · ${entry}`)
  // Hidden behind the capture, out of the accessibility tree too.
  await waitFor(() => expect(cards()).toHaveLength(0), WAIT)
  await waitFor(() => expect(shownTexts(entry)).toHaveLength(1), WAIT)
  await expect(button('Delete')).toBeVisible()

  await userEvent.click(button('Back'))
  await expectTitle(/^Diagnostics$/)
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  await waitFor(() => expect(scroller().scrollTop).toBe(600), WAIT)
  await expectPressed('Deep', true)
  await expect(slotNow()).toMatchObject({ open: null, filter: 'deep', sort: 'size' })
}

/** A card opens its capture in place of the list; Back finds the list as it was left. */
export const DesktopACardOpensAndBackReturns: Story = {
  beforeEach: installManyWithTheirPayloads,
  play: at('desktop', openACardAndComeBack),
}
export const PhoneACardOpensAndBackReturns: Story = {
  globals: PHONE,
  beforeEach: installManyWithTheirPayloads,
  play: at('phone', openACardAndComeBack),
}

/** Opens a card of the list as it stands, writes behind it, and comes Back. */
async function writeBehindACapture(rows: readonly CaptureColumns[]): Promise<void> {
  const card = cardInView()
  await userEvent.click(card)
  await expectTitle(`Diagnostics · ${entryOf(card)}`)
  await waitFor(() => expect(cards()).toHaveLength(0), WAIT)
  for (const name of ['All', 'Failed', 'Deep', 'Clear all captures']) {
    await expect(queryButton(name)).toBeNull()
  }
  // The hidden list takes no room from the capture.
  const { top, bottom } = screen.getByTestId('diagnostics-opened-capture').getBoundingClientRect()
  await expect(top).toBe(body().getBoundingClientRect().top)
  await expect(bottom).toBe(body().getBoundingClientRect().bottom)

  change(rows)
  // No role or name finds a card there.
  const hidden = screen.getByTestId('diagnostics-capture-list').querySelector('[role="list"]')
  await waitFor(() => expect(hidden?.childElementCount).toBe(rows.length), WAIT)
  await pause(REST_MS)
  await expect(cards()).toHaveLength(0)

  await userEvent.click(button('Back'))
  await expectTitle(/^Diagnostics$/)
  await waitFor(() => expect(cards()).toHaveLength(rows.length), WAIT)
}

async function writeBehindEachPlace(): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  let rows = [...MANY, capture(82)]
  await writeBehindACapture(rows)
  await expect(cardInView()).toBe(cardOf(82))

  const topInView = (card: HTMLElement) =>
    card.getBoundingClientRect().top - scroller().getBoundingClientRect().top
  // Down the list, then at its end.
  for (const [scrollTop, entryNumber] of [
    [600, 84],
    [scroller().scrollHeight, 86],
  ] as const) {
    scroller().scrollTop = scrollTop
    await pause(REST_MS)
    const card = cardInView()
    const top = topInView(card)
    rows = [...rows, capture(entryNumber)]
    await writeBehindACapture(rows)
    await expect(cardInView()).toBe(card)
    await expect(Math.abs(topInView(card) - top)).toBeLessThanOrEqual(1)
  }
}

/** A capture written behind an opened one moves nothing in view, and shows on a list at its top. */
export const DesktopAWriteBehindACaptureKeepsTheListsPlace: Story = {
  beforeEach: installManyWithTheirPayloads,
  play: at('desktop', writeBehindEachPlace),
}
export const PhoneAWriteBehindACaptureKeepsTheListsPlace: Story = {
  globals: PHONE,
  beforeEach: installManyWithTheirPayloads,
  play: at('phone', writeBehindEachPlace),
}

const FIRST_TAKE = capture(44, { id: 'cap_first_take', actionId: 'act_first_take' })
const TAG = 'Not in the story now'

let releaseTheFork = (): void => {}

/** Two takes of one action: the first is tagged, and only once every branch has been read. */
export const TheTakeNoBranchHoldsIsTagged: Story = {
  beforeEach: () => {
    installProbe([capture(46), capture(44, { capturedAt: LOADED_AT - MINUTE_MS }), FIRST_TAKE])
    const { reads } = createDeltaLogStoryReads([], {}, BOUNDARIES)
    const held = Promise.withResolvers<void>()
    releaseTheFork = held.resolve
    __setDeltaLogReads({
      ...reads,
      turnBoundaries: async (branchId) => {
        if (branchId === 'br_fork') await held.promise
        return reads.turnBoundaries(branchId)
      },
    })
  },
  play: async () => {
    await expectCards([44, 46, 44])
    const tagged = () => cards().map((card) => card.getAttribute('aria-label')?.includes(TAG))
    await pause(REST_MS)
    await expect(tagged()).toEqual([false, false, false])

    releaseTheFork()
    await waitFor(() => expect(tagged()).toEqual([false, false, true]), WAIT)
  },
}

/** What a refresh reads: a play takes a reply out of it, as a reversal does. */
const standing: Record<string, readonly TurnBoundary[]> = {}

/** With no press: the tab reads again as a run ends, though no delta event came with it. */
export const TheTagFollowsARunsEnd: Story = {
  beforeEach: () => {
    Object.assign(standing, BOUNDARIES)
    __setDeltaLogReads(createDeltaLogStoryReads([], {}, standing).reads)
    installProbe([capture(46), FIRST_TAKE])
  },
  play: async () => {
    const tagged = expect.stringContaining(TAG)
    await expectCards([46, 44])
    // The first take is tagged only once every branch's read has landed: entry #46's stands in them.
    await waitFor(() => expect(cardOf(44)).toHaveAttribute('aria-label', tagged), WAIT)
    await expect(cardOf(46)).not.toHaveAttribute('aria-label', tagged)

    standing.br_main = BOUNDARIES.br_main.filter((row) => row.entryId !== 'entry_47')
    pipelineEventBus.emit({
      type: 'run_complete',
      runId: 'run_46',
      kind: 'per-turn',
      actionId: 'act_run46',
      beforeTurn: false,
      outcome: 'failed',
    })
    await waitFor(() => expect(cardOf(46)).toHaveAttribute('aria-label', tagged), WAIT)
  },
}

const DAMAGED: CaptureColumns = {
  ...CAPTURE_ROWS.damagedSummary,
  id: 'cap_damaged',
  branchId: 'br_main',
  capturedAt: LOADED_AT,
}

let releaseTheForksList = (): void => {}

/** The confirm on an unreadable card ends with its capture and with its branch, for good. */
export const TheDeleteConfirmGoesWithItsCapture: Story = {
  beforeEach: () => {
    installProbe([DAMAGED, ...CAPTURES])
    const held = Promise.withResolvers<void>()
    releaseTheForksList = held.resolve
    __setProbeReads({
      ...probe.reads,
      list: async (branchId) => {
        if (branchId === 'br_fork') await held.promise
        return probe.reads.list(branchId)
      },
    })
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const ask = async () => {
      await expectBody('Unreadable: this capture is damaged')
      const remove = screen.getByRole('button', { name: /^Delete, / })
      const time = remove.getAttribute('aria-label')!.slice('Delete, '.length)
      await userEvent.click(remove)
      const dialog = await screen.findByRole('alertdialog', {}, WAIT)
      await expect(dialog).toHaveTextContent('Delete this capture?')
      await expect(dialog).toHaveTextContent(`Removes the capture from ${time}.`)
    }
    const expectShut = () =>
      waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)

    await ask()
    change(CAPTURES)
    await expectShut()
    change([DAMAGED, ...CAPTURES])
    await expectBody('Unreadable: this capture is damaged')
    await pause(REST_MS)
    await expectShut()

    await ask()
    diagnosticsHubStore.pickBranch('br_fork')
    // With the branch, not with its list: that hasn't landed yet.
    await expectShut()
    releaseTheForksList()
    await expectBody(NONE_ON_BRANCH)
    diagnosticsHubStore.pickBranch('br_main')
    await expectBody('Unreadable: this capture is damaged')
    await pause(REST_MS)
    await expectShut()
  },
}

/** Calls `see` after each change of the body, before React can take up a render it put off. */
function onEachDraw(see: () => void): () => void {
  const observer = new MutationObserver(see)
  observer.observe(body(), { childList: true, subtree: true })
  return () => observer.disconnect()
}

const fromTheEnd = () => {
  const { scrollHeight, clientHeight, scrollTop } = scroller()
  return scrollHeight - clientHeight - scrollTop
}

async function changeUnderAScrolledList(): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  scroller().scrollTop = scroller().scrollHeight
  await waitFor(() => expect(fromTheEnd()).toBeLessThanOrEqual(1), WAIT)

  const newer = capture(82, { captureMode: 'deep' })
  let fewest = 40
  const stop = onEachDraw(() => (fewest = Math.min(fewest, cards().length)))
  const landsAs = async (rows: readonly CaptureColumns[]) => {
    const reads = probe.calls.list
    change(rows)
    await waitFor(() => expect(probe.calls.list).toBe(reads + 1), WAIT)
    await waitFor(() => expect(cards()).toHaveLength(rows.length), WAIT)
    await pause(REST_MS)
    await expect(fromTheEnd()).toBeLessThanOrEqual(1)
    const last = cardOf(2).getBoundingClientRect()
    const view = scroller().getBoundingClientRect()
    await expect(last.top).toBeGreaterThanOrEqual(view.top)
    await expect(last.bottom).toBeLessThanOrEqual(view.bottom + 1)
  }
  await landsAs([...MANY, newer])
  await landsAs([...MANY.slice(0, 20), ...MANY.slice(21), newer])
  await landsAs([...MANY.slice(0, 20), ...MANY.slice(21), newer])
  stop()
  await expect(fewest).toBeGreaterThanOrEqual(40)
}

/** A capture written, one gone and a plain refresh leave a list scrolled to its end there. */
export const DesktopDataChangesKeepTheScrolledList: Story = {
  beforeEach: () => installProbe(MANY),
  play: at('desktop', changeUnderAScrolledList),
}
export const PhoneDataChangesKeepTheScrolledList: Story = {
  globals: PHONE,
  beforeEach: () => installProbe(MANY),
  play: at('phone', changeUnderAScrolledList),
}

async function readTheListsPlaces(): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  const items = within(within(scroller()).getByRole('list')).getAllByRole('listitem')
  await expect(
    items.map((item) => [
      entryOf(within(item).getByRole('button')),
      item.getAttribute('aria-posinset'),
      item.getAttribute('aria-setsize'),
    ]),
  ).toEqual(cards().map((card, index) => [entryOf(card), `${index + 1}`, '40']))

  const [first, second] = cards().map((card) => card.parentElement!.getBoundingClientRect())
  await expect(second!.top - first!.bottom).toBeCloseTo(8, 0)
  await expect(first!.left - scroller().getBoundingClientRect().left).toBeCloseTo(12, 0)
}

/** The cards are one list, and each says its place in it. */
export const DesktopTheCardsAreAListThatSaysNOfM: Story = {
  beforeEach: () => installProbe(MANY),
  play: at('desktop', readTheListsPlaces),
}
export const PhoneTheCardsAreAListThatSaysNOfM: Story = {
  globals: PHONE,
  beforeEach: () => installProbe(MANY),
  play: at('phone', readTheListsPlaces),
}

const HALF_FAILED = MANY.map((row, index) =>
  index % 2 === 0 ? row : { ...row, failureReason: 'unexpected' as const },
)

async function pressControlsOfAScrolledList(): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  const scrollDown = async () => {
    scroller().scrollTop = 600
    await waitFor(() => expect(scroller().scrollTop).toBe(600), WAIT)
  }
  const startsAnew = async (press: () => Promise<void>, count: number) => {
    await scrollDown()
    await press()
    await waitFor(() => expect(cards()).toHaveLength(count), WAIT)
    await pause(REST_MS)
    await expect(scroller().scrollTop).toBe(0)
  }
  await startsAnew(() => userEvent.click(button('Failed')), 20)
  await startsAnew(() => userEvent.click(button('All')), 40)
  await startsAnew(async () => {
    await userEvent.click(sortTrigger())
    await userEvent.click(await screen.findByRole('option', { name: 'Tokens used' }, WAIT))
    await waitFor(() => expect(slotNow().sort).toBe('tokens'), WAIT)
  }, 40)

  await scrollDown()
  const card = cardInView()
  const { top } = card.getBoundingClientRect()
  // As many tokens as the others, so it goes on top as the newest.
  change([...HALF_FAILED, capture(82)])
  await waitFor(() => expect(cards()).toHaveLength(41), WAIT)
  await pause(REST_MS)
  await expect(Math.abs(card.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1)
}

/** Another filter or sort shows from its first card; a capture written moves nothing in view. */
export const DesktopAnotherFilterOrSortStartsAtTheTop: Story = {
  beforeEach: () => installProbe(HALF_FAILED),
  play: at('desktop', pressControlsOfAScrolledList),
}
export const PhoneAnotherFilterOrSortStartsAtTheTop: Story = {
  globals: PHONE,
  beforeEach: () => installProbe(HALF_FAILED),
  play: at('phone', pressControlsOfAScrolledList),
}

async function reachTheBottom(): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  const gap = body().getBoundingClientRect().bottom - scroller().getBoundingClientRect().bottom
  await expect(Math.abs(gap)).toBeLessThanOrEqual(1)
}

/** The scroller ends where the hub's body does, with no strip under its last card in view. */
export const DesktopTheListReachesTheBottom: Story = {
  beforeEach: () => installProbe(MANY),
  play: at('desktop', reachTheBottom),
}
export const PhoneTheListReachesTheBottom: Story = {
  globals: PHONE,
  beforeEach: () => installProbe(MANY),
  play: at('phone', reachTheBottom),
}

const MANY_ON_EACH = [
  ...MANY,
  ...MANY.map((row) => ({ ...row, id: `fork_${row.id}`, branchId: 'br_fork' })),
]

/** Both lists are held by then, so neither gives way to a loading line that would end its scroll. */
export const AnotherBranchsListStartsAtItsTop: Story = {
  beforeEach: () => installProbe(MANY_ON_EACH),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const show = async (branchId: string) => {
      diagnosticsHubStore.pickBranch(branchId)
      await waitFor(() => expect(hub().selection).toMatchObject({ branchId }), WAIT)
      await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
      await pause(REST_MS)
    }
    await show('br_fork')
    await show('br_main')
    scroller().scrollTop = 600
    await waitFor(() => expect(scroller().scrollTop).toBe(600), WAIT)

    await show('br_fork')
    await expect(scroller().scrollTop).toBe(0)
  },
}

async function openBeforeTheRestHasDrawn(): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  // No card failed, so the list mounts anew under `All`.
  await userEvent.click(button('Failed'))
  await expectBody(NO_MATCH)

  let drawnAtTheOpening = 0
  const stop = onEachDraw(() => {
    if (drawnAtTheOpening > 0 || cards().length === 0) return
    drawnAtTheOpening = cards().length
    scroller().scrollTop = 150
    cardInView().click()
  })
  // A plain click: `userEvent` waits in `act`, which leaves React no gap between the two draws.
  button('All').click()
  await expectTitle(/^Diagnostics · entry #\d+$/)
  stop()
  await expect(drawnAtTheOpening).toBe(10)

  await userEvent.click(button('Back'))
  await expectTitle(/^Diagnostics$/)
  await waitFor(() => expect(cards()).toHaveLength(40), WAIT)
  await waitFor(() => expect(scroller().scrollTop).toBe(150), WAIT)
}

/** The list draws its rest behind the capture, and Back finds it where it was. */
export const DesktopACardOpenedEarlyKeepsTheListsPlace: Story = {
  beforeEach: installManyWithTheirPayloads,
  play: at('desktop', openBeforeTheRestHasDrawn),
}
export const PhoneACardOpenedEarlyKeepsTheListsPlace: Story = {
  globals: PHONE,
  beforeEach: installManyWithTheirPayloads,
  play: at('phone', openBeforeTheRestHasDrawn),
}

const opened = () => screen.getByTestId('diagnostics-opened-capture')
/** Whether the box round `inner` that takes a lost focus has it, and not the hub's own body. */
const expectFocusRound = (inner: () => HTMLElement) =>
  waitFor(() => {
    const active = document.activeElement
    expect(active).not.toBe(body())
    expect(body()).toContainElement(active as HTMLElement)
    expect(active).toContainElement(inner())
  }, WAIT)
const expectFocusIn = (box: HTMLElement) =>
  expect(box).toContainElement(document.activeElement as HTMLElement)

/** A card goes with its list as it opens, and the capture with its press back: Tab goes on there. */
export const OpeningACardAndLeavingItKeepsTheFocusInTheTab: Story = {
  beforeEach: installManyWithTheirPayloads,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => cardOf(80))
    cardOf(80).focus()
    await userEvent.keyboard('{Enter}')
    await expectTitle('Diagnostics · entry #80')
    await expectFocusRound(opened)
    await expectShown(() => button('Delete'))
    await userEvent.tab()
    await expectFocusIn(opened())

    // As Escape and the mouse's Back do, with the focus in the capture.
    diagnosticsHubStore.setSlot('probe', withListShown)
    await expectTitle(/^Diagnostics$/)
    await expectFocusRound(() => cardOf(80))
    await userEvent.tab()
    await expectFocusIn(body())
    await expect(button('All')).toHaveFocus()
  },
}

async function confirmByKeyboard(trigger: HTMLElement, confirm: string): Promise<void> {
  trigger.focus()
  await userEvent.keyboard('{Enter}')
  const dialog = await screen.findByRole('alertdialog', {}, WAIT)
  within(dialog).getByRole('button', { name: confirm }).focus()
  await userEvent.keyboard('{Enter}')
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
}

/** The confirm hands the focus back to `Delete`, which then goes with its card. */
export const DeletingACardLeavesTheFocusInTheList: Story = {
  beforeEach: () => {
    installProbe([DAMAGED, ...CAPTURES])
    return installWrites(() => probe.deleteRow(DAMAGED.id))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectBody('Unreadable: this capture is damaged')
    await confirmByKeyboard(screen.getByRole('button', { name: /^Delete, / }), 'Delete')
    await waitFor(() => expect(body()).not.toHaveTextContent('Unreadable'), WAIT)
    await expectFocusRound(() => cardOf(46))
    await expect(document.activeElement).toContainElement(button('Clear all captures'))

    // An evicted card's focus goes with it: nobody pressed anything.
    cardOf(44).focus()
    change(CAPTURES.filter((row) => row.id !== 'cap_44'))
    await waitFor(() => expect(cards()).toHaveLength(CAPTURES.length - 1), WAIT)
    await pause(REST_MS)
    await expect(document.body).toHaveFocus()
  },
}

/** `Clear all captures` goes with its whole row. */
export const ClearingThemAllLeavesTheFocusInTheTab: Story = {
  beforeEach: () => installWrites(() => probe.setRows([])),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectCards(ENTRIES)
    await waitFor(() => expect(button('Clear all captures')).toBeEnabled(), WAIT)
    await confirmByKeyboard(button('Clear all captures'), 'Delete all')
    await expectBody(NONE_YET)
    await expectFilterRow(false)
    await expectFocusRound(() => screen.getByText(NONE_YET))
  },
}

let boundaryReads: string[] = []

function countBoundaryReads(): void {
  const { reads } = createDeltaLogStoryReads([], {}, BOUNDARIES)
  boundaryReads = []
  __setDeltaLogReads({
    ...reads,
    turnBoundaries: (branchId) => {
      boundaryReads.push(branchId)
      return reads.turnBoundaries(branchId)
    },
  })
}

/** The header takes the reads the list behind it keeps, and asks for none of its own. */
export const OpeningACaptureReadsNoBranchAgain: Story = {
  beforeEach: () => {
    installManyWithTheirPayloads()
    countBoundaryReads()
  },
  play: async () => {
    await expectShown(() => cardOf(80))
    await pause(REST_MS)
    await expect(boundaryReads).toEqual(['br_main', 'br_fork'])

    await userEvent.click(cardOf(80))
    await expectTitle('Diagnostics · entry #80')
    await waitFor(() => expect(shownTexts(TAG)).toHaveLength(1), WAIT)
    await pause(REST_MS)
    await expect(boundaryReads).toEqual(['br_main', 'br_fork'])
  },
}

/** Mounted together, the list and the header share one read of each branch. */
export const ATabThatShowsWithACaptureOpenReadsEachBranchOnce: Story = {
  beforeEach: () => {
    installManyWithTheirPayloads()
    countBoundaryReads()
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withCaptureOpen(slot, { branchId: 'br_main', captureId: 'cap_80', entryNumber: 80 }),
    )
  },
  play: async () => {
    await expectTitle('Diagnostics · entry #80')
    await waitFor(() => expect(shownTexts(TAG)).toHaveLength(1), WAIT)
    await pause(REST_MS)
    await expect([...boundaryReads].sort()).toEqual(['br_fork', 'br_main'])
  },
}

/** `resetHub` puts the database's reads back, else a later story reads this one's rows. */
export const ResettingTheHubDropsTheStandInReads: Story = {
  play: async () => {
    await expectCards(ENTRIES)
    resetHub()
    await expect(probeReads.list('br_main')).rejects.toThrow('Database bridge unavailable')
  },
}
