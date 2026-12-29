import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import type { Decorator, Meta, StoryObj } from '@storybook/react-native-web-vite'
import { QueryClientProvider } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { watchDownloads } from '@/components/compounds/download-probe'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import type { PipelineAction } from '@/lib/actions'
import { createQueryClient } from '@/lib/cache'
import {
  CAPTURE_VERSION,
  STORY_SETTINGS_DEFAULTS,
  storyDefinitionSchema,
  type ProbeCapturePayload,
  type StorySettings,
} from '@/lib/db'
import { configureDiagnosticsGate, logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { t } from '@/lib/i18n'
import { pipelineEventBus } from '@/lib/pipeline'
import {
  buildCaptureSummary,
  compressPayload,
  decodeCapture,
  decodeCaptureColumns,
  type CaptureRow,
} from '@/lib/probe'
import {
  currentStoryStore,
  diagnosticsHubStore,
  PROBE_VIEW_DEFAULTS,
  rehydrateStories,
  storiesStore,
  withCaptureOpen,
  withSimulateEntered,
} from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import { buildFixtureCapture, captureRowOf } from './fixtures/build-capture'
import { settingsAsCaptured } from './fixtures/captured-settings'
import { CAPTURES } from './fixtures/captures'
import { lightCapturePayload } from './fixtures/light-capture'
import { __setProbeReads } from './reads'
import type { OpenedCaptureRead } from './use-opened-capture'
import type { HubStackRoute } from '../delta-log/readers-beneath'
import { __setDeltaLogReads } from '../delta-log/reads'
import { HubView } from '../hub-view'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import { box } from '../stories/row-frame'
import { sheetAtRest } from '../stories/sheet-at-rest'
import { announcements, closeValues, openValues, spokenStatus } from '../stories/simulate-plays'
import { storiesDb } from '../stories/stories-db'
import { stubNavigation } from '../stories/stub-navigation'
import {
  button,
  expectNoDialog,
  expectPressed,
  expectScrollsIntoView,
  expectShown,
  findButton,
  pause,
  PHONE,
  queryButton,
  resetHub,
  REST_MS,
  ShortWindow,
  WAIT,
} from '../stories/tab-plays'
import { HUB_TABS } from '../tabs'

const TABLET = { viewport: { value: 'tablet' } }
const FRAME_STYLE = { height: 720 } as const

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
      forkEntryId: 'entry_40',
      createdAt: 2,
    },
  ],
}

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const WORDS = 'Aria reaches for the locked drawer, hesitates, and looks up at Kael.'
const THIS_YEAR = new Date(new Date().getFullYear(), 11, 22, 14, 22, 7).getTime()
// Before any read a play makes, which the tag needs; its date carries the year.
const IN_2025 = new Date(2025, 11, 22, 14, 22, 7).getTime()

/** A deep capture's at 768 dimensions. */
const DEEP_SIZE = 5_700_000

/**
 * `pc_1` as `captureQuery` gives it: entry #46 of chapter 4, on `main`, 97 KB unless told.
 * `build` is called here, not at module scope: a payload is ranked and priced when first asked for.
 */
function rawRow(
  over: Parameters<typeof captureRowOf>[1] = {},
  build: () => ProbeCapturePayload = lightCapturePayload,
  storedSize = 97_000,
): CaptureRow {
  const payload: ProbeCapturePayload = {
    ...build(),
    action_id: ACTION_ID,
    target_entry_id: 'entry_46',
    entry_number: 46,
    chapter_number: 4,
    action_excerpt: WORDS,
  }
  const [id, branchId, capturedAt, mode, failure, , ...rest] = captureRowOf(payload, {
    id: 'pc_1',
    branchId: 'br_main',
    capturedAt: THIS_YEAR,
    actionId: ACTION_ID,
    targetEntryId: 'entry_46',
    summary: JSON.stringify(buildCaptureSummary(payload)),
    payload: compressPayload(payload),
    ...over,
  })
  return [id, branchId, capturedAt, mode, failure, storedSize, ...rest]
}

const entry = (
  position: number,
  kind: TurnBoundary['kind'],
  createActionId: string | null,
): TurnBoundary => ({
  entryId: `entry_${position}`,
  position,
  kind,
  createPosition: createActionId === null ? null : position * 2,
  createActionId,
})
type Boundaries = Readonly<Record<string, readonly TurnBoundary[]>>
const ACTION = entry(46, 'user_action', ACTION_ID)
/** The reply this capture fed is in the story. */
const STANDS: Boundaries = { br_main: [ACTION, entry(47, 'ai_reply', ACTION_ID)] }
/** Its reply was regenerated; the user action both takes answer keeps the first one's id. */
const REGENERATED: Boundaries = { br_main: [ACTION, entry(47, 'ai_reply', 'act_second')] }
/** The turn was undone, its user action with it. */
const UNDONE: Boundaries = { br_main: [entry(1, 'opening', null)] }

let reads = createProbeStoryReads([])

/** Serves `raw` as the open capture, with a card in the list behind it. */
function install(raw: CaptureRow, boundaries: Boundaries = STANDS): void {
  reads = createProbeStoryReads([decodeCaptureColumns(raw)])
  reads.setCapture('pc_1', raw)
  __setProbeReads(reads.reads)
  // The badges, the tag and the entry link read through this port too.
  __setDeltaLogReads(createDeltaLogStoryReads([], {}, boundaries).reads)
}

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/OpenedCapture',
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
    currentStoryStore.__reset()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    install(rawRow())
    diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withCaptureOpen(slot, { branchId: 'br_main', captureId: 'pc_1', entryNumber: 46 }),
    )
    return () => {
      resetHub()
      currentStoryStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof HubView>

const ENTRY_LINK = 'entry #46 →'
const TAG = 'Not in the story now'
const FAILED = "This capture couldn't be read"
const OLDER = 'Unreadable: written by an older version of the app'
const DAMAGED = 'Unreadable: this capture is damaged'

const title = () => screen.getByTestId('diagnostics-hub-title')
const opened = () => screen.getByTestId('diagnostics-opened-capture')
const header = () => screen.getByTestId('diagnostics-capture-header')
const list = () => screen.getByTestId('diagnostics-capture-list')
const strip = () => screen.queryByRole('tablist', { name: 'Capture section' })
const sectionSelect = () => screen.queryByRole('button', { name: 'Capture section' })
const sectionBody = () => screen.getByTestId('capture-section-body')
const openNow = () => diagnosticsHubStore.getHub().slots.probe.open
const entryLink = () => within(header()).queryByRole('link', { name: ENTRY_LINK })
const exportButton = () => within(header()).queryByRole('button', { name: 'Export' })
const expectPointer = (text: string) =>
  waitFor(() => expect(header()).toHaveTextContent(text), WAIT)

/** Through the strip on desktop, through the Select below it. */
async function openSection(name: string): Promise<void> {
  if (strip() !== null) {
    await userEvent.click(screen.getByRole('tab', { name }))
  } else {
    await userEvent.click(button('Capture section'))
    await userEvent.click(await screen.findByRole('option', { name }, WAIT))
  }
  await expectSection(name)
}

async function expectSection(name: string): Promise<void> {
  await waitFor(() => {
    const select = sectionSelect()
    if (select !== null) return expect(select).toHaveTextContent(name)
    return expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
  }, WAIT)
}

/** Open on what was sent, below the header. */
async function expectOpensOnSelected(): Promise<void> {
  const heading = await within(opened()).findByRole('heading', { name: 'Always sent' }, WAIT)
  await expectSection('Selected')
  await expect(heading).toBeVisible()
  const control = strip() ?? sectionSelect()!
  await expect(box(control).top).toBeGreaterThanOrEqual(box(header()).bottom)
  await expect(box(heading).top).toBeGreaterThanOrEqual(box(control).bottom)
}

const dataRows = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .filter((row) => within(row).queryByRole('rowheader') !== null)
const listed = (table: HTMLElement) => Number(table.getAttribute('aria-rowcount')) - 1

/** A type's table, once it has measured its width and drawn. */
async function tableOf(type: string): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: `${type}: scored rows` }, WAIT)
  await waitFor(() => expect(dataRows(table).length).toBeGreaterThan(0), WAIT)
  return table
}

/** The place in the list of the first row drawn whole under the table's own header row. */
function firstRowInView(table: HTMLElement): number {
  const { left, top } = box(table)
  const headerRow = within(table).getAllByRole('row')[0]!
  const hit = document.elementFromPoint(left + 20, top + box(headerRow).height + 22)
  return Number(hit?.closest('[role="row"]')?.getAttribute('aria-rowindex')) - 1
}

/** The header over the sections, open on `Selected`. */
export const HeaderFieldsAndFormats: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('ch. 4·entry #46·main·22 Dec 14:22:07·light·97 KB')
    await expect(within(header()).getByText(`“${WORDS}”`)).toBeVisible()
    await expect(
      within(header()).getByRole('button', { name: `Turn ${ACTION_ID}` }),
    ).toHaveTextContent('3f9a2c')
    await expect(within(header()).getByRole('button', { name: 'Delete' })).toBeVisible()
    await expect(within(header()).queryByRole('link')).toBeNull()
    await expect(header()).not.toHaveTextContent(TAG)
    await expect(opened().textContent!.startsWith(header().textContent!)).toBe(true)
    await expectOpensOnSelected()
    await expect(title()).toHaveTextContent('Diagnostics · entry #46')
    // Desktop keeps the hub's rows, and the list waits behind.
    await expect(screen.getByRole('tab', { name: /^Memory probe/ })).toBeVisible()
    await expect(button('Story')).toBeVisible()
    await waitFor(() => expect(list()).toBeInTheDocument(), WAIT)
    await expect(list()).not.toBeVisible()
  },
}

/** An entry that isn't a link reads in the tone of the fields beside it. */
export const TheEntryAsTextIsNoFainterThanItsLine: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('entry #46·main')
    for (const field of ['entry #46', 'main']) {
      const { color } = getComputedStyle(within(header()).getByText(field))
      await expect(color).toBe('rgb(82, 82, 82)')
    }
  },
}

/** A deep capture's mode is a toned pill, lower than the run's chip, and still says so in words. */
export const ADeepCapturesModeIsToned: Story = {
  beforeEach: () => {
    // The header takes the mode from the row's own column.
    const [id, branchId, capturedAt, , ...rest] = rawRow({}, lightCapturePayload, DEEP_SIZE)
    install([id, branchId, capturedAt, 'deep', ...rest])
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('22 Dec 14:22:07·deep·5.7 MB')
    const label = within(header()).getByText('deep')
    const pill = label.parentElement!
    await expect(label).toHaveClass('text-info')
    await expect(pill).toHaveClass('rounded-full', 'border-info', 'bg-bg-base')
    await expect(box(pill).height).toBeLessThan(
      box(within(header()).getByRole('button', { name: `Turn ${ACTION_ID}` })).height,
    )
  },
}

const HOME: HubStackRoute = { key: 'home', name: 'index' }
const HUB = { key: 'hub', name: 'diagnostics/index' }
const READER: HubStackRoute = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_main' },
}

/** The hub over a reader of `main`, through the two contexts the link reads. */
function OverReader({ children }: { children: ReactNode }) {
  const [navigation] = useState(() => ({
    getState: () => ({ routes: [HOME, READER, HUB], index: 2 }),
    dispatch: () => {},
    isFocused: () => true,
    addListener: () => () => {},
  }))
  return (
    <NavigationContext.Provider value={navigation as never}>
      <NavigationRouteContext.Provider value={HUB}>{children}</NavigationRouteContext.Provider>
    </NavigationContext.Provider>
  )
}
const overReader: Decorator = (Story) => (
  <OverReader>
    <Story />
  </OverReader>
)

function openStoryOn(branchId: string): void {
  currentStoryStore.open({
    storyId: 'story_tower',
    branchId,
    definition: storyDefinitionSchema.parse({
      mode: 'adventure',
      narration: 'second',
      genre: { label: 'Fantasy', promptBody: '' },
      tone: { label: 'Wry', promptBody: '' },
      setting: '',
      calendarSystemId: 'gregorian',
      worldTimeOrigin: { year: 0 },
    }),
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

/** Over a reader of the capture's branch, with its story open, the entry is a link. */
export const TheEntryLinksToTheReaderBeneath: Story = {
  decorators: [overReader],
  beforeEach: () => {
    openStoryOn('br_main')
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(() => expect(entryLink()).toBeVisible(), WAIT)
    await expect(header()).toHaveTextContent('ch. 4·entry #46 →·main')
  },
}

/** A regenerate leaves the user action: the capture is tagged, and its entry still opens. */
export const ATaggedCaptureKeepsItsLink: Story = {
  decorators: [overReader],
  beforeEach: () => {
    install(rawRow({ capturedAt: IN_2025 }), REGENERATED)
    openStoryOn('br_main')
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer(TAG)
    await expect(entryLink()).toBeVisible()
    await expect(header()).toHaveTextContent('main·22 Dec 2025 14:22:07·light')
  },
}

// Looked up at every read, so a play can rewrite the story under the hub.
const live: Record<string, readonly TurnBoundary[]> = {}
const asked: string[] = []

/** A rewrite tags the open capture; each branch is read once for its header and the list behind. */
export const ARewriteTagsTheOpenCapture: Story = {
  decorators: [overReader],
  beforeEach: () => {
    Object.assign(live, STANDS)
    install(rawRow({ capturedAt: IN_2025 }), live)
    const { reads: log } = createDeltaLogStoryReads([], {}, live)
    __setDeltaLogReads({
      ...log,
      turnBoundaries: (branchId) => {
        asked.push(branchId)
        return log.turnBoundaries(branchId)
      },
    })
    openStoryOn('br_main')
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(() => expect(entryLink()).toBeVisible(), WAIT)
    await waitFor(() => expect(list()).toBeInTheDocument(), WAIT)
    // At rest: a tag waits for both branches' reads, and the link above for `main`'s alone.
    await pause(REST_MS)
    await expect(header()).not.toHaveTextContent(TAG)

    asked.length = 0
    Object.assign(live, REGENERATED)
    const action = { kind: 'createStoryEntry' } as PipelineAction
    pipelineEventBus.emit({ type: 'delta_emitted', action, entryId: 'entry_47' })
    await expectPointer(TAG)
    await pause(REST_MS)
    await expect([...asked].sort()).toEqual(['br_fork', 'br_main'])
  },
}

/** With the reader beneath on a branch that isn't the open story's, the entry is text. */
export const NoLinkOnAnotherOpenBranch: Story = {
  decorators: [overReader],
  beforeEach: () => {
    install(rawRow({ capturedAt: IN_2025 }), REGENERATED)
    openStoryOn('br_fork')
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer(TAG)
    await expect(header()).toHaveTextContent('ch. 4·entry #46·main')
    await expect(within(header()).queryByRole('link')).toBeNull()
  },
}

/** Undone with its turn, the entry has nothing to open, whatever reader is beneath. */
export const NoLinkOnceTheEntryIsGone: Story = {
  decorators: [overReader],
  beforeEach: () => {
    install(rawRow({ capturedAt: IN_2025 }), UNDONE)
    openStoryOn('br_main')
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer(TAG)
    await expect(header()).toHaveTextContent('ch. 4·entry #46·main')
    await expect(within(header()).queryByRole('link')).toBeNull()
  },
}

async function expectNoSections(): Promise<void> {
  await expect(strip()).toBeNull()
  await expect(sectionSelect()).toBeNull()
  await expect(screen.queryByTestId('capture-section-body')).toBeNull()
}

/** An older version says so under a header with what its row alone can give. */
export const WrittenByAnOlderVersion: Story = {
  beforeEach: () => {
    install(rawRow({ summary: JSON.stringify({ capture_version: CAPTURE_VERSION - 1 }) }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(opened()).getByText(OLDER))
    await expectNoSections()
    await expect(header()).toHaveTextContent(/^entry #46·main·22 Dec 14:22:07·light·97 KB/)
    await expect(within(header()).getByRole('button', { name: 'Delete' })).toBeVisible()
    await expect(exportButton()).toBeNull()
  },
}

/** Damage under a sound summary shows once the capture is opened, below its whole header. */
export const ADamagedPayload: Story = {
  beforeEach: () => {
    install(rawRow({ payload: new Uint8Array([1, 2, 3]) }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(opened()).getByText(DAMAGED))
    await expectNoSections()
    await expect(header()).toHaveTextContent('ch. 4·entry #46·main·22 Dec 14:22:07·light·97 KB')
    await expect(within(header()).getByText(`“${WORDS}”`)).toBeVisible()
    await expect(within(header()).getByRole('button', { name: 'Delete' })).toBeVisible()
    await expect(exportButton()).toBeNull()
  },
}

/** A damaged summary over a sound payload opens whole, its header filled from the payload. */
export const ADamagedSummaryOpensWhole: Story = {
  beforeEach: () => {
    install(rawRow({ summary: 'not json' }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('ch. 4·entry #46·main·22 Dec 14:22:07·light·97 KB')
    await expect(within(header()).getByText(`“${WORDS}”`)).toBeVisible()
    await expect(within(opened()).queryByText(DAMAGED)).toBeNull()
  },
}

/** A read that fails is no damage: it says so under the header, and `Retry` shows what lands. */
export const AFailedReadOffersRetry: Story = {
  beforeEach: () => {
    reads.setFailing('capture', true)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(opened()).getByText(FAILED))
    await expect(within(opened()).queryByText(DAMAGED)).toBeNull()
    await expect(header()).toHaveTextContent(/^entry #46·main/)
    await expect(openNow()).toMatchObject({ captureId: 'pc_1' })
    await expect(exportButton()).toBeNull()

    reads.setFailing('capture', false)
    await userEvent.click(within(opened()).getByRole('button', { name: 'Retry' }))
    await expectPointer('ch. 4·entry #46·main·22 Dec 14:22:07·light·97 KB')
    await expect(within(opened()).queryByText(FAILED)).toBeNull()
    await expect(exportButton()).toBeVisible()
    await waitFor(() => expect(opened()).toHaveFocus(), WAIT)
  },
}

const SHORT_WINDOW = [
  (Story) => (
    <ShortWindow height={300}>
      <Story />
    </ShortWindow>
  ),
] satisfies Decorator[]

/** The box under the header doesn't scroll, so what a short window cuts off has to. */
export const AFailedReadScrollsInAShortWindow: Story = {
  decorators: SHORT_WINDOW,
  beforeEach: () => {
    reads.setFailing('capture', true)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const retry = await within(opened()).findByRole('button', { name: 'Retry' }, WAIT)
    await expectScrollsIntoView(retry)

    reads.setFailing('capture', false)
    await userEvent.click(retry)
    await waitFor(() => expect(within(opened()).queryByText(FAILED)).toBeNull(), WAIT)
  },
}

export const ADamagedPayloadScrollsInAShortWindow: Story = {
  decorators: SHORT_WINDOW,
  beforeEach: () => {
    install(rawRow({ payload: new Uint8Array([1, 2, 3]) }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectScrollsIntoView(await within(opened()).findByText(DAMAGED, {}, WAIT))
  },
}

export const AnOlderVersionScrollsInAShortWindow: Story = {
  decorators: SHORT_WINDOW,
  beforeEach: () => {
    install(rawRow({ summary: JSON.stringify({ capture_version: CAPTURE_VERSION - 1 }) }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectScrollsIntoView(await within(opened()).findByText(OLDER, {}, WAIT))
  },
}

/** `Delete` asks first, naming the entry; `Cancel` leaves the capture open. */
export const DeleteAsksFirst: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await findButton('Delete'))
    const dialog = await screen.findByRole('alertdialog', {}, WAIT)
    await expect(dialog).toHaveTextContent('Delete this capture?')
    await expect(dialog).toHaveTextContent('entry #46')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    await expect(openNow()).toMatchObject({ captureId: 'pc_1' })
  },
}

/** A confirm belongs to the capture it was asked on: another opened under it finds none. */
export const AnotherCaptureFindsNoConfirm: Story = {
  beforeEach: () => {
    reads.setCapture('pc_2', rawRow({ id: 'pc_2' }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(await findButton('Delete'))
    await screen.findByRole('alertdialog', {}, WAIT)

    diagnosticsHubStore.setSlot('probe', (slot) =>
      withCaptureOpen(slot, { branchId: 'br_main', captureId: 'pc_2', entryNumber: 47 }),
    )
    await expectPointer('entry #47')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
  },
}

function midline(element: HTMLElement): number {
  const { top, height } = element.getBoundingClientRect()
  return top + height / 2
}

/** Android clips the run chip's hit slop to its box: on phone the box holds the touch floor. */
export const PhoneHeaderHasTheTouchFloor: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectPointer('ch. 4·entry #46')
    const chip = within(header()).getByRole('button', { name: `Turn ${ACTION_ID}` })
    // The case under test: the chip has wrapped below the line's first field.
    const first = within(header()).getByText('ch. 4')
    await expect(chip.getBoundingClientRect().top).toBeGreaterThan(
      first.getBoundingClientRect().bottom,
    )
    const around = chip.parentElement!.getBoundingClientRect()
    await expect(midline(chip) - around.top).toBeGreaterThanOrEqual(22)
    await expect(around.bottom - midline(chip)).toBeGreaterThanOrEqual(22)
    for (const name of ['Export', 'Delete']) {
      const action = within(header()).getByRole('button', { name })
      await expect(action.offsetHeight).toBeGreaterThanOrEqual(44)
    }
  },
}

/** Phone: an opened capture takes the hub's tab picker and story row; Back brings back the list. */
export const PhoneHidesTheHubsRows: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectPointer('ch. 4·entry #46')
    await expect(title()).toHaveTextContent('Diagnostics · entry #46')
    await expect(queryButton('Diagnostics tab')).toBeNull()
    await expect(queryButton('Story')).toBeNull()

    await userEvent.click(button('Back'))
    await waitFor(() => expect(list()).toBeVisible(), WAIT)
    await expect(openNow()).toBeNull()
    await expect(screen.queryByTestId('diagnostics-opened-capture')).toBeNull()
    await expect(button('Diagnostics tab')).toBeVisible()
    await expect(button('Story')).toBeVisible()
  },
}

/** Tablet keeps both rows above an opened capture. */
export const TabletKeepsTheHubsRows: Story = {
  globals: TABLET,
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectPointer('ch. 4·entry #46')
    await expect(button('Diagnostics tab')).toBeVisible()
    await expect(button('Story')).toBeVisible()
  },
}

const at = (tier: Tier, play: () => Promise<void>) => async () => {
  await waitForTier(tier, WAIT)
  await play()
}

const installFullScale = () => install(rawRow({}, () => CAPTURES.fullScale()))

/** Nothing between the table and the hub scrolls for a reader, has scrolled, or cuts any of it. */
function expectOnlyTheTableScrolls(table: HTMLElement): void {
  const body = screen.getByTestId('diagnostics-hub-body')
  for (let el = table.parentElement!; el !== body.parentElement; el = el.parentElement!) {
    expect(getComputedStyle(el).overflowY).not.toMatch(/auto|scroll/)
    expect([el.scrollTop, el.scrollHeight]).toEqual([0, el.clientHeight])
  }
  expect(table.scrollHeight).toBeGreaterThan(table.clientHeight)
}

async function scrollATypeTable(): Promise<void> {
  await expectOpensOnSelected()
  await openSection('Happenings')
  const table = await tableOf('Happenings')
  await expect(listed(table)).toBe(1250)
  await expect(firstRowInView(table)).toBe(1)
  const still = () =>
    [title(), header(), strip() ?? sectionSelect()!, button('Revived')].map((el) => box(el).top)
  const before = still()

  table.scrollTop = (table.scrollHeight - table.clientHeight) / 2
  await waitFor(() => {
    expect(firstRowInView(table)).toBeGreaterThan(600)
    expect(firstRowInView(table)).toBeLessThan(650)
  }, WAIT)
  await expect(still()).toEqual(before)
  expectOnlyTheTableScrolls(table)
}

/** A type's rows scroll in their table, under a header and a strip that stay. */
export const DesktopATypeTableScrollsAlone: Story = {
  beforeEach: installFullScale,
  play: at('desktop', scrollATypeTable),
}
export const PhoneATypeTableScrollsAlone: Story = {
  globals: PHONE,
  beforeEach: installFullScale,
  play: at('phone', scrollATypeTable),
}
export const TabletATypeTableScrollsAlone: Story = {
  globals: TABLET,
  beforeEach: installFullScale,
  play: at('tablet', scrollATypeTable),
}

const SMALL_PHONE = { width: 360, height: 568 } as const

const manyMatches = (failure?: { detail: string }) =>
  buildFixtureCapture({
    pools: { entities: 30 },
    keyword: {
      mode: 'inject',
      matches: Array.from({ length: 12 }, (_, i) => ({
        type: 'entities' as const,
        id: `en_match_${i}`,
        name: `Match ${i}`,
        terms: ['tide', 'ledger'],
        priority: i,
      })),
    },
    failure: failure && {
      stage: 'rank_all',
      reason: 'unexpected',
      detail: failure.detail,
      afterRanking: true,
    },
  })

/**
 * The table's own scroll brings its last row into view, whole. Not `scrollIntoView`: that moves a
 * box a reader can't scroll, and passes over a table cut off below the section.
 */
async function expectLastRowReached(table: HTMLElement): Promise<void> {
  table.scrollTop = table.scrollHeight
  await waitFor(() => {
    const last = dataRows(table).at(-1)!
    expect(Number(last.getAttribute('aria-rowindex'))).toBe(listed(table) + 1)
    const { left, bottom } = box(last)
    expect(bottom).toBeLessThanOrEqual(box(sectionBody()).bottom)
    expect(last.contains(document.elementFromPoint(left + 20, bottom - 4))).toBe(true)
  }, WAIT)
  expectOnlyTheTableScrolls(table)
}

const onASmallPhone = (build: () => ProbeCapturePayload, open: boolean): Story => ({
  globals: { viewport: { value: 'phone390' } },
  decorators: [
    (Story) => (
      <View style={SMALL_PHONE}>
        <Story />
      </View>
    ),
  ],
  beforeEach: () => {
    install(rawRow({}, build))
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectOpensOnSelected()
    await openSection('Entities')
    const table = await tableOf('Entities')
    if (open) {
      await userEvent.click(button('Keyword matches'))
      await waitFor(
        () => expect(button('Keyword matches')).toHaveAttribute('aria-expanded', 'true'),
        WAIT,
      )
    }
    await expectLastRowReached(table)
  },
})

/** Room for under two rows: the table gives way last, and none of it falls below the section. */
export const ASmallPhoneReachesTheLastRow = onASmallPhone(() => manyMatches(), false)
export const ASmallPhoneReachesTheLastRowUnderEverything = onASmallPhone(
  () => manyMatches({ detail: 'SQLITE_BUSY: database is locked; '.repeat(30) }),
  true,
)

/** What scrolls in the open section, whose content is longer than its box. */
function sectionScroller(): HTMLElement {
  const found = Array.from(sectionBody().querySelectorAll<HTMLElement>('*')).filter(
    (el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight,
  )
  if (found.length !== 1) throw new Error(`${found.length} boxes scroll in the section`)
  return found[0]!
}

const openUnderIt = (captureId: string, entryNumber: number) =>
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId: 'br_main', captureId, entryNumber }),
  )

// The names the full-scale fixture gives its rows, and the scored one none of its own.
const FULL_SCALE_ROW = /Townsperson \d|Archive note \d|Harbour event \d|Loose end \d/

/** An arrival opens another capture under the mounted body: nothing of the first one is left. */
export const AnotherCaptureStartsAfresh: Story = {
  beforeEach: () => {
    installFullScale()
    reads.setCapture(
      'pc_2',
      rawRow({ id: 'pc_2' }, () => CAPTURES.scored()),
    )
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpensOnSelected()
    await expect(sectionBody()).toHaveTextContent(FULL_SCALE_ROW)
    sectionScroller().scrollTop = 200
    await expect(sectionScroller().scrollTop).toBe(200)

    openUnderIt('pc_2', 47)
    await expectPointer('entry #47')
    await expectOpensOnSelected()
    await expect(sectionBody()).not.toHaveTextContent(FULL_SCALE_ROW)
    await expect(sectionScroller().scrollTop).toBe(0)

    await openSection('Happenings')
    await userEvent.click(button('Seated'))
    await expectPressed('Seated', true)

    openUnderIt('pc_1', 46)
    await expectPointer('entry #46')
    await expectOpensOnSelected()
    await openSection('Happenings')
    await expectPressed('All', true)
    const table = await tableOf('Happenings')
    await expect(listed(table)).toBe(1250)
    table.scrollTop = 4000
    await waitFor(() => expect(firstRowInView(table)).toBeGreaterThan(100), WAIT)

    openUnderIt('pc_2', 47)
    await expectOpensOnSelected()
    await openSection('Happenings')
    const second = await tableOf('Happenings')
    await expect(listed(second)).toBe(7)
    await expect(second.scrollTop).toBe(0)
    await expect(second).not.toHaveTextContent(FULL_SCALE_ROW)
  },
}

const factions = () => screen.getByRole('button', { name: /^Their factions/ })
const hubTab = (name: RegExp) => screen.getByRole('tab', { name })
const expectFactions = (open: boolean) =>
  waitFor(() => expect(factions()).toHaveAttribute('aria-expanded', String(open)), WAIT)

/** Another hub tab and back keeps the view; Back and the same card open it anew. */
export const AHubTabSwitchKeepsTheView: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpensOnSelected()
    await userEvent.click(factions())
    await expectFactions(true)
    await openSection('Lore')
    await userEvent.click(button('Seated'))
    await expectPressed('Seated', true)

    await userEvent.click(hubTab(/^Logs/))
    await waitFor(() => expect(screen.queryByTestId('diagnostics-opened-capture')).toBeNull(), WAIT)
    await userEvent.click(hubTab(/^Memory probe/))
    await expect(listed(await tableOf('Lore'))).toBe(1)
    await expectSection('Lore')
    await expectPressed('Seated', true)
    await openSection('Selected')
    await expectFactions(true)

    await openSection('Lore')
    await userEvent.click(button('Back'))
    await userEvent.click(await screen.findByRole('button', { name: /^entry #46/ }, WAIT))
    await expectOpensOnSelected()
    await expectFactions(false)
    await openSection('Lore')
    await expectPressed('All', true)
    await expect(listed(await tableOf('Lore'))).toBe(2)
  },
}

/** A failed capture says so first, over what it did hold. */
export const AFailedCaptureOpensWithItsNotice: Story = {
  beforeEach: () => {
    install(rawRow({}, () => CAPTURES.failedAt('knn')))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpensOnSelected()
    const notice = within(sectionBody()).getByText('Retrieval failed at capture time.')
    await expect(notice).toBeVisible()
    await expect(box(notice).bottom).toBeLessThanOrEqual(
      box(screen.getByRole('heading', { name: 'Always sent' })).top,
    )
  },
}

export const ADeepCaptureOpens: Story = {
  beforeEach: () => {
    install(rawRow({}, () => CAPTURES.deep(), DEEP_SIZE))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('22 Dec 14:22:07·deep·5.7 MB')
    await expectOpensOnSelected()
    await openSection('Entities')
    await expect(await tableOf('Entities')).toHaveTextContent('Vael')
  },
}

/** NaN as written, null as read back: no damage, and its figures say they weren't recorded. */
export const ABudgetNeverRecordedOpens: Story = {
  beforeEach: () => {
    install(
      rawRow({}, () => buildFixtureCapture({ pools: { lore: 3 }, budgets: { lore: Number.NaN } })),
    )
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpensOnSelected()
    await expectPointer('ch. 4·entry #46·main')
    await expect(within(opened()).queryByText(DAMAGED)).toBeNull()
    await expect(
      screen.getByRole('heading', { name: 'Lore · not recorded of not recorded' }),
    ).toHaveTextContent('Lore · – of –')
  },
}

const nav = stubNavigation(true)

/** Two hubs on the stack share the slot: the covered one follows it, its Sheet closed. */
export const ACoveredHubFollowsTheOneOnTop: Story = {
  beforeEach: () => {
    nav.reset(true)
  },
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={nav.value as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpensOnSelected()
    await openSection('Happenings')
    const table = await tableOf('Happenings')
    await userEvent.click(within(dataRows(table)[0]!).getByRole('button'))
    await expectShown(() => screen.getByRole('dialog', { name: 'Linde’s vow' }))

    nav.emit('blur')
    await expectNoDialog()
    diagnosticsHubStore.setSlot('probe', (slot) => ({
      ...slot,
      view: { ...slot.view, section: 'lore' },
    }))
    await tableOf('Lore')
    await expectSection('Lore')

    nav.emit('focus')
    await expectSection('Lore')
  },
}

/** Where a text is drawn, past any inset of its own box. */
function textLeft(element: HTMLElement): number {
  const range = document.createRange()
  range.selectNodeContents(element)
  return range.getBoundingClientRect().left
}

async function shareOneLeftEdge(): Promise<void> {
  await expectOpensOnSelected()
  const edge = textLeft(within(header()).getByText('ch. 4'))
  await expect(edge).toBe(12)
  await expect(box(strip() ?? sectionSelect()!).left).toBe(edge)
  await expect(textLeft(screen.getByText(/tokens of memory$/))).toBe(edge)
  await expect(textLeft(screen.getByRole('heading', { name: 'Always sent' }))).toBe(edge)
  await expect(textLeft(screen.getByRole('heading', { name: /^Lore · / }))).toBe(edge)
  const chevron = factions().querySelector('svg')!
  await expect(box(chevron).left).toBe(edge)
  await openSection('Queries')
  await expect(textLeft(screen.getByRole('heading', { name: 'Q1 — User action' }))).toBe(edge)
  await expect(box(screen.getByRole('button', { name: /^Keyword scan text/ })).left).toBe(edge + 1)
  await openSection('Lore')
  await tableOf('Lore')
  await expect(textLeft(screen.getByText(/^pool 2 →/))).toBe(edge)
  await expect(box(button('All')).left).toBe(edge)
}

/** The header, the strip and every section start on one line. */
export const DesktopOneLeftEdge: Story = { play: at('desktop', shareOneLeftEdge) }
export const TabletOneLeftEdge: Story = { globals: TABLET, play: at('tablet', shareOneLeftEdge) }
export const PhoneOneLeftEdge: Story = { globals: PHONE, play: at('phone', shareOneLeftEdge) }

// `pc_1`, opened on entry #46.
const EXPORT_NAME = 'probe-capture-46-1.json'
const EXPORT_WARNING =
  "Saves it as a JSON file. It holds prose from the turn: the latest entries' text, the queries, the text of the rows that were ranked (in a deep capture, of the cut ones too), and, if retrieval failed, its error. Read it before you share it."

async function openExportConfirm(): Promise<HTMLElement> {
  await userEvent.click(await findButton('Export'))
  return screen.findByRole('alertdialog', {}, WAIT)
}
const confirmButton = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Export' })
const expectNoConfirm = () =>
  waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)

/** Both presses in one task, so nothing renders between them. */
function pressTwice(target: HTMLElement): void {
  target.click()
  target.click()
}

type ExportedFile = {
  version: number
  id: string
  branch_id: string
  captured_at: number
  payload: Partial<ProbeCapturePayload>
}
const exportedBy = async (watch: ReturnType<typeof watchDownloads>): Promise<ExportedFile> =>
  JSON.parse(await (watch.blob() as Blob).text()) as ExportedFile

export const ExportStandsBeforeDelete: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await findButton('Export')
    const names = within(header())
      .getAllByRole('button')
      .map((action) => action.textContent)
    await expect(names.slice(-2)).toEqual(['Export', 'Delete'])
  },
}

/** Until the capture has decoded there is nothing to put in a file. */
export const NoExportWhileTheCaptureLoads: Story = {
  beforeEach: () => {
    __setProbeReads({ ...reads.reads, capture: () => new Promise(() => {}) })
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(header()).getByRole('button', { name: 'Delete' }))
    await expect(exportButton()).toBeNull()
  },
}

/** `Export` says what the file holds before it saves; `Cancel` saves nothing. */
export const ExportAsksFirst: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const watch = watchDownloads()
    try {
      const dialog = await openExportConfirm()
      await expect(dialog).toHaveTextContent('Export this capture?')
      await expect(dialog).toHaveTextContent(EXPORT_WARNING)
      await expect(confirmButton(dialog)).toHaveClass('bg-accent')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await expectNoConfirm()
      await expect(watch.downloads).toEqual([])
      await expect(openNow()).toMatchObject({ captureId: 'pc_1' })
    } finally {
      watch.stop()
    }
  },
}

/** The file is the open capture, even once its row was replaced at the cap. */
export const ExportSavesTheOpenCapture: Story = {
  beforeEach: () => {
    toastStore.__reset()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('ch. 4·entry #46')
    reads.deleteRow('pc_1')
    const watch = watchDownloads()
    try {
      await userEvent.click(confirmButton(await openExportConfirm()))
      await expectNoConfirm()
      await waitFor(() => expect(watch.downloads).toEqual([EXPORT_NAME]), WAIT)
      await expect(await exportedBy(watch)).toMatchObject({
        version: 1,
        id: 'pc_1',
        branch_id: 'br_main',
        captured_at: THIS_YEAR,
        payload: { action_id: ACTION_ID, entry_number: 46, capture_mode: 'light' },
      })
      // The desktop save resolves at the hand-off, so a success toast could be untrue.
      await expect(watch.toasts()).toEqual([])
    } finally {
      watch.stop()
    }
  },
}

/** A failed retrieval's capture decodes, so it exports like any other. */
export const AFailedRetrievalsCaptureExports: Story = {
  beforeEach: () => {
    install(captureRowOf(CAPTURES.failedAt('knn'), { id: 'pc_1', branchId: 'br_main' }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const watch = watchDownloads()
    try {
      await userEvent.click(confirmButton(await openExportConfirm()))
      await waitFor(() => expect(watch.downloads).toEqual([EXPORT_NAME]), WAIT)
      const { payload } = await exportedBy(watch)
      await expect(payload.failure_stage).toBe('knn')
    } finally {
      watch.stop()
    }
  },
}

/** Two presses can land before the first closes the dialog. A later export saves again. */
export const TwoPressesSaveOneFile: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    const watch = watchDownloads()
    try {
      pressTwice(confirmButton(await openExportConfirm()))
      await expectNoConfirm()
      await expect(watch.downloads).toEqual([EXPORT_NAME])

      await userEvent.click(confirmButton(await openExportConfirm()))
      await waitFor(() => expect(watch.downloads).toEqual([EXPORT_NAME, EXPORT_NAME]), WAIT)
    } finally {
      watch.stop()
    }
  },
}

/** A save that fails says so once, two presses or not. The capture stays open, to try again. */
export const AFailedExportToastsOnce: Story = {
  beforeEach: () => {
    toastStore.__reset()
    const blob = spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw new Error('blob refused')
    })
    const log = spyOn(logger, 'error').mockImplementation(() => {})
    return () => {
      blob.mockRestore()
      log.mockRestore()
    }
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    let toasts: ToastItem[] = []
    const stop = toastStore.subscribe((next) => {
      toasts = next
    })
    try {
      pressTwice(confirmButton(await openExportConfirm()))
      await waitFor(
        () =>
          expect(toasts.map((item) => [item.severity, item.message])).toEqual([
            ['error', "Couldn't export the capture."],
          ]),
        WAIT,
      )
      await expect(logger.error).toHaveBeenCalledTimes(1)
      await expect(logger.error).toHaveBeenCalledWith('app.probe_capture_export_failed', {
        branchId: 'br_main',
        captureId: 'pc_1',
        error: 'blob refused',
      })
      await expect(openNow()).toMatchObject({ captureId: 'pc_1' })

      await expectNoConfirm()
      await userEvent.click(confirmButton(await openExportConfirm()))
      await waitFor(
        () =>
          expect(toasts.map((item) => item.message)).toEqual([
            "Couldn't export the capture.",
            "Couldn't export the capture.",
          ]),
        WAIT,
      )
    } finally {
      stop()
    }
  },
}

const exportRoute = stubNavigation(true)

/** Portaled, the confirm would paint over a screen pushed on top of the hub. */
export const ACoveredHubHidesItsExportConfirm: Story = {
  beforeEach: () => {
    exportRoute.reset(true)
  },
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={exportRoute.value as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  play: async () => {
    await waitForTier('desktop', WAIT)
    await openExportConfirm()
    exportRoute.emit('blur')
    await expectNoConfirm()
  },
}

const PHONE_390 = { viewport: { value: 'phone390' } }
const RUN_CHIP = ACTION_ID.slice(4, 10)
const INSPECT_ROW = ['Simulate', 'Export', 'Delete']
const NO_DIFFERENCES = 'No differences. These are the captured values.'
const CAPTURED_BUDGETS = STORY_SETTINGS_DEFAULTS.retrievalBudgets

/** The action row's buttons, left to right: the run's chip above them isn't one. */
const actions = () =>
  within(header())
    .getAllByRole('button')
    .map((action) => action.textContent ?? '')
    .filter((name) => name !== RUN_CHIP)
const expectActions = (names: readonly string[]) =>
  waitFor(() => expect(actions()).toEqual(names), WAIT)
const settingsLink = () => within(header()).queryByRole('link', { name: 'Story Settings · Memory' })
const diffLine = () => within(opened()).queryByTestId('probe-diff-line')
const budgetInput = (type: keyof typeof CAPTURED_BUDGETS) =>
  screen.queryByTestId(`probe-value-retrievalBudgets.${type}`)
const stepNow = () => {
  const open = openNow()
  return open?.kind === 'capture' ? open.simulate : null
}
const enterInSlot = () =>
  diagnosticsHubStore.setSlot('probe', (slot) => withSimulateEntered(slot, 'pc_1'))

async function enterSimulate(): Promise<void> {
  await userEvent.click(await findButton('Simulate'))
  await findButton('Done')
}
async function typeEntitiesBudget(text: string): Promise<void> {
  await expect(budgetInput('entities')).toBeInTheDocument()
  await userEvent.clear(budgetInput('entities')!)
  await userEvent.type(budgetInput('entities')!, text)
}
async function expectNoSimulateViews(): Promise<void> {
  await expect(diffLine()).toBeNull()
  await expect(budgetInput('entities')).toBeNull()
}

export const SimulateStandsFirst: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectActions(INSPECT_ROW)
    await expectNoSimulateViews()
  },
}

/** The pools of a failed pass stop where it failed, so there is nothing whole to re-rank. */
export const AFailedCaptureCantBeSimulated: Story = {
  beforeEach: () => {
    install(rawRow({}, () => CAPTURES.failedAt('knn')))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectActions(INSPECT_ROW)
    const simulate = button('Simulate')
    await expect(simulate).toBeDisabled()
    await expect(
      within(header()).getByTitle('A failed capture has no complete ranking to re-run'),
    ).toContainElement(simulate)
    simulate.click()
    await expect(stepNow()).toBeNull()
  },
}

const unreadableOffersNoSimulate = (
  over: Parameters<typeof captureRowOf>[1],
  sentence: string,
): Story => ({
  beforeEach: () => {
    install(rawRow(over))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(opened()).getByText(sentence))
    await expect(actions()).toEqual(['Delete'])
  },
})
export const AnOlderVersionOffersNoSimulate = unreadableOffersNoSimulate(
  { summary: JSON.stringify({ capture_version: CAPTURE_VERSION - 1 }) },
  OLDER,
)
export const ADamagedCaptureOffersNoSimulate = unreadableOffersNoSimulate(
  { payload: new Uint8Array([1, 2, 3]) },
  DAMAGED,
)

/** The row, the diff line, the strip and the panel, top down; `Done` puts inspect back. */
export const SimulatingHoldsDoneAndTheLink: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await expect(actions()).toEqual(['Done'])
    await expect(settingsLink()).toBeVisible()
    await waitFor(() => expect(diffLine()).toHaveTextContent(NO_DIFFERENCES), WAIT)
    await expect(box(diffLine()!).top).toBeGreaterThanOrEqual(box(header()).bottom)
    await expect(box(strip()!).top).toBeGreaterThanOrEqual(box(diffLine()!).bottom)
    await expect(budgetInput('entities')).toHaveValue(String(CAPTURED_BUDGETS.entities))
    // The stories store holds no row for this story: its budgets and its switch aren't known.
    await expect(queryButton('Use current budgets')).toBeNull()
    await expect(opened()).not.toHaveTextContent('Tick Deep')
    await openSection('Lore')
    await expectPressed('Changes only', true)

    await userEvent.click(button('Done'))
    await expectActions(INSPECT_ROW)
    await expectNoSimulateViews()
    await expectSection('Lore')
    await expectPressed('All', true)
  },
}

const STORY_SETTINGS: HubStackRoute = {
  key: 'settings',
  name: 'story-settings/[storyId]',
  params: { storyId: 'story_tower', tab: 'generation' },
}
const settingsDispatch = fn()

/** The hub over the story's own Story Settings, left on another tab. */
function OverStorySettings({ children }: { children: ReactNode }) {
  const [navigation] = useState(() => ({
    getState: () => ({ routes: [HOME, STORY_SETTINGS, HUB], index: 2 }),
    dispatch: settingsDispatch,
    isFocused: () => true,
    addListener: () => () => {},
  }))
  return (
    <NavigationContext.Provider value={navigation as never}>
      <NavigationRouteContext.Provider value={HUB}>{children}</NavigationRouteContext.Provider>
    </NavigationContext.Provider>
  )
}

const overStorySettings: Decorator = (Story) => (
  <OverStorySettings>
    <Story />
  </OverStorySettings>
)
function holdNavigation(): () => void {
  settingsDispatch.mockClear()
  const dismiss = spyOn(router, 'dismiss').mockImplementation(() => {})
  return () => dismiss.mockRestore()
}

/** Canon's stand-in for "apply": the one place a budget is changed. */
export const TheLinkReturnsToStorySettingsOnMemory: Story = {
  decorators: [overStorySettings],
  beforeEach: holdNavigation,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await expect(settingsLink()).toHaveClass('active:bg-tint-press')
    await userEvent.click(settingsLink()!)
    await expect(settingsDispatch.mock.calls).toEqual([
      [
        expect.objectContaining({
          type: 'SET_PARAMS',
          payload: { params: { tab: 'memory' } },
          source: 'settings',
        }),
      ],
    ])
    await expect(router.dismiss).toHaveBeenCalledWith(1)
  },
}

let answerRead: (raw: CaptureRow) => void = () => {}

/** A step waits under `Done` for its capture, and goes when that turns out damaged. */
export const AStepWaitsForItsReadAndGoesWithTheDamage: Story = {
  beforeEach: () => {
    const held = new Promise<CaptureRow>((resolve) => {
      answerRead = resolve
    })
    __setProbeReads({ ...reads.reads, capture: () => held })
    enterInSlot()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectActions(['Done'])
    await expect(settingsLink()).toBeNull()
    await expectNoSections()
    await expectNoSimulateViews()

    answerRead(rawRow({ payload: new Uint8Array([1, 2, 3]) }))
    await expectShown(() => within(opened()).getByText(DAMAGED))
    await expectActions(['Delete'])
    await expect(stepNow()).toBeNull()
    await expectNoSections()
    await expectNoSimulateViews()
  },
}

/** A read that failed is no damage: the step is there once `Retry` lands. */
export const AStepOutlivesAFailedRead: Story = {
  beforeEach: () => {
    reads.setFailing('capture', true)
    enterInSlot()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(opened()).getByText(FAILED))
    await expect(actions()).toEqual(['Done'])
    await expect(settingsLink()).toBeNull()
    await expectNoSimulateViews()

    reads.setFailing('capture', false)
    await userEvent.click(within(opened()).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(diffLine()).toHaveTextContent(NO_DIFFERENCES), WAIT)
    await expect(settingsLink()).toBeVisible()
  },
}

/** The body unmounts with its tab, and the capture is read again: the edits are the slot's. */
export const AHubTabSwitchKeepsTheEdits: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await typeEntitiesBudget('1')
    await waitFor(() => expect(diffLine()).not.toHaveTextContent(NO_DIFFERENCES), WAIT)
    const line = diffLine()!.textContent

    await userEvent.click(hubTab(/^Logs/))
    await waitFor(() => expect(screen.queryByTestId('diagnostics-opened-capture')).toBeNull(), WAIT)
    await userEvent.click(hubTab(/^Memory probe/))
    await waitFor(() => expect(diffLine()?.textContent).toBe(line), WAIT)
    await expect(budgetInput('entities')).toHaveValue('1')
  },
}

const BAD_BEFORE_A_RESULT = "A value can't be used. These are the captured values."
const BAD_OVER_A_RESULT = "A value can't be used, so this is an earlier result."
const NO_RESULT = "No result to show: a value can't be used."

/** Its text is gone with the tab: the field is empty, still marked, over the last good result. */
export const AnUnreadableValueOutlivesAHubTabSwitch: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await openSection('Entities')
    await typeEntitiesBudget('1')
    await waitFor(() => expect(diffLine()).not.toHaveTextContent(NO_DIFFERENCES), WAIT)
    const line = diffLine()!.textContent
    const rows = (await tableOf('Entities')).textContent
    await expect(rows).toContain('DROPPED')
    await userEvent.type(budgetInput('entities')!, 'x')
    await expect(budgetInput('entities')).toHaveValue('1x')
    await expect(budgetInput('entities')).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(diffLine()).toHaveTextContent(BAD_OVER_A_RESULT), WAIT)
    const over = diffLine()!.textContent
    await expect(over?.startsWith(line!)).toBe(true)

    await userEvent.click(hubTab(/^Logs/))
    await waitFor(() => expect(screen.queryByTestId('diagnostics-opened-capture')).toBeNull(), WAIT)
    await userEvent.click(hubTab(/^Memory probe/))
    await waitFor(() => expect(diffLine()?.textContent).toBe(over), WAIT)
    await expect((await tableOf('Entities')).textContent).toBe(rows)
    await expect(budgetInput('entities')).toHaveValue('')
    await expect(budgetInput('entities')).toHaveAttribute('aria-invalid', 'true')

    await userEvent.click(screen.getByRole('button', { name: /^Back to the captured .*Entities$/ }))
    await expect(budgetInput('entities')).toHaveValue(String(CAPTURED_BUDGETS.entities))
    await expect(budgetInput('entities')).toHaveAttribute('aria-invalid', 'false')
    await waitFor(() => expect(diffLine()).toHaveTextContent(NO_DIFFERENCES), WAIT)
    await expect(stepNow()).toEqual({ draft: {}, applied: {} })
  },
}

/** The one sentence for a bad value: it goes as the mended one's result comes, never before. */
export const ABadFirstEditIsSaidUntilItsResult: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await openSection('Entities')
    await waitFor(() => expect(diffLine()).toHaveTextContent(NO_DIFFERENCES), WAIT)
    const table = await screen.findByRole('table', { name: 'Entities: scored rows' }, WAIT)
    const announced = announcements()
    const dropped = () => table.textContent?.includes('DROPPED') === true
    // At each change of the line, whether its result's rows were up with it.
    const withRows: boolean[] = []
    const observer = new MutationObserver(() => withRows.push(dropped()))
    observer.observe(spokenStatus(), { attributeFilter: ['aria-label'] })

    await userEvent.type(budgetInput('entities')!, 'x')
    await expect(budgetInput('entities')).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(diffLine()).toHaveTextContent(BAD_BEFORE_A_RESULT), WAIT)
    await expect(spokenStatus()).toHaveAccessibleName(BAD_BEFORE_A_RESULT)
    await expect(within(opened()).getByText(NO_RESULT)).toBeVisible()

    await typeEntitiesBudget('1')
    await waitFor(() => expect(dropped()).toBe(true), WAIT)
    await expect(within(opened()).queryByText(NO_RESULT)).toBeNull()
    const said = announced()
    await expect(said).toHaveLength(2)
    await expect(said[0]).toBe(BAD_BEFORE_A_RESULT)
    await expect(said[1]).toMatch(/^0 newly seated, \d+ newly dropped, \d+ changed$/)
    await expect(withRows).toEqual([false, true])
    observer.disconnect()
  },
}

/** Behind the closed Sheet the input's own mark can't be seen: the line is the only sign. */
export const PhoneSaysABadValueWithTheSheetClosed: Story = {
  globals: PHONE_390,
  play: async () => {
    await waitForTier('phone', WAIT)
    await enterSimulate()
    await openValues()
    await userEvent.type(budgetInput('entities')!, 'x')
    await closeValues()
    await expect(budgetInput('entities')).toBeNull()
    await waitFor(() => expect(diffLine()).toHaveTextContent(BAD_BEFORE_A_RESULT), WAIT)
    await expect(diffLine()).toBeVisible()
    const announced = announcements()

    // The heading counts, and has nothing to count.
    await expect(within(await openValues()).queryByTestId('probe-diff-line')).toBeNull()
    await typeEntitiesBudget('1')
    await closeValues()
    await waitFor(() => expect(diffLine()).not.toHaveTextContent(BAD_BEFORE_A_RESULT), WAIT)
    await expect(announced()).toEqual([
      expect.stringMatching(/^0 newly seated, \d+ newly dropped, \d+ changed$/),
    ])
  },
}

const cellReads = { count: 0 }
let countedClient = createQueryClient()

/** `pc_1` as its read gives it, counting each read of a row's `sims`: a cell's, or a re-rank's. */
function countedRead(): OpenedCaptureRead {
  const raw = rawRow()
  const capture = decodeCapture(raw)
  const { payload } = capture
  const entities = payload.pools.entities.map((row) =>
    Object.defineProperty({ ...row }, 'sims', {
      get: () => {
        cellReads.count += 1
        return row.sims
      },
    }),
  )
  return {
    status: 'ready',
    columns: decodeCaptureColumns(raw),
    capture: { ...capture, payload: { ...payload, pools: { ...payload.pools, entities } } },
  }
}

/** The draft moves at each keystroke and the result doesn't: the table under it stays as drawn. */
export const TypingAValueRedrawsNoCell: Story = {
  beforeEach: () => {
    cellReads.count = 0
    countedClient = createQueryClient()
    countedClient.setQueryData(['probe-capture', 'br_main', 'pc_1'], countedRead())
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={countedClient}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await openSection('Entities')
    await userEvent.click(button('All'))
    await tableOf('Entities')
    await pause(REST_MS)
    const drawn = cellReads.count
    await expect(drawn).toBeGreaterThan(0)

    await expect(budgetInput('entities')).toBeInTheDocument()
    // Bad from its first key on, so no result can come of it.
    await userEvent.type(budgetInput('entities')!, 'xyz')
    await expect(budgetInput('entities')).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(diffLine()).toHaveTextContent(BAD_BEFORE_A_RESULT), WAIT)
    await pause(REST_MS)
    await expect(cellReads.count).toBe(drawn)

    await typeEntitiesBudget('1')
    await waitFor(() => expect(cellReads.count).toBeGreaterThan(drawn), WAIT)
  },
}

/** The reader's press opens a capture anew, one left in simulate too. */
export const AnArrivalAtASimulatedCaptureLandsOnInspect: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await openSection('Lore')
    await typeEntitiesBudget('1')
    await waitFor(
      () => expect(stepNow()?.applied).toMatchObject({ budgets: { entities: 1 } }),
      WAIT,
    )

    await diagnosticsHubStore.arrive(
      { tab: 'probe', branchId: 'br_main', entryId: 'entry_47', entryNumber: 47 },
      HUB_STORY_DB,
    )
    await waitFor(
      () =>
        expect(openNow()).toEqual({
          kind: 'capture',
          branchId: 'br_main',
          captureId: 'pc_1',
          entryNumber: 46,
          simulate: null,
        }),
      WAIT,
    )
    await expect(diagnosticsHubStore.getHub().slots.probe.view).toEqual(PROBE_VIEW_DEFAULTS)
    await expectActions(INSPECT_ROW)
    await expectNoSimulateViews()
    await expectOpensOnSelected()
  },
}

/**
 * Each button unmounts as it is pressed; the page would take the focus, and Tab start from its top.
 * The link between them takes Enter too, which the browser gives no link without an address.
 */
export const SimulateAndDoneHandTheFocusOn: Story = {
  decorators: [overStorySettings],
  beforeEach: holdNavigation,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const simulate = await findButton('Simulate')
    simulate.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(button('Done')).toHaveFocus(), WAIT)

    await userEvent.tab()
    await expect(settingsLink()).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect(settingsDispatch).toHaveBeenCalledTimes(1)
    await expect(router.dismiss).toHaveBeenCalledTimes(1)
    await userEvent.tab({ shift: true })
    await expect(button('Done')).toHaveFocus()

    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(button('Simulate')).toHaveFocus(), WAIT)
  },
}

const storeSettings = (over: Partial<StorySettings>) =>
  rehydrateStories(
    storiesDb([
      {
        id: 'story_tower',
        title: 'The Tower of Aria',
        currentBranchId: 'br_main',
        settings: { ...STORY_SETTINGS_DEFAULTS, ...over },
      },
    ]),
  )

/** The story's own five, once its row can be read; its switch lets the light line name `Deep`. */
export const UseCurrentBudgetsFillsTheStorysFive: Story = {
  beforeEach: async () => {
    await storeSettings({
      probe_mode_active: true,
      retrievalBudgets: { ...CAPTURED_BUDGETS, entities: 5, lore: 2400 },
    })
    return () => storiesStore.__reset()
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    await expect(opened()).toHaveTextContent('Tick Deep beside Send before the next turn.')
    // Queries has the same buttons under any result, so each new one later is a restore.
    await openSection('Queries')
    const before = new Set(within(opened()).getAllByRole('button'))
    await userEvent.click(button('Use current budgets'))
    await waitFor(() => expect(budgetInput('entities')).toHaveValue('5'), WAIT)
    await expect(budgetInput('lore')).toHaveValue('2400')
    await expect(budgetInput('happenings')).toHaveValue(String(CAPTURED_BUDGETS.happenings))
    await expect(stepNow()?.applied).toMatchObject({ budgets: { entities: 5, lore: 2400 } })
    await expect(button('Use current budgets')).toBeVisible()

    // One restore a changed value, in the panel's order.
    const restores = within(opened())
      .getAllByRole('button')
      .filter((candidate) => !before.has(candidate))
    await expect(restores).toHaveLength(2)
    await userEvent.click(restores[0]!)
    await waitFor(
      () => expect(budgetInput('entities')).toHaveValue(String(CAPTURED_BUDGETS.entities)),
      WAIT,
    )
    await expect(stepNow()?.draft).toEqual({ 'retrievalBudgets.lore': 2400 })

    // The story's switch goes off under the hub: its budgets are still offered.
    await storeSettings({
      probe_mode_active: false,
      retrievalBudgets: { ...CAPTURED_BUDGETS, lore: 2400 },
    })
    await waitFor(() => expect(opened()).not.toHaveTextContent('Tick Deep'), WAIT)
    await expect(button('Use current budgets')).toBeVisible()

    // Its five are the captured ones.
    await storeSettings({ probe_mode_active: false })
    await waitFor(() => expect(queryButton('Use current budgets')).toBeNull(), WAIT)
  },
}

export const PhoneSimulateRowHasTheTouchFloor: Story = {
  globals: PHONE_390,
  play: async () => {
    await waitForTier('phone', WAIT)
    await enterSimulate()
    await expectActions(['Done', 'Values ↑'])
    for (const action of [button('Done'), settingsLink()!, button('Values ↑')]) {
      await expect(action.offsetHeight).toBeGreaterThanOrEqual(44)
    }
    // The panel is the Sheet's here.
    await expect(budgetInput('entities')).toBeNull()
  },
}

const valuesRoute = stubNavigation(true)
const valuesSheet = () =>
  screen.getByRole('dialog', { name: t('diagnostics:probe.simulate.sheet.title') })

/** Portaled, the values Sheet would paint over a screen pushed on top of the hub. */
export const ACoveredHubClosesItsValuesSheet: Story = {
  globals: PHONE_390,
  beforeEach: () => {
    valuesRoute.reset(true)
  },
  decorators: [
    (Story) => (
      <NavigationContext.Provider value={valuesRoute.value as never}>
        <Story />
      </NavigationContext.Provider>
    ),
  ],
  play: async () => {
    await waitForTier('phone', WAIT)
    await enterSimulate()
    await userEvent.click(button('Values ↑'))
    await expectShown(valuesSheet)
    await sheetAtRest()
    await expect(
      within(valuesSheet()).getByTestId('probe-value-retrievalBudgets.lore'),
    ).toBeVisible()

    valuesRoute.emit('blur')
    await expectNoDialog()
    valuesRoute.emit('focus')
    await pause(REST_MS)
    await expect(screen.queryByRole('dialog')).toBeNull()
    // The step stood through it.
    await expect(actions()).toEqual(['Done', 'Values ↑'])
  },
}

/** A Sheet closed by the window widening stays shut when it narrows; a press opens one again. */
export const TheValuesSheetEndsWithTheTier: Story = {
  globals: PHONE_390,
  play: async () => {
    // Storybook's own page can't resize the window.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser === null) return
    const { innerWidth, innerHeight } = window
    try {
      await waitForTier('phone', WAIT)
      await enterSimulate()
      await openValues()

      await browser.page.viewport(1200, innerHeight)
      await waitForTier('desktop', WAIT)
      await expectNoDialog()
      await expect(budgetInput('entities')).toBeVisible()

      await browser.page.viewport(innerWidth, innerHeight)
      await waitForTier('phone', WAIT)
      await pause(REST_MS)
      await expect(screen.queryByRole('dialog')).toBeNull()
      await openValues()
    } finally {
      await browser.page.viewport(innerWidth, innerHeight)
    }
  },
}

const settingsLine = () => screen.queryByTestId('probe-settings-line')
const settingsToggle = () => within(settingsLine()!).getByRole('button')
const expectSettingsOpen = (open: boolean) =>
  waitFor(() => expect(settingsToggle()).toHaveAttribute('aria-expanded', String(open)), WAIT)

async function loadOneChangedBudget(): Promise<() => void> {
  const captured = settingsAsCaptured(lightCapturePayload())
  const retrievalBudgets = { ...captured.retrievalBudgets, threads: 350 }
  await rehydrateStories(
    storiesDb([
      {
        id: 'story_tower',
        title: 'The Tower of Aria',
        settings: { ...captured, retrievalBudgets },
      },
    ]),
  )
  return () => storiesStore.__reset()
}

/** What changed since stands over inspect's actions, and simulate has no room for it. */
export const TheSettingsLineIsInspectsAlone: Story = {
  beforeEach: loadOneChangedBudget,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(
      () => expect(settingsLine()).toHaveTextContent('1 setting has changed since this capture'),
      WAIT,
    )
    const line = box(settingsLine()!)
    await expect(line.top).toBeGreaterThanOrEqual(
      box(within(header()).getByText(`“${WORDS}”`)).bottom,
    )
    await expect(line.bottom).toBeLessThanOrEqual(box(button('Simulate')).top)

    await userEvent.click(button('Simulate'))
    await findButton('Done')
    await expect(settingsLine()).toBeNull()

    await userEvent.click(button('Done'))
    await findButton('Simulate')
    await expect(settingsLine()).toBeVisible()
  },
}

/** Its open state is one of the view's keys: a group and a visit to simulate leave it as it was. */
export const AnOpenSettingsLineStaysOpen: Story = {
  beforeEach: loadOneChangedBudget,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await waitFor(() => expect(settingsLine()).toBeVisible(), WAIT)
    await userEvent.click(settingsToggle())
    await expectSettingsOpen(true)

    await userEvent.click(factions())
    await expectFactions(true)
    await expectSettingsOpen(true)
    await expect(within(settingsLine()!).getByRole('table')).toBeVisible()

    await userEvent.click(button('Simulate'))
    await userEvent.click(await findButton('Done'))
    await findButton('Simulate')
    await expectSettingsOpen(true)
  },
}
