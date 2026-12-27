import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import type { Decorator, Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { watchDownloads } from '@/components/compounds/download-probe'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  CAPTURE_VERSION,
  STORY_SETTINGS_DEFAULTS,
  storyDefinitionSchema,
  type ProbeCapturePayload,
} from '@/lib/db'
import { configureDiagnosticsGate, logger } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import { pipelineEventBus } from '@/lib/pipeline'
import { buildCaptureSummary, compressPayload, decodeCaptureColumns } from '@/lib/probe'
import { currentStoryStore, diagnosticsHubStore, withCaptureOpen } from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import { captureRowOf } from './fixtures/build-capture'
import { CAPTURES } from './fixtures/captures'
import { lightCapturePayload, lightCaptureRow } from './fixtures/light-capture'
import { __setProbeReads } from './reads'
import type { HubStackRoute } from '../delta-log/readers-beneath'
import { __setDeltaLogReads } from '../delta-log/reads'
import { HubView } from '../hub-view'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'
import { box } from '../stories/row-frame'
import { stubNavigation } from '../stories/stub-navigation'
import {
  button,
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

// Two of `captureQuery`'s columns.
const CAPTURE_MODE_AT = 3
const STORED_SIZE_AT = 5

/** `pc_1` as `captureQuery` gives it: entry #46 of chapter 4, on `main`, 97 KB. */
function rawRow(over: Parameters<typeof lightCaptureRow>[0] = {}): readonly unknown[] {
  // Here, not at module scope: the light payload is ranked and priced when first asked for.
  const payload: ProbeCapturePayload = {
    ...lightCapturePayload(),
    action_id: ACTION_ID,
    target_entry_id: 'entry_46',
    entry_number: 46,
    chapter_number: 4,
    action_excerpt: WORDS,
  }
  const row = lightCaptureRow({
    id: 'pc_1',
    branchId: 'br_main',
    capturedAt: THIS_YEAR,
    actionId: ACTION_ID,
    targetEntryId: 'entry_46',
    summary: JSON.stringify(buildCaptureSummary(payload)),
    payload: compressPayload(payload),
    ...over,
  })
  return row.map((value, index) => (index === STORED_SIZE_AT ? 97_000 : value))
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
function install(raw: readonly unknown[], boundaries: Boundaries = STANDS): void {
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
const openNow = () => diagnosticsHubStore.getHub().slots.probe.open
const entryLink = () => within(header()).queryByRole('link', { name: ENTRY_LINK })
const exportButton = () => within(header()).queryByRole('button', { name: 'Export' })
const expectPointer = (text: string) =>
  waitFor(() => expect(header()).toHaveTextContent(text), WAIT)

/** Every field, the entry as text, over an empty box: no copy stands for the sections. */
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
    await expect(opened().textContent).toBe(header().textContent)
    await expect(title()).toHaveTextContent('Diagnostics · entry #46')
    // Desktop keeps the hub's rows, and the list waits behind.
    await expect(screen.getByRole('tablist')).toBeVisible()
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
    install(rawRow().map((value, index) => (index === CAPTURE_MODE_AT ? 'deep' : value)))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPointer('22 Dec 14:22:07·deep·97 KB')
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
    pipelineEventBus.emit({ type: 'delta_group_emitted', actions: [], entryId: 'entry_47' })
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

/** An older version says so under a header with what its row alone can give. */
export const WrittenByAnOlderVersion: Story = {
  beforeEach: () => {
    install(rawRow({ summary: JSON.stringify({ capture_version: CAPTURE_VERSION - 1 }) }))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectShown(() => within(opened()).getByText(OLDER))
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

// `pc_1`, opened on entry #46.
const EXPORT_NAME = 'probe-capture-46-1.json'
const EXPORT_WARNING =
  "Saves it as a JSON file. It holds prose from the turn: the latest entries' text, the queries, and the text of the rows that were ranked. Read it before you share it."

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

/** A save that fails says so once, two presses or not, and the capture stays open. */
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
