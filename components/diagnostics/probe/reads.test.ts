import type { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { queryRows } from '@/lib/db'
import {
  decodeCapture,
  decodeCaptureColumns,
  onCapturesChanged,
  writeProbeCapture,
  type CaptureWriteInput,
} from '@/lib/probe'
import { captureInput, seededDb } from '@/lib/probe/__tests__/fixtures'
import { queryAllOf } from '@/lib/retrieval/__tests__/query-all'

import { CAPTURE_ROWS } from './fixtures/capture-rows'
import { lightCaptureRow } from './fixtures/light-capture'
import { __setProbeReads, probeReads } from './reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'

// The app's own goes through the platform bridge, which a test has none of.
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<{ queryRows: typeof queryRows }>()
  return { ...actual, queryRows: vi.fn(actual.queryRows) }
})

afterEach(() => {
  __setProbeReads()
  vi.mocked(queryRows).mockReset()
})

// `st_1` holds `br_a` and `br_b`, `st_2` holds `br_c`; `pc_2` and `pc_3` share a time.
const CAPTURES: readonly Partial<CaptureWriteInput>[] = [
  { id: 'pc_1', branchId: 'br_a', capturedAt: 1000, chapterNumber: 1, entryNumber: 3 },
  { id: 'pc_2', branchId: 'br_a', capturedAt: 2000, chapterNumber: 1, entryNumber: 5 },
  { id: 'pc_3', branchId: 'br_a', capturedAt: 2000, chapterNumber: 1, entryNumber: 7 },
  { id: 'pc_4', branchId: 'br_b', capturedAt: 3000, chapterNumber: 2, entryNumber: 9 },
  { id: 'pc_5', storyId: 'st_2', branchId: 'br_c', capturedAt: 4000, entryNumber: 99 },
]

/** The captures above in a test database, which the port's own reads now run on. */
async function seedCaptures(): Promise<DatabaseSync> {
  const { sqlite, runInTransaction } = await seededDb()
  for (const over of CAPTURES) {
    expect(await writeProbeCapture({ runInTransaction }, captureInput(over))).toBe('written')
  }
  vi.mocked(queryRows).mockImplementation(queryAllOf(sqlite))
  return sqlite
}

const idsOf = (rows: readonly { id: string }[]) => rows.map((row) => row.id)

describe('probeReads', () => {
  it('reads the list and the totals from the app database', async () => {
    await seedCaptures()

    const list = await probeReads.list('br_a')
    expect(idsOf(list)).toEqual(['pc_3', 'pc_2', 'pc_1'])
    expect(list.at(0)?.summary).toMatchObject({ state: 'readable', summary: { entry_number: 7 } })
    const totals = await probeReads.totals('st_1')
    expect(totals.count).toBe(4)
    expect(totals.byBranch.get('br_a')?.count).toBe(3)
    expect(totals.newest).toEqual({ chapterNumber: 2, entryNumber: 9 })
  })

  it('hands over one capture as read, null for one that is not there', async () => {
    await seedCaptures()

    const row = await probeReads.capture('br_a', 'pc_1')

    if (row === null) throw new Error('pc_1 was not read')
    expect(decodeCapture(row).payload.entry_number).toBe(3)
    expect(decodeCaptureColumns(row)).toMatchObject({ id: 'pc_1', targetEntryId: 'ent_1' })
    await expect(probeReads.capture('br_a', 'pc_gone')).resolves.toBeNull()
  })

  it("says whether a branch's capture is there", async () => {
    await seedCaptures()

    await expect(probeReads.exists('br_a', 'pc_1')).resolves.toBe(true)
    await expect(probeReads.exists('br_b', 'pc_1')).resolves.toBe(false)
  })

  // Every capture seeded was taken under `act_1`, for `ent_1`.
  it('finds a capture by its action across the story, and by its entry on its branch', async () => {
    await seedCaptures()

    await expect(probeReads.byAction('st_1', 'act_1')).resolves.toEqual({
      branchId: 'br_b',
      id: 'pc_4',
      targetEntryId: 'ent_1',
    })
    await expect(probeReads.latestForEntry('br_a', 'ent_1')).resolves.toEqual({
      branchId: 'br_a',
      id: 'pc_3',
      targetEntryId: 'ent_1',
    })
    await expect(probeReads.byAction('st_1', 'act_gone')).resolves.toBeNull()
    await expect(probeReads.latestForEntry('br_a', 'ent_gone')).resolves.toBeNull()
  })

  it('rejects a read that has no stand-in, naming it, whatever was swapped in before', async () => {
    __setProbeReads({ list: async () => [CAPTURE_ROWS.default] })
    await expect(probeReads.list('br_main')).resolves.toEqual([CAPTURE_ROWS.default])

    __setProbeReads({})

    await expect(probeReads.list('br_main')).rejects.toThrow('probeReads.list has no stand-in')
    await expect(probeReads.totals('st_1')).rejects.toThrow('probeReads.totals has no stand-in')
    await expect(probeReads.capture('br_main', 'pc_1')).rejects.toThrow(
      'probeReads.capture has no stand-in',
    )
    await expect(probeReads.exists('br_main', 'pc_1')).rejects.toThrow(
      'probeReads.exists has no stand-in',
    )
    await expect(probeReads.byAction('st_1', 'act_1')).rejects.toThrow(
      'probeReads.byAction has no stand-in',
    )
    await expect(probeReads.latestForEntry('br_main', 'entry_46')).rejects.toThrow(
      'probeReads.latestForEntry has no stand-in',
    )
  })

  it('reads the app database again once called with nothing', async () => {
    await seedCaptures()
    __setProbeReads({ list: async () => [CAPTURE_ROWS.default] })

    __setProbeReads()

    expect(idsOf(await probeReads.list('br_b'))).toEqual(['pc_4'])
  })
})

describe('createProbeStoryReads', () => {
  it('answers the list, the totals and the row check as the database does', async () => {
    await seedCaptures()
    const held = [...(await probeReads.list('br_b')), ...(await probeReads.list('br_a'))]

    const { reads } = createProbeStoryReads(held.reverse())

    for (const branchId of ['br_a', 'br_b', 'br_none']) {
      expect(await reads.list(branchId)).toEqual(await probeReads.list(branchId))
    }
    expect(await reads.totals('st_1')).toEqual(await probeReads.totals('st_1'))
    for (const [branchId, id] of [
      ['br_a', 'pc_1'],
      ['br_b', 'pc_1'],
      ['br_a', 'pc_gone'],
    ]) {
      expect(await reads.exists(branchId, id)).toBe(await probeReads.exists(branchId, id))
    }
  })

  it('finds a capture by its action and by its entry as the database does', async () => {
    await seedCaptures()
    const held = [...(await probeReads.list('br_b')), ...(await probeReads.list('br_a'))]
    const { reads } = createProbeStoryReads(held.reverse())

    for (const actionId of ['act_1', 'act_gone']) {
      expect(await reads.byAction('st_1', actionId)).toEqual(
        await probeReads.byAction('st_1', actionId),
      )
    }
    for (const [branchId, entryId] of [
      ['br_a', 'ent_1'],
      ['br_b', 'ent_1'],
      ['br_none', 'ent_1'],
      ['br_a', 'ent_gone'],
    ]) {
      expect(await reads.latestForEntry(branchId, entryId)).toEqual(
        await probeReads.latestForEntry(branchId, entryId),
      )
    }
  })

  it('leaves out the pointer of an oldest capture it cannot read, as the database does', async () => {
    const sqlite = await seedCaptures()
    sqlite.prepare("UPDATE probe_captures SET summary = 'x' WHERE id = 'pc_1'").run()
    const held = [...(await probeReads.list('br_a')), ...(await probeReads.list('br_b'))]

    const totals = await createProbeStoryReads(held).reads.totals('st_1')

    expect(totals).toEqual(await probeReads.totals('st_1'))
    expect(totals.oldest).toBeNull()
    expect(totals.newest).toEqual({ chapterNumber: 2, entryNumber: 9 })
  })

  it('serves the raw row it is handed, and names what is missing for a card with none', async () => {
    const { reads, setCapture } = createProbeStoryReads([CAPTURE_ROWS.default])
    const { branchId, id } = CAPTURE_ROWS.default
    const raw = lightCaptureRow({ id, branchId })

    await expect(reads.capture(branchId, id)).rejects.toThrow('setCapture')
    await expect(reads.capture(branchId, 'pc_gone')).resolves.toBeNull()
    setCapture(id, raw)
    await expect(reads.capture(branchId, id)).resolves.toBe(raw)
    setCapture(id, null)
    await expect(reads.capture(branchId, id)).resolves.toBeNull()
    await expect(reads.exists(branchId, id)).resolves.toBe(true)
  })

  it('lets a raw row stand without a card, until it is deleted or cleared', async () => {
    const { reads, setCapture, setRows, deleteRow } = createProbeStoryReads([])
    const raw = lightCaptureRow({ id: 'pc_alone', branchId: 'br_main' })

    setCapture('pc_alone', raw)
    await expect(reads.exists('br_main', 'pc_alone')).resolves.toBe(true)
    deleteRow('pc_alone')
    await expect(reads.exists('br_main', 'pc_alone')).resolves.toBe(false)
    await expect(reads.capture('br_main', 'pc_alone')).resolves.toBeNull()

    setCapture('pc_alone', raw)
    setRows([])
    await expect(reads.exists('br_main', 'pc_alone')).resolves.toBe(false)
  })

  // The real reads key on the branch and the id together.
  it.each([
    { held: 'beside its card', listed: true },
    { held: 'with no card', listed: false },
  ])('answers for a raw row $held on its own branch alone', async ({ listed }) => {
    await seedCaptures()
    const raw = await probeReads.capture('br_a', 'pc_1')
    const { reads, setCapture } = createProbeStoryReads(listed ? await probeReads.list('br_a') : [])
    setCapture('pc_1', raw)

    for (const branchId of ['br_a', 'br_b']) {
      expect(await reads.capture(branchId, 'pc_1')).toEqual(
        await probeReads.capture(branchId, 'pc_1'),
      )
      expect(await reads.exists(branchId, 'pc_1')).toBe(await probeReads.exists(branchId, 'pc_1'))
    }
  })

  it('fails the one read it is told to, and counts every call', async () => {
    const { reads, setFailing, calls } = createProbeStoryReads([CAPTURE_ROWS.default])

    setFailing('totals', true)
    await expect(reads.totals('story_tower')).rejects.toThrow('the story database is closed')
    await expect(reads.list('br_main')).resolves.toEqual([CAPTURE_ROWS.default])
    setFailing('totals', false)
    await expect(reads.totals('story_tower')).resolves.toMatchObject({ count: 1 })

    expect(calls).toEqual({
      list: 1,
      totals: 2,
      capture: 0,
      exists: 0,
      byAction: 0,
      latestForEntry: 0,
    })
  })

  // A play that changes the rows raises the signal itself, as the writer would.
  it('changes its rows without raising the signal', async () => {
    const heard = vi.fn<() => void>()
    const stop = onCapturesChanged(heard)
    const { reads, addRow, deleteRow, setRows } = createProbeStoryReads([CAPTURE_ROWS.default])

    addRow(CAPTURE_ROWS.deep)
    expect(idsOf(await reads.list('br_main'))).toEqual(['pc_default', 'pc_deep'])
    deleteRow('pc_default')
    expect(idsOf(await reads.list('br_main'))).toEqual(['pc_deep'])
    setRows([CAPTURE_ROWS.failed])
    expect(idsOf(await reads.list('br_main'))).toEqual(['pc_failed'])

    expect(heard).not.toHaveBeenCalled()
    stop()
  })
})

describe('CAPTURE_ROWS', () => {
  // A list of several is keyed by it.
  it('gives each row an id of its own', () => {
    const ids = idsOf(Object.values(CAPTURE_ROWS))

    expect(ids).toHaveLength(9)
    expect(new Set(ids).size).toBe(9)
  })
})
