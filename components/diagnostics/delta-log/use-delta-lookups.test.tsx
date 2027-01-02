// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { resolveCalendar } from '@/lib/calendar'
import { logger } from '@/lib/diagnostics'
import type { DeltaLookups, DeltaRefIds } from '@/lib/history'
import { diagnosticsHubStore } from '@/lib/stores'

import { __setDeltaLogReads, type DeltaLogReads } from './reads'
import { DELTA_LOG_REFRESH_MS } from './use-delta-log-refresh'
import { useDeltaLookups } from './use-delta-lookups'

// The real package reaches react-native's Flow source.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type ReadLookups = DeltaLogReads['lookups']
type Refs = ReadonlyMap<string, DeltaRefIds>

const refsOf = (entityIds: readonly string[], entries: readonly string[] = []): DeltaRefIds => ({
  targets: entityIds.map((id) => ({ table: 'entities', id })),
  rows: [],
  entries,
  chapters: [],
})

const answerTo = (refs: DeltaRefIds, nameOf: (id: string) => string): DeltaLookups => ({
  targetNames: new Map(refs.targets.map(({ table, id }) => [`${table}:${id}`, nameOf(id)])),
  viewers: new Map(),
  rowNames: new Map(),
  entryLabels: new Map(refs.entries.map((id) => [id, nameOf(id)])),
  chapterLabels: new Map(),
  clock: null,
})

const clockOf = (era: string): DeltaLookups['clock'] => ({
  calendar: resolveCalendar(STORY_DEFINITION.calendarSystemId),
  origin: STORY_DEFINITION.worldTimeOrigin,
  flips: [{ at_worldtime: 0, era_name: era }],
})

function readsAnswering(nameOf: (id: string, branchId: string) => string) {
  const lookups = vi.fn<ReadLookups>(async (branchId, refs) =>
    answerTo(refs, (id) => nameOf(id, branchId)),
  )
  __setDeltaLogReads({ lookups })
  return lookups
}

/** Reads that wait: `land[n](name)` answers the n-th with every id called `name`. */
function readsHeld() {
  const land: ((name: string) => Promise<void>)[] = []
  const fail: ((message: string) => Promise<void>)[] = []
  const lookups = vi.fn<ReadLookups>((_branchId, refs) => {
    const read = Promise.withResolvers<DeltaLookups>()
    land.push((name) => act(async () => read.resolve(answerTo(refs, () => name))))
    fail.push((message) => act(async () => read.reject(new Error(message))))
    return read.promise
  })
  __setDeltaLogReads({ lookups })
  return { lookups, land, fail }
}

const renderLookups = (refs: Refs) =>
  renderHook((props: { refs: Refs }) => useDeltaLookups(props.refs), { initialProps: { refs } })

const namesOn = (held: ReadonlyMap<string, DeltaLookups>, branchId: string) =>
  Object.fromEntries(held.get(branchId)?.targetNames ?? [])

/** The hub regaining focus, one of the refresh's triggers, and the wait that follows a burst. */
async function refresh(): Promise<void> {
  act(() => diagnosticsHubStore.bumpFocusTick())
  await flushReads(DELTA_LOG_REFRESH_MS)
}

afterEach(() => {
  cleanup()
  __setDeltaLogReads()
  diagnosticsHubStore.reset()
  vi.restoreAllMocks()
})

describe('useDeltaLookups', () => {
  it('reads each branch once, for its own ids, all of them at once', async () => {
    const lookups = readsAnswering((id, branchId) => `${id} on ${branchId}`)
    const { result } = renderLookups(
      new Map([
        ['br_main', refsOf(['ent_kael'])],
        ['br_fork', refsOf(['ent_kael', 'ent_aria'])],
      ]),
    )
    expect(result.current.size).toBe(0)
    expect(lookups).toHaveBeenCalledTimes(2)

    await waitFor(() => expect(result.current.size).toBe(2))
    expect(namesOn(result.current, 'br_main')).toEqual({
      'entities:ent_kael': 'ent_kael on br_main',
    })
    expect(namesOn(result.current, 'br_fork')).toEqual({
      'entities:ent_kael': 'ent_kael on br_fork',
      'entities:ent_aria': 'ent_aria on br_fork',
    })
    expect(lookups).toHaveBeenCalledTimes(2)
  })

  it('loads only the ids a branch has not answered, and keeps the rest', async () => {
    const lookups = readsAnswering((id) => id.toUpperCase())
    const { result, rerender } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    await waitFor(() => expect(result.current.size).toBe(1))

    rerender({ refs: new Map([['br_main', refsOf(['ent_kael', 'ent_aria'], ['entry_12'])]]) })
    await waitFor(() =>
      expect(namesOn(result.current, 'br_main')).toEqual({
        'entities:ent_kael': 'ENT_KAEL',
        'entities:ent_aria': 'ENT_ARIA',
      }),
    )
    expect(result.current.get('br_main')?.entryLabels.get('entry_12')).toBe('ENTRY_12')
    expect(lookups.mock.calls[1]).toEqual(['br_main', refsOf(['ent_aria'], ['entry_12'])])

    // Every id answered: a fresh map of the same ids asks for nothing.
    rerender({ refs: new Map([['br_main', refsOf(['ent_aria'])]]) })
    await flushReads()
    expect(lookups).toHaveBeenCalledTimes(2)
  })

  it('asks for nothing twice while a read is in flight, then for the rest', async () => {
    const { lookups, land } = readsHeld()
    const { result, rerender } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    rerender({ refs: new Map([['br_main', refsOf(['ent_kael', 'ent_aria'])]]) })
    expect(lookups).toHaveBeenCalledTimes(1)

    await land[0]('first')
    await waitFor(() => expect(lookups).toHaveBeenCalledTimes(2))
    expect(lookups.mock.calls[1]).toEqual(['br_main', refsOf(['ent_aria'])])

    await land[1]('second')
    expect(namesOn(result.current, 'br_main')).toEqual({
      'entities:ent_kael': 'first',
      'entities:ent_aria': 'second',
    })
  })

  it('reloads every id asked for on a refresh, showing the old answer until it lands', async () => {
    const { lookups, land } = readsHeld()
    const { result, rerender } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    await land[0]('Kael')
    rerender({ refs: new Map([['br_main', refsOf(['ent_kael', 'ent_aria'])]]) })
    await land[1]('Aria')

    await refresh()
    expect(lookups).toHaveBeenCalledTimes(3)
    expect(lookups.mock.calls[2]).toEqual(['br_main', refsOf(['ent_kael', 'ent_aria'])])
    expect(namesOn(result.current, 'br_main')).toEqual({
      'entities:ent_kael': 'Kael',
      'entities:ent_aria': 'Aria',
    })

    await land[2]('renamed')
    expect(namesOn(result.current, 'br_main')).toEqual({
      'entities:ent_kael': 'renamed',
      'entities:ent_aria': 'renamed',
    })
  })

  it('swaps the whole answer in after a refresh, the clock with it', async () => {
    let era = 'Old Reckoning'
    __setDeltaLogReads({
      lookups: async (_branchId, refs) => ({
        ...answerTo(refs, (id) => id),
        clock: clockOf(era),
      }),
    })
    const { result, rerender } = renderLookups(
      new Map([['br_main', refsOf(['ent_kael', 'ent_aria'])]]),
    )
    await waitFor(() => expect(result.current.size).toBe(1))

    rerender({ refs: new Map([['br_main', refsOf(['ent_kael'])]]) })
    era = 'New Reckoning'
    await refresh()

    await waitFor(() =>
      expect(namesOn(result.current, 'br_main')).toEqual({ 'entities:ent_kael': 'ent_kael' }),
    )
    expect(result.current.get('br_main')?.clock?.flips).toEqual([
      { at_worldtime: 0, era_name: 'New Reckoning' },
    ])
  })

  it('reads a branch again that was away during a refresh, and only then', async () => {
    const { lookups, land } = readsHeld()
    const main = new Map([['br_main', refsOf(['ent_kael'])]])
    const both = new Map([...main, ['br_fork', refsOf(['ent_kael'])]])
    const { result, rerender } = renderLookups(both)
    await land[0]('Kael')
    await land[1]('Vex')

    rerender({ refs: main })
    rerender({ refs: both })
    expect(lookups).toHaveBeenCalledTimes(2)

    rerender({ refs: main })
    await refresh()
    await land[2]('Kael')
    expect(lookups).toHaveBeenCalledTimes(3)

    rerender({ refs: both })
    expect(lookups).toHaveBeenCalledTimes(4)
    expect(lookups.mock.calls[3]).toEqual(['br_fork', refsOf(['ent_kael'])])
    expect(namesOn(result.current, 'br_fork')).toEqual({ 'entities:ent_kael': 'Vex' })
    await land[3]('Vex renamed')
    expect(namesOn(result.current, 'br_fork')).toEqual({ 'entities:ent_kael': 'Vex renamed' })
  })

  it('lets a read land that a newer refresh overtook, then reads once more', async () => {
    const { lookups, land } = readsHeld()
    const { result } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    await land[0]('first')
    await refresh()
    await refresh()
    await refresh()
    expect(lookups).toHaveBeenCalledTimes(2)

    await land[1]('overtaken')
    expect(namesOn(result.current, 'br_main')).toEqual({ 'entities:ent_kael': 'overtaken' })
    expect(lookups).toHaveBeenCalledTimes(3)
    await land[2]('newest')
    expect(namesOn(result.current, 'br_main')).toEqual({ 'entities:ent_kael': 'newest' })
    expect(lookups).toHaveBeenCalledTimes(3)
  })

  it("reads again once every branch's read has landed, for the ids asked for meanwhile too", async () => {
    const { lookups, land } = readsHeld()
    const { rerender } = renderLookups(
      new Map([
        ['br_main', refsOf(['ent_kael'])],
        ['br_fork', refsOf(['ent_kael'])],
      ]),
    )
    await refresh()
    rerender({
      refs: new Map([
        ['br_main', refsOf(['ent_kael', 'ent_aria'])],
        ['br_fork', refsOf(['ent_kael'])],
      ]),
    })
    await land[0]('Kael')
    expect(lookups).toHaveBeenCalledTimes(2)

    await land[1]('Vex')
    expect(lookups.mock.calls.slice(2)).toEqual([
      ['br_main', refsOf(['ent_kael', 'ent_aria'])],
      ['br_fork', refsOf(['ent_kael'])],
    ])
  })

  it('logs a failed read that a newer refresh overtook, and reads again', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { lookups, land, fail } = readsHeld()
    const { result } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    await refresh()
    expect(lookups).toHaveBeenCalledTimes(1)

    await fail[0]('database is locked')
    expect(error).toHaveBeenCalledTimes(1)
    expect(lookups).toHaveBeenCalledTimes(2)
    await land[1]('Kael')
    expect(namesOn(result.current, 'br_main')).toEqual({ 'entities:ent_kael': 'Kael' })
  })

  it('keeps the old answer when the read after a refresh fails', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { land, fail } = readsHeld()
    const { result } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    await land[0]('Kael')

    await refresh()
    await fail[1]('database is locked')

    expect(namesOn(result.current, 'br_main')).toEqual({ 'entities:ent_kael': 'Kael' })
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('logs a failed read once and leaves its ids unanswered until the next refresh', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const lookups = vi
      .fn<ReadLookups>(async (_branchId, refs) => answerTo(refs, () => 'Kael'))
      .mockRejectedValueOnce(new Error('database is locked'))
    __setDeltaLogReads({ lookups })
    const { result, rerender } = renderLookups(new Map([['br_main', refsOf(['ent_kael'])]]))
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))

    rerender({ refs: new Map([['br_main', refsOf(['ent_kael', 'ent_aria'])]]) })
    await flushReads()
    expect(lookups).toHaveBeenCalledTimes(1)
    expect(result.current.size).toBe(0)

    await refresh()
    await waitFor(() =>
      expect(namesOn(result.current, 'br_main')).toEqual({
        'entities:ent_kael': 'Kael',
        'entities:ent_aria': 'Kael',
      }),
    )
    expect(error.mock.calls).toEqual([
      ['app.delta_lookups_failed', { branchId: 'br_main', error: 'database is locked' }],
    ])
  })

  it('does not ask again at once for an id its answer left out', async () => {
    const lookups = vi.fn<ReadLookups>(async () => answerTo(refsOf(['ent_kael']), () => 'Kael'))
    __setDeltaLogReads({ lookups })
    const { result } = renderLookups(new Map([['br_main', refsOf(['ent_kael', 'ent_aria'])]]))
    await waitFor(() => expect(result.current.size).toBe(1))
    await flushReads()
    expect(lookups).toHaveBeenCalledTimes(1)
    expect(namesOn(result.current, 'br_main')).toEqual({ 'entities:ent_kael': 'Kael' })
  })
})
