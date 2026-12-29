// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode, Ref } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'
import { createQueryClient } from '@/lib/cache'
import { db, type ProbeCapturePayload } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  buildCaptureSummary,
  compressPayload,
  decodeCapture,
  decodeCaptureColumns,
  type CaptureRow,
} from '@/lib/probe'
import {
  diagnosticsHubStore,
  EMPTY_SIMULATION,
  rehydrateStories,
  storiesStore,
  withCaptureOpen,
  withSimulateEntered,
  withSimulateLeft,
  type ProbeOpenCapture,
} from '@/lib/stores'
import { toast } from '@/lib/toast'

import { CaptureHeader, CaptureHeaderView, headerFields } from './capture-header'
import { captureRowOf } from './fixtures/build-capture'
import { settingsAsCaptured } from './fixtures/captured-settings'
import { CAPTURES } from './fixtures/captures'
import { lightCapturePayload, lightCaptureRow } from './fixtures/light-capture'
import type { SettingsLineProps } from './simulate/settings-line'
import type { OpenedCaptureRead } from './use-opened-capture'
import { useStandingFacts } from './use-standing-replies'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import type { EntryLink } from '../delta-log/use-entry-link'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'
import { storiesDb } from '../stories/stories-db'

// Stubbed: the real package reaches react-native's Flow source, and the rest is chrome or a router
// the unit bundler can't load.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
const tier = vi.hoisted((): { now: Tier } => ({ now: 'desktop' }))
const platform = vi.hoisted((): { os: 'web' | 'android' } => ({ os: 'web' }))
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      get OS() {
        return platform.os
      },
    },
  }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.now }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/chip', () => ({
  Chip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/tag', () => ({
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({
  // Takes a press while disabled: the header must not rest on the button to refuse one.
  Button: ({
    children,
    onPress,
    ref,
    disabled,
    disabledReason,
  }: {
    children: ReactNode
    onPress: () => void
    ref?: Ref<HTMLButtonElement>
    disabled?: boolean
    disabledReason?: string
  }) => (
    <button
      ref={ref}
      onClick={onPress}
      aria-disabled={disabled}
      title={disabled ? disabledReason : undefined}
    >
      {children}
    </button>
  ),
}))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
const settingsLink = vi.hoisted(() => {
  const press = vi.fn<() => void>()
  return { press, hook: vi.fn((_storyId: string) => press) }
})
vi.mock('./use-story-settings-link', () => ({ useStorySettingsLink: settingsLink.hook }))
// Its two view functions alone: the barrel's sections are chrome.
vi.mock('./sections', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('./sections/expanded')
  return { isExpanded: actual.isExpanded, toggleExpanded: actual.toggleExpanded }
})
// Its own stories cover it. Which values it is handed, and when, is under test here.
vi.mock('./simulate/settings-line', () => ({
  SETTINGS_KEY: 'settings',
  SettingsLine: ({ drift, open, onToggle }: SettingsLineProps) => (
    <button aria-expanded={open} onClick={onToggle}>
      {`Settings line: ${[
        ...drift.rows.map(({ key }) => key),
        ...(drift.storyUnreadable ? ['unreadable'] : []),
      ].join(', ')}`}
    </button>
  ),
}))
vi.mock('../action-id-chip', () => ({
  ActionIdChip: ({ actionId, onPress }: { actionId: string; onPress: () => void }) => (
    <button onClick={onPress}>{`Turn ${actionId}`}</button>
  ),
}))
vi.mock('../entry-ref', () => ({
  EntryRef: ({ label }: { label: string }) => <span>{label}</span>,
}))
const entryLink = vi.hoisted(() => vi.fn<EntryLink>())
vi.mock('../delta-log/use-entry-link', () => ({ useEntryLink: () => entryLink }))
// Closes itself after its confirm, as the real dialog does.
vi.mock('@/components/compounds/delete-confirm-dialog', () => ({
  DeleteConfirmDialog: ({
    open,
    onConfirm,
    onOpenChange,
  }: {
    open: boolean
    onConfirm: () => void
    onOpenChange: (open: boolean) => void
  }) =>
    open ? (
      <button
        onClick={() => {
          onConfirm()
          onOpenChange(false)
        }}
      >
        Confirm
      </button>
    ) : null,
}))
// What it says and saves is `opened-capture.stories.tsx`'s; its dialog can't load here.
vi.mock('./export-capture-confirm', () => ({
  ExportCaptureConfirm: ({
    capture,
    onClose,
  }: {
    capture: { id: string } | null
    onClose: () => void
  }) => (capture === null ? null : <button onClick={onClose}>{`Exporting ${capture.id}`}</button>),
}))
const actions = vi.hoisted(() => ({
  deleteProbeCapture: vi.fn<(input: object, ctx: object) => Promise<void>>(),
  clearProbeCaptures: vi.fn<(input: object, ctx: object) => Promise<void>>(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...actions,
}))

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const WORDS = 'Aria reaches for the locked drawer, hesitates, and looks up at Kael.'
const CAPTURED_AT = new Date(2026, 11, 22, 14, 22, 7).getTime()

/** `pc_1` as `captureQuery` gives it: entry #46 of chapter 4, 97 KB. */
function rawRow(damagedSummary?: string, words: string = WORDS): CaptureRow {
  const payload: ProbeCapturePayload = {
    ...lightCapturePayload(),
    action_id: ACTION_ID,
    target_entry_id: 'entry_46',
    entry_number: 46,
    chapter_number: 4,
    action_excerpt: words,
  }
  const [id, branchId, capturedAt, mode, failure, , ...rest] = lightCaptureRow({
    id: 'pc_1',
    branchId: 'br_main',
    capturedAt: CAPTURED_AT,
    actionId: ACTION_ID,
    targetEntryId: 'entry_46',
    summary: damagedSummary ?? JSON.stringify(buildCaptureSummary(payload)),
    payload: compressPayload(payload),
  })
  return [id, branchId, capturedAt, mode, failure, 97_000, ...rest]
}

const readyRead = (row: CaptureRow): OpenedCaptureRead => ({
  status: 'ready',
  columns: decodeCaptureColumns(row),
  capture: decodeCapture(row),
})

const OPEN: ProbeOpenCapture = {
  kind: 'capture',
  branchId: 'br_main',
  captureId: 'pc_1',
  entryNumber: 46,
  simulate: null,
}

const openId = () => {
  const { open } = diagnosticsHubStore.getHub().slots.probe
  return open?.kind === 'capture' ? open.captureId : null
}
const openInSlot = (captureId: string) =>
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId: 'br_main', captureId, entryNumber: 46 }),
  )
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

function renderInHub(ui: ReactNode) {
  const client = createQueryClient()
  return render(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
}

function renderHeader(): void {
  openInSlot('pc_1')
  renderInHub(<CaptureHeader open={OPEN} read={readyRead(rawRow())} onOpenValues={null} />)
}

const turnBoundaries = vi.fn<DeltaLogReads['turnBoundaries']>()

/** Selects a story of one branch, `main`, whose boundaries `turnBoundaries` answers. */
async function pickStory(): Promise<void> {
  __setDeltaLogReads({ turnBoundaries })
  diagnosticsHubStore.__setReads(
    createHubStoryReads({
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
    }),
  )
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

/** The header's `Delete`, confirmed, its action held until `commit`. */
function deleteHeld(): { commit: () => Promise<void> } {
  let commit: () => void = () => {}
  actions.deleteProbeCapture.mockReturnValue(new Promise<void>((resolve) => (commit = resolve)))
  press('Delete')
  press('Confirm')
  return { commit: () => act(async () => commit()) }
}

beforeEach(() => {
  actions.deleteProbeCapture.mockReset()
  actions.deleteProbeCapture.mockResolvedValue(undefined)
  entryLink.mockReset()
  entryLink.mockReturnValue(null)
  turnBoundaries.mockReset()
  turnBoundaries.mockResolvedValue([])
  tier.now = 'desktop'
  platform.os = 'web'
  settingsLink.press.mockClear()
  settingsLink.hook.mockClear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
  storiesStore.__reset()
})

describe('headerFields', () => {
  const COLUMNS = {
    capturedAt: CAPTURED_AT,
    captureMode: 'light',
    storedSize: 97_000,
    actionId: ACTION_ID,
    targetEntryId: 'entry_46',
  }

  it('takes the chapter and the words from a readable summary', () => {
    expect(headerFields(OPEN, readyRead(rawRow()))).toStrictEqual({
      entryNumber: 46,
      chapterNumber: 4,
      excerpt: WORDS,
      ...COLUMNS,
    })
  })

  it("takes them from the payload when the summary is damaged and the payload isn't", () => {
    const read = readyRead(rawRow('x'))
    expect(read).toMatchObject({ columns: { summary: { state: 'damaged' } } })
    expect(headerFields(OPEN, read)).toStrictEqual({
      entryNumber: 46,
      chapterNumber: 4,
      excerpt: WORDS,
      ...COLUMNS,
    })
  })

  it('leaves out what neither can give, and keeps the columns', () => {
    const columns = decodeCaptureColumns(rawRow('x'))
    for (const status of ['older-version', 'damaged'] as const) {
      expect(headerFields(OPEN, { status, columns })).toStrictEqual({
        entryNumber: 46,
        chapterNumber: null,
        excerpt: null,
        ...COLUMNS,
      })
    }
  })

  it('has the entry number alone while the read is out or has failed', () => {
    const alone = {
      entryNumber: 46,
      chapterNumber: null,
      excerpt: null,
      capturedAt: null,
      captureMode: null,
      storedSize: null,
      actionId: null,
      targetEntryId: null,
    }
    expect(headerFields(OPEN, { status: 'loading' })).toStrictEqual(alone)
    expect(headerFields(OPEN, { status: 'failed', retry: () => {} })).toStrictEqual(alone)
  })

  it("keeps the slot's number whatever the capture says", () => {
    const { entryNumber } = headerFields({ ...OPEN, entryNumber: 12 }, readyRead(rawRow()))
    expect(entryNumber).toBe(12)
  })
})

describe('CaptureHeader', () => {
  it('ends a cut excerpt with an ellipsis, and leaves the stored text as it is', () => {
    const stored = `Aria waits.\n${'a'.repeat(108)}`
    const read = readyRead(rawRow(undefined, stored))
    expect(headerFields(OPEN, read).excerpt).toBe(stored)
    renderInHub(<CaptureHeader open={OPEN} read={read} onOpenValues={null} />)
    expect(screen.getByText(`“Aria waits. ${'a'.repeat(108)}…”`)).toBeTruthy()
  })

  it('draws no excerpt line for words that are only space', () => {
    renderInHub(
      <CaptureHeader open={OPEN} read={readyRead(rawRow(undefined, ' \n '))} onOpenValues={null} />,
    )
    expect(screen.queryByText(/“/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
  })

  // A card shows a capture of today by its clock alone.
  it('dates a capture of today, which a card would not', () => {
    render(
      <CaptureHeaderView
        fields={headerFields(OPEN, readyRead(rawRow()))}
        branchName="main"
        tagged={false}
        entryOpen={null}
        nowMs={CAPTURED_AT}
        onRunPress={() => {}}
        simulate={null}
        simulating={null}
        onExport={null}
        settings={null}
        onDelete={() => {}}
      />,
    )
    expect(screen.getByText('22 Dec 14:22:07')).toBeTruthy()
  })

  // Android keeps a dropped label, so a link that turns to text has to be a new view.
  it('draws the entry anew when its link turns to text', () => {
    const view = (entryOpen: (() => void) | null) => (
      <CaptureHeaderView
        fields={headerFields(OPEN, readyRead(rawRow()))}
        branchName="main"
        tagged={false}
        entryOpen={entryOpen}
        nowMs={CAPTURED_AT}
        onRunPress={() => {}}
        simulate={null}
        simulating={null}
        onExport={null}
        settings={null}
        onDelete={() => {}}
      />
    )
    const { rerender } = render(view(() => {}))
    const link = screen.getByText('entry #46')
    rerender(view(null))
    expect(screen.getByText('entry #46')).not.toBe(link)
  })

  it('reads no branch again as it opens beside a list at rest', async () => {
    await pickStory()
    const List = () => {
      useStandingFacts()
      return null
    }
    const tab = (opened: boolean) => (
      <>
        <List />
        {opened ? (
          <CaptureHeader open={OPEN} read={readyRead(rawRow())} onOpenValues={null} />
        ) : null}
      </>
    )
    const { rerender } = renderInHub(tab(false))
    await settle()
    expect(turnBoundaries.mock.calls).toEqual([['br_main']])

    rerender(tab(true))
    await settle()
    expect(screen.getByText('main')).toBeTruthy()
    expect(turnBoundaries).toHaveBeenCalledTimes(1)
  })

  it("links to the capture's own entry on its branch, once that branch's read holds it", async () => {
    await pickStory()
    turnBoundaries.mockResolvedValue([
      {
        entryId: 'entry_46',
        position: 46,
        kind: 'user_action',
        createPosition: 91,
        createActionId: ACTION_ID,
      },
    ])
    renderHeader()
    expect(entryLink).not.toHaveBeenCalled()
    await settle()
    expect(entryLink).toHaveBeenLastCalledWith('br_main', 'entry_46')
  })

  it("opens the capture's run in the inspector", () => {
    const arrive = vi.spyOn(diagnosticsHubStore, 'arrive').mockResolvedValue(undefined)
    renderHeader()
    press(`Turn ${ACTION_ID}`)
    expect(arrive).toHaveBeenCalledExactlyOnceWith({ tab: 'turns', actionId: ACTION_ID }, db)
  })

  it.each<[string, () => OpenedCaptureRead]>([
    ['is being read', () => ({ status: 'loading' })],
    ["couldn't be read", () => ({ status: 'failed', retry: () => {} })],
    [
      'is of an older version',
      () => ({ status: 'older-version', columns: decodeCaptureColumns(rawRow()) }),
    ],
    ['is damaged', () => ({ status: 'damaged', columns: decodeCaptureColumns(rawRow()) })],
  ])('offers no Export while the capture %s', (_state, read) => {
    renderInHub(<CaptureHeader open={OPEN} read={read()} onOpenValues={null} />)
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull()
  })

  it('hands the capture it decoded to the confirm, until that closes', () => {
    renderHeader()
    expect(screen.queryByText('Exporting pc_1')).toBeNull()
    press('Export')
    press('Exporting pc_1')
    expect(screen.queryByText('Exporting pc_1')).toBeNull()
  })

  it('closes the capture once its delete commits, and not before', async () => {
    renderHeader()
    const { focusTick } = diagnosticsHubStore.getHub()
    const { commit } = deleteHeld()
    expect(actions.deleteProbeCapture).toHaveBeenCalledExactlyOnceWith(
      { branchId: 'br_main', captureId: 'pc_1' },
      expect.anything(),
    )
    expect(openId()).toBe('pc_1')

    await commit()
    expect(openId()).toBeNull()
    // By the delete alone: the stubbed action raises no signal, and no focus moved.
    expect(diagnosticsHubStore.getHub().focusTick).toBe(focusTick)
  })

  it('leaves a capture opened while the delete was running', async () => {
    renderHeader()
    const { commit } = deleteHeld()
    act(() => openInSlot('pc_2'))
    await commit()
    expect(openId()).toBe('pc_2')
  })

  it('stays open when its delete fails, which is said and logged', async () => {
    const shown = vi.spyOn(toast, 'error').mockReturnValue('toast-1')
    const lines = (['error', 'warn'] as const).map((level) =>
      vi.spyOn(logger, level).mockImplementation(() => {}),
    )
    actions.deleteProbeCapture.mockRejectedValue(new Error('busy'))
    renderHeader()
    press('Delete')
    press('Confirm')
    await waitFor(() => expect(shown).toHaveBeenCalledTimes(1))
    expect(lines.flatMap((line) => line.mock.calls.map(([kind]) => kind))).toEqual([
      'app.probe_capture_delete_failed',
    ])
    expect(openId()).toBe('pc_1')
  })
})

const LOADING: OpenedCaptureRead = { status: 'loading' }
const FAILED_READ: OpenedCaptureRead = { status: 'failed', retry: () => {} }
const decodedRead = () => readyRead(rawRow())
const failedPassRead = () =>
  readyRead(captureRowOf(CAPTURES.failedAt('knn'), { id: 'pc_1', branchId: 'br_main' }))
const unreadableRead = (status: 'older-version' | 'damaged'): OpenedCaptureRead => ({
  status,
  columns: decodeCaptureColumns(rawRow()),
})

const enterStep = () =>
  diagnosticsHubStore.setSlot('probe', (slot) => withSimulateEntered(slot, 'pc_1'))
const leaveStep = () => diagnosticsHubStore.setSlot('probe', withSimulateLeft)
const stepNow = () => {
  const { open } = diagnosticsHubStore.getHub().slots.probe
  return open?.kind === 'capture' ? open.simulate : null
}

/** The header as the tab draws it, over whatever capture the slot holds open. */
function SlotHeader({
  read,
  onOpenValues,
}: {
  read: OpenedCaptureRead
  onOpenValues: (() => void) | null
}) {
  const open = diagnosticsHubStore.useHub((state) => state.slots.probe.open)
  return open?.kind === 'capture' ? (
    <CaptureHeader open={open} read={read} onOpenValues={onOpenValues} />
  ) : null
}

async function renderInSlot(
  read: OpenedCaptureRead,
  {
    step = false,
    onOpenValues = null,
  }: { step?: boolean; onOpenValues?: (() => void) | null } = {},
): Promise<void> {
  await pickStory()
  openInSlot('pc_1')
  if (step) enterStep()
  renderInHub(<SlotHeader read={read} onOpenValues={onOpenValues} />)
}

/** The action row's buttons, left to right: the run's chip isn't one of them. */
const actionNames = () =>
  screen
    .queryAllByRole('button')
    .map((action) => action.textContent ?? '')
    .filter((name) => !name.startsWith('Turn '))
const linkNow = () => screen.queryByRole('link', { name: 'Story Settings · Memory' })
const INSPECT_ROW = ['Simulate', 'Export', 'Delete']

describe("the header's action row", () => {
  it.each<[string, () => OpenedCaptureRead, string[]]>([
    ['has decoded', decodedRead, INSPECT_ROW],
    ['has decoded and holds a failed pass', failedPassRead, INSPECT_ROW],
    ['is being read', () => LOADING, ['Delete']],
    ["couldn't be read", () => FAILED_READ, ['Delete']],
    ['is of an older version', () => unreadableRead('older-version'), ['Delete']],
    ['is damaged', () => unreadableRead('damaged'), ['Delete']],
  ])("is inspect's while the capture %s", async (_state, read, names) => {
    await renderInSlot(read(), { onOpenValues: () => {} })
    expect(actionNames()).toEqual(names)
    expect(linkNow()).toBeNull()
  })

  it.each<[string, Tier, () => OpenedCaptureRead, string[], boolean]>([
    ['has decoded', 'desktop', decodedRead, ['Done'], true],
    ['has decoded', 'tablet', decodedRead, ['Done'], true],
    ['has decoded', 'phone', decodedRead, ['Done', 'Values ↑'], true],
    ['is being read', 'phone', () => LOADING, ['Done'], false],
    ["couldn't be read", 'phone', () => FAILED_READ, ['Done'], false],
    // The step is about to be dropped, or waits for the hub to be uncovered.
    ['is of an older version', 'phone', () => unreadableRead('older-version'), ['Delete'], false],
    ['is damaged', 'phone', () => unreadableRead('damaged'), ['Delete'], false],
  ])('under a step, while the capture %s, on %s', async (_state, at, read, names, linked) => {
    tier.now = at
    await renderInSlot(read(), { step: true, onOpenValues: () => {} })
    expect(actionNames()).toEqual(names)
    expect(linkNow() !== null).toBe(linked)
  })

  // As over a simulation that found damage, which has no panel.
  it('draws no `Values ↑` for a host that opens none, and keeps the link', async () => {
    tier.now = 'phone'
    await renderInSlot(decodedRead(), { step: true })
    expect(actionNames()).toEqual(['Done'])
    expect(linkNow()).not.toBeNull()
  })

  it('enters simulate on the open capture, and leaves it', async () => {
    await renderInSlot(decodedRead())
    press('Simulate')
    expect(stepNow()).toEqual({ draft: {}, applied: {} })
    expect(actionNames()).toEqual(['Done'])
    press('Done')
    expect(stepNow()).toBeNull()
    expect(actionNames()).toEqual(INSPECT_ROW)
  })

  it('says why a failed capture has nothing to simulate, and enters on no press', async () => {
    await renderInSlot(failedPassRead())
    const simulate = screen.getByRole('button', { name: 'Simulate' })
    expect(simulate.getAttribute('aria-disabled')).toBe('true')
    expect(simulate.title).toBe('A failed capture has no complete ranking to re-run')
    expect(screen.queryByText('A failed capture has no complete ranking to re-run')).toBeNull()
    press('Simulate')
    expect(stepNow()).toBeNull()
  })

  // In a column with its button, a sentence that wide pushes the other two off the button's line.
  it('says why on native under the three buttons of the row, not in with `Simulate`', async () => {
    platform.os = 'android'
    tier.now = 'phone'
    await renderInSlot(failedPassRead())
    const row = screen.getByRole('button', { name: 'Simulate' }).parentElement
    const drawn = Array.from(row?.children ?? [], (part) => [part.tagName, part.textContent])
    expect(drawn).toEqual([
      ['BUTTON', 'Simulate'],
      ['BUTTON', 'Export'],
      ['BUTTON', 'Delete'],
      ['SPAN', 'A failed capture has no complete ranking to re-run'],
    ])
  })

  it("opens the selected story's Story Settings, and the values", async () => {
    tier.now = 'phone'
    const onOpenValues = vi.fn<() => void>()
    await renderInSlot(decodedRead(), { step: true, onOpenValues })
    fireEvent.click(linkNow()!)
    expect(settingsLink.hook).toHaveBeenLastCalledWith('story_tower')
    expect(settingsLink.press).toHaveBeenCalledTimes(1)
    expect(onOpenValues).not.toHaveBeenCalled()
    press('Values ↑')
    expect(onOpenValues).toHaveBeenCalledTimes(1)
  })

  it.each(['Export', 'Delete'])('closes the confirm of %s as the step starts', async (action) => {
    await renderInSlot(decodedRead())
    press(action)
    const confirm = action === 'Export' ? 'Exporting pc_1' : 'Confirm'
    expect(screen.getByRole('button', { name: confirm })).toBeTruthy()
    act(enterStep)
    expect(actionNames()).toEqual(['Done'])
    // Nor does it wait behind the step.
    act(leaveStep)
    expect(actionNames()).toEqual(INSPECT_ROW)
  })

  // The pressed button unmounts, which would drop the focus to the page.
  it.each<[string, () => OpenedCaptureRead, string]>([
    ['has decoded', decodedRead, 'Simulate'],
    ['is being read', () => LOADING, 'Delete'],
  ])('hands the focus on from Done while the capture %s', async (_state, read, next) => {
    await renderInSlot(read(), { step: true })
    press('Done')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: next }))
  })

  it('hands the focus from Simulate to Done, and takes none for a step it did not start', async () => {
    await renderInSlot(decodedRead())
    act(enterStep)
    expect(document.activeElement).toBe(document.body)
    act(leaveStep)
    press('Simulate')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }))
  })

  it('moves no focus for a press on native', async () => {
    platform.os = 'android'
    await renderInSlot(decodedRead())
    press('Simulate')
    expect(actionNames()).toEqual(['Done'])
    expect(document.activeElement).toBe(document.body)
    press('Done')
    expect(document.activeElement).toBe(document.body)
  })

  // Android would go on speaking `Delete` over a button that turned into `Values ↑`.
  it('draws `Values ↑` anew where `Delete` was', async () => {
    tier.now = 'phone'
    await renderInSlot(decodedRead(), { onOpenValues: () => {} })
    const remove = screen.getByRole('button', { name: 'Delete' })
    press('Simulate')
    expect(screen.getByRole('button', { name: 'Values ↑' })).not.toBe(remove)
  })

  it('takes no focus as Back leaves a step that a press started', async () => {
    await renderInSlot(decodedRead())
    press('Simulate')
    act(leaveStep)
    expect(document.activeElement).toBe(document.body)
  })
})

describe('the settings line', () => {
  const line = () => screen.queryByRole('button', { name: /^Settings line/ })
  const slotNow = () => diagnosticsHubStore.getHub().slots.probe
  const captured = () => settingsAsCaptured(lightCapturePayload())
  const threadsChanged = () => ({
    ...captured(),
    retrievalBudgets: { ...captured().retrievalBudgets, threads: 350 },
  })

  async function drawOver(
    settings: unknown,
    {
      read = readyRead(rawRow()),
      open = OPEN,
    }: {
      read?: OpenedCaptureRead
      open?: ProbeOpenCapture
    } = {},
  ): Promise<void> {
    await pickStory()
    await rehydrateStories(storiesDb([{ id: 'story_tower', title: 'The Tower of Aria', settings }]))
    openInSlot('pc_1')
    renderInHub(<CaptureHeader open={open} read={read} onOpenValues={null} />)
  }

  it.each<[string, () => unknown, string]>([
    ['what the story has changed since', threadsChanged, 'retrievalBudgets.threads'],
    ['nothing under the settings it was taken with', captured, ''],
    ['that settings never written are unreadable', () => null, 'unreadable'],
    ["that settings that don't parse are", () => ({ probe_mode_active: true }), 'unreadable'],
  ])('is handed %s', async (_what, settings, handed) => {
    await drawOver(settings())
    expect(line()?.textContent).toBe(`Settings line: ${handed}`)
  })

  it.each<[string, () => Parameters<typeof drawOver>[1]]>([
    ['is being read', () => ({ read: { status: 'loading' } })],
    ["couldn't be read", () => ({ read: { status: 'failed', retry: () => {} } })],
    [
      'is of an older version',
      () => ({ read: { status: 'older-version', columns: decodeCaptureColumns(rawRow()) } }),
    ],
    [
      'is damaged',
      () => ({ read: { status: 'damaged', columns: decodeCaptureColumns(rawRow()) } }),
    ],
    [
      'is of a failed retrieval',
      () => ({
        read: readyRead(
          captureRowOf(CAPTURES.failedAt('knn'), { id: 'pc_1', branchId: 'br_main' }),
        ),
      }),
    ],
    ['is being simulated', () => ({ open: { ...OPEN, simulate: EMPTY_SIMULATION } })],
  ])('is absent while the capture %s', async (_state, over) => {
    await drawOver(threadsChanged(), over())
    expect(line()).toBeNull()
  })

  it("is absent until the story's row is in the store", async () => {
    await pickStory()
    renderHeader()
    expect(line()).toBeNull()
    await act(async () => {
      await rehydrateStories(
        storiesDb([{ id: 'story_tower', title: 'The Tower of Aria', settings: threadsChanged() }]),
      )
    })
    expect(line()).not.toBeNull()
  })

  it('opens and closes by a key of its own, and leaves the other open groups', async () => {
    await drawOver(threadsChanged())
    act(() =>
      diagnosticsHubStore.setSlot('probe', (slot) => ({
        ...slot,
        view: { ...slot.view, expanded: ['scan'] },
      })),
    )
    expect(line()?.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(line()!)
    expect(slotNow().view.expanded).toEqual(['scan', 'settings'])
    expect(line()?.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(line()!)
    expect(slotNow().view.expanded).toEqual(['scan'])
  })

  it('writes nothing once the slot names another capture', async () => {
    await drawOver(threadsChanged())
    act(() => openInSlot('pc_2'))
    const moved = slotNow()
    fireEvent.click(line()!)
    expect(slotNow()).toBe(moved)
  })
})
