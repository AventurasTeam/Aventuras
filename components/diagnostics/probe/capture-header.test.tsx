// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { db, type ProbeCapturePayload } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  buildCaptureSummary,
  compressPayload,
  decodeCapture,
  decodeCaptureColumns,
} from '@/lib/probe'
import { diagnosticsHubStore, withCaptureOpen, type ProbeOpenCapture } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { CaptureHeader, CaptureHeaderView, headerFields } from './capture-header'
import { lightCapturePayload, lightCaptureRow } from './fixtures/light-capture'
import type { OpenedCaptureRead } from './use-opened-capture'
import { useStandingFacts } from './use-standing-replies'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import type { EntryLink } from '../delta-log/use-entry-link'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'

// Stubbed: the real package reaches react-native's Flow source, and the rest is chrome or a router
// the unit bundler can't load.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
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
  Button: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => (
    <button onClick={onPress}>{children}</button>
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
const STORED_SIZE_AT = 5

/** `pc_1` as `captureQuery` gives it: entry #46 of chapter 4, 97 KB. */
function rawRow(damagedSummary?: string, words: string = WORDS): readonly unknown[] {
  const payload: ProbeCapturePayload = {
    ...lightCapturePayload(),
    action_id: ACTION_ID,
    target_entry_id: 'entry_46',
    entry_number: 46,
    chapter_number: 4,
    action_excerpt: words,
  }
  const row = lightCaptureRow({
    id: 'pc_1',
    branchId: 'br_main',
    capturedAt: CAPTURED_AT,
    actionId: ACTION_ID,
    targetEntryId: 'entry_46',
    summary: damagedSummary ?? JSON.stringify(buildCaptureSummary(payload)),
    payload: compressPayload(payload),
  })
  return row.map((value, index) => (index === STORED_SIZE_AT ? 97_000 : value))
}

const readyRead = (row: readonly unknown[]): OpenedCaptureRead => ({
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
  renderInHub(<CaptureHeader open={OPEN} read={readyRead(rawRow())} />)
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
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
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
    renderInHub(<CaptureHeader open={OPEN} read={read} />)
    expect(screen.getByText(`“Aria waits. ${'a'.repeat(108)}…”`)).toBeTruthy()
  })

  it('draws no excerpt line for words that are only space', () => {
    renderInHub(<CaptureHeader open={OPEN} read={readyRead(rawRow(undefined, ' \n '))} />)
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
        onExport={null}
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
        onExport={null}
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
        {opened ? <CaptureHeader open={OPEN} read={readyRead(rawRow())} /> : null}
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
    renderInHub(<CaptureHeader open={OPEN} read={read()} />)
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
