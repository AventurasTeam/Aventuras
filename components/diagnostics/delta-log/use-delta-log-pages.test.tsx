// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useLayoutEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  cursorOf,
  type DeltaLogCursor,
  type DeltaLogPage,
  type DeltaLogQuery,
  type DeltaLogScope,
  type DeltaNameMap,
} from '@/lib/history'
import { toast } from '@/lib/toast'

import { __setDeltaLogReads, type DeltaLogReads } from './reads'
import { useDeltaLogPages, type DeltaLogPages, type DeltaLogRequest } from './use-delta-log-pages'
import type { DeltaNameMaps } from './use-delta-name-maps'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'

function delta(logPosition: number): Delta {
  return {
    id: `d_${logPosition}`,
    branchId: 'br_main',
    entryId: null,
    actionId: 'act_1',
    logPosition,
    source: 'user_edit',
    targetTable: 'entities',
    targetId: 'char_kael',
    op: 'update',
    undoPayload: { name: 'Kael' },
    encodingVersion: 1,
    createdAt: logPosition,
  }
}

/** `count` deltas down from `newest`. */
const deltasFrom = (newest: number, count: number): Delta[] =>
  Array.from({ length: count }, (_, i) => delta(newest - i))

function page(rows: Delta[], more = false): DeltaLogPage {
  return { rows, next: more ? cursorOf(rows[rows.length - 1]) : null }
}

const positions = (pages: DeltaLogPages) => pages.rows.map((row) => row.logPosition)

function requestOf(over: Partial<DeltaLogRequest> = {}): DeltaLogRequest {
  return {
    scope: { kind: 'branch', branchId: 'br_main' },
    sources: null,
    tables: null,
    timeRange: 'all',
    actionId: null,
    search: '',
    ...over,
  }
}

type PageCall = {
  query: DeltaLogQuery
  resolve: (page: DeltaLogPage) => void
  reject: (error: Error) => void
}

/**
 * Each page read waits until the test settles it, so answers can land out of order. Counts answer
 * at once, always the same, so a refresh whose rows lack the last loaded one takes it for gone.
 */
function manualPages(over: Partial<DeltaLogReads> = {}): PageCall[] {
  const calls: PageCall[] = []
  __setDeltaLogReads({
    page: (query) =>
      new Promise((resolve, reject) => {
        calls.push({ query, resolve, reject })
      }),
    countThrough: async () => 0,
    ...over,
  })
  return calls
}

/** A branch's log the reads answer from, newest first. */
function fakeLog(size: number) {
  let log = deltasFrom(size, size)
  const reads = {
    page: vi.fn<DeltaLogReads['page']>(async ({ cursor, limit = 50 }) => {
      const from = cursor === null ? 0 : log.findIndex((row) => row.id === cursor.id) + 1
      return page(log.slice(from, from + limit), from + limit < log.length)
    }),
    countThrough: vi.fn<DeltaLogReads['countThrough']>(
      async ({ through }) => log.filter((row) => row.logPosition >= through.logPosition).length,
    ),
  }
  __setDeltaLogReads(reads)
  return {
    ...reads,
    limits: () => reads.page.mock.calls.map(([query]) => query.limit),
    write: (count: number) => {
      log = [...deltasFrom(log[0].logPosition + count, count), ...log]
    },
    drop: (logPosition: number) => {
      log = log.filter((row) => row.logPosition !== logPosition)
    },
  }
}

/** `from` down to `to`, both included. */
const downFrom = (from: number, to: number): number[] =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i)

const NO_MAPS: DeltaNameMaps = async () => new Map()

type Props = { request: DeltaLogRequest | null; version: number; through?: DeltaLogCursor | null }

function setup(props: Partial<Props> = {}, mapsFor: DeltaNameMaps = NO_MAPS) {
  return renderHook(
    ({ request, version, through = null }: Props) =>
      useDeltaLogPages({ request, version, mapsFor, through }),
    { initialProps: { request: requestOf(), version: 0, ...props } },
  )
}

/** Mounts a request and lands its first page. */
async function openOn(
  first: DeltaLogPage,
  request = requestOf(),
  over: Partial<DeltaLogReads> = {},
) {
  const calls = manualPages(over)
  const hook = setup({ request })
  await waitFor(() => expect(calls).toHaveLength(1))
  await act(async () => calls[0].resolve(first))
  expect(hook.result.current.status).toBe('ready')
  return { calls, hook, request }
}

/** Past every promise and effect in flight, so a "no read" check can fail. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

/** A log of 200 with its newest 100 loaded, d_101 the last. */
async function openHundred(request = requestOf()) {
  const log = fakeLog(200)
  const hook = setup({ request })
  await waitFor(() => expect(hook.result.current.status).toBe('ready'))
  await act(async () => hook.result.current.loadMore())
  expect(positions(hook.result.current)).toEqual(downFrom(200, 101))
  const refresh = async (version: number) => {
    hook.rerender({ request, version })
    await flush()
  }
  return { log, hook, refresh }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setDeltaLogReads()
})

describe('useDeltaLogPages', () => {
  it('reads the first page under the request, and the next only on loadMore', async () => {
    const calls = manualPages()
    const request = requestOf({
      sources: ['user_edit'],
      tables: ['entities'],
      actionId: 'act_1',
    })
    const hook = setup({ request })
    expect(hook.result.current).toMatchObject({ rows: [], status: 'loading', hasMore: false })
    await waitFor(() => expect(calls).toHaveLength(1))
    const filters = {
      sources: ['user_edit'],
      tables: ['entities'],
      since: null,
      actionId: 'act_1',
      text: null,
    }
    expect(calls[0].query).toStrictEqual({
      scope: { kind: 'branch', branchId: 'br_main' },
      filters,
      cursor: null,
      limit: 50,
    })
    await act(async () => calls[0].resolve(page([delta(4), delta(3)], true)))
    expect(positions(hook.result.current)).toEqual([4, 3])
    expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: true })
    await flush()
    expect(calls).toHaveLength(1)

    act(() => hook.result.current.loadMore())
    expect(hook.result.current.status).toBe('loading-more')
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1].query).toStrictEqual({
      scope: { kind: 'branch', branchId: 'br_main' },
      filters,
      cursor: { createdAt: 3, logPosition: 3, branchId: 'br_main', id: 'd_3' },
      limit: 50,
    })
    await act(async () => calls[1].resolve(page([delta(2)])))
    expect(positions(hook.result.current)).toEqual([4, 3, 2])
    expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: false })
  })

  it('moves a time range with the clock at each read', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(10_000_000)
    const { calls, hook, request } = await openOn(
      page([delta(4), delta(3)], true),
      requestOf({ timeRange: '5m' }),
    )
    now.mockReturnValue(10_060_000)
    act(() => hook.result.current.loadMore())
    await waitFor(() => expect(calls).toHaveLength(2))
    await act(async () => calls[1].resolve(page([delta(2)])))
    now.mockReturnValue(10_120_000)
    hook.rerender({ request, version: 1 })
    await waitFor(() => expect(calls).toHaveLength(3))

    expect(calls.map(({ query }) => query.filters.since)).toEqual([9_700_000, 9_760_000, 9_820_000])
  })

  it("matches the text on the scope's branches, and asks for no map with spaces alone", async () => {
    const calls = manualPages()
    const names: DeltaNameMap = [{ table: 'entities', id: 'char_kael', name: 'Entity · Kael' }]
    const mapsFor = vi.fn<DeltaNameMaps>(async () => new Map([['br_fork', names]]))
    const hook = setup(
      {
        request: requestOf({
          scope: { kind: 'story', branchIds: ['br_main', 'br_fork'] },
          search: 'ael',
        }),
      },
      mapsFor,
    )
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(mapsFor).toHaveBeenCalledExactlyOnceWith(['br_main', 'br_fork'])
    expect(calls[0].query.filters.text).toMatchObject({
      targets: [{ branchId: 'br_fork', table: 'entities', id: 'char_kael' }],
    })

    hook.rerender({ request: requestOf({ search: '   ' }), version: 0 })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(mapsFor).toHaveBeenCalledTimes(1)
    expect(calls[1].query.filters.text).toBeNull()
  })

  it('shows loading with no rows from the render a request changes in', async () => {
    const { calls, hook } = await openOn(page([delta(4), delta(3)], true))

    hook.rerender({ request: requestOf({ tables: ['lore'] }), version: 0 })

    expect(hook.result.current).toMatchObject({ rows: [], status: 'loading', hasMore: false })
    await waitFor(() => expect(calls).toHaveLength(2))
    await act(async () => calls[1].resolve(page([delta(9)])))
    expect(positions(hook.result.current)).toEqual([9])
  })

  it('reads nothing for a null request, and reads the same request anew after one', async () => {
    const { calls, hook, request } = await openOn(page([delta(4)]))

    hook.rerender({ request: null, version: 0 })
    expect(hook.result.current).toMatchObject({ rows: [], status: 'loading', hasMore: false })
    hook.rerender({ request: null, version: 1 })
    act(() => hook.result.current.loadMore())
    await flush()
    expect(calls).toHaveLength(1)

    hook.rerender({ request, version: 1 })
    expect(hook.result.current).toMatchObject({ rows: [], status: 'loading' })
    await waitFor(() => expect(calls).toHaveLength(2))
    await act(async () => calls[1].resolve(page([delta(5)])))
    expect(positions(hook.result.current)).toEqual([5])
  })

  it('drops a read a null request overtook', async () => {
    const calls = manualPages()
    const hook = setup()
    await waitFor(() => expect(calls).toHaveLength(1))

    hook.rerender({ request: null, version: 0 })
    await act(async () => calls[0].resolve(page([delta(4)])))

    expect(hook.result.current).toMatchObject({ rows: [], status: 'loading' })
  })

  describe('a refresh', () => {
    it('keeps the rows up until those down to the last of them, read again, replace them', async () => {
      const countThrough = vi.fn<DeltaLogReads['countThrough']>(async () => 62)
      const { calls, hook, request } = await openOn(page(deltasFrom(110, 60), true), requestOf(), {
        countThrough,
      })

      hook.rerender({ request, version: 1 })
      expect(hook.result.current.status).toBe('ready')
      expect(hook.result.current.rows).toHaveLength(60)
      await waitFor(() => expect(calls).toHaveLength(2))
      expect(countThrough.mock.calls.map(([query]) => query.through.id)).toEqual(['d_51'])
      expect(calls[1].query).toMatchObject({ cursor: null, limit: 62 })

      await act(async () => calls[1].resolve(page(deltasFrom(112, 62), true)))
      expect(hook.result.current.rows).toHaveLength(62)
      expect(positions(hook.result.current)[0]).toBe(112)
      expect(hook.result.current.hasMore).toBe(true)
      expect(calls).toHaveLength(2)
    })

    it('grows with the writes, so the last loaded row stays', async () => {
      const { log, hook, refresh } = await openHundred()
      log.write(40)
      await refresh(1)
      expect(positions(hook.result.current)).toEqual(downFrom(240, 101))
      log.write(3)
      await refresh(2)
      expect(positions(hook.result.current)).toEqual(downFrom(243, 101))
      expect(log.limits()).toEqual([50, 50, 140, 143])
    })

    it('reads again, under the same floor, when a write between the count and the read pushed the last row out', async () => {
      const { log, hook, refresh } = await openHundred(requestOf({ timeRange: '5m' }))
      const now = vi.spyOn(Date, 'now').mockReturnValue(300_500)
      log.countThrough.mockImplementationOnce(async () => {
        now.mockReturnValue(300_900)
        log.write(7)
        return 100
      })
      await refresh(1)

      expect(positions(hook.result.current)).toEqual(downFrom(207, 101))
      expect(log.limits()).toEqual([50, 50, 100, 107])
      expect(log.countThrough.mock.calls.map(([query]) => query.filters.since)).toEqual([500, 500])
      const refreshed = log.page.mock.calls.slice(2)
      expect(refreshed.map(([query]) => query.filters.since)).toEqual([500, 500])
    })

    it('stops at the last loaded row when rows above it are gone', async () => {
      const { log, hook, refresh } = await openHundred()
      log.drop(150)
      await refresh(1)

      expect(positions(hook.result.current)).toEqual([...downFrom(200, 151), ...downFrom(149, 101)])
      expect(log.limits()).toEqual([50, 50, 99])
      expect(log.countThrough).toHaveBeenCalledTimes(1)
    })

    it('reads as many rows as were loaded once the last of them is gone', async () => {
      const { log, hook, refresh } = await openHundred()
      log.drop(101)
      log.drop(150)
      await refresh(1)

      expect(positions(hook.result.current)).toEqual([
        ...downFrom(200, 151),
        ...downFrom(149, 102),
        100,
        99,
      ])
      expect(log.limits()).toEqual([50, 50, 98, 100])
      expect(log.countThrough).toHaveBeenCalledTimes(2)
    })

    it('reads once down to the place of a gone row when the writes make up for it', async () => {
      const { log, hook, refresh } = await openHundred()
      log.drop(101)
      log.write(5)
      await refresh(1)

      expect(positions(hook.result.current)).toEqual(downFrom(205, 102))
      expect(log.limits()).toEqual([50, 50, 104])
    })

    it('reads a whole page once every loaded row is gone', async () => {
      const log = fakeLog(3)
      const request = requestOf()
      const hook = setup({ request })
      await waitFor(() => expect(hook.result.current.rows).toHaveLength(3))
      for (const position of [3, 2, 1]) log.drop(position)
      for (const version of [1, 2]) {
        hook.rerender({ request, version })
        await flush()
      }

      expect(hook.result.current).toMatchObject({ rows: [], status: 'ready', hasMore: false })
      expect(log.limits()).toEqual([50, 50, 50])
    })

    it('reads once when the time range has moved past the last loaded row', async () => {
      const now = vi.spyOn(Date, 'now').mockReturnValue(300_000)
      const log = createDeltaLogStoryReads(deltasFrom(200, 200))
      const countThrough = vi.fn(log.reads.countThrough)
      __setDeltaLogReads({ ...log.reads, countThrough })
      const request = requestOf({ timeRange: '5m' })
      const hook = setup({ request })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      await act(async () => hook.result.current.loadMore())
      expect(positions(hook.result.current)).toEqual(downFrom(200, 101))

      now.mockReturnValue(300_120)
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(hook.result.current.rows).toHaveLength(81))
      await flush()
      expect(positions(hook.result.current)).toEqual(downFrom(200, 120))
      expect(hook.result.current.hasMore).toBe(false)
      expect(log.pageQueries.map((query) => query.limit)).toEqual([50, 50, 81])
      expect(countThrough).toHaveBeenCalledTimes(1)
    })

    const SCOPES = [
      {
        name: 'one branch',
        scope: { kind: 'branch', branchId: 'br_main' } as const,
        order: (newest: number) => downFrom(newest, 1).map((n) => `br_main:d_${n}`),
        afterRefresh: 90,
        lastLoaded: 'br_main:d_51',
      },
      {
        // The top row has no copy, so the fiftieth is the fork's copy and its twin comes next.
        name: 'every branch, the copies of one delta split by the page',
        scope: { kind: 'story', branchIds: ['br_main', 'br_fork'] } as const,
        order: (newest: number) => [
          ...downFrom(newest, 100).map((n) => `br_main:d_${n}`),
          ...downFrom(99, 1).flatMap((n) => [`br_fork:d_${n}`, `br_main:d_${n}`]),
        ],
        afterRefresh: 90,
        lastLoaded: 'br_fork:d_75',
      },
    ]

    it.each(SCOPES)(
      'runs a loadMore pressed meanwhile with no gap and no repeat, on $name',
      async ({ scope, order, afterRefresh, lastLoaded }) => {
        const forked = deltasFrom(99, 99).map((row) => ({ ...row, branchId: 'br_fork' }))
        const log = createDeltaLogStoryReads([...deltasFrom(100, 100), ...forked])
        const held = Promise.withResolvers<void>()
        let hold = false
        __setDeltaLogReads({
          ...log.reads,
          page: async (query) => {
            const answer = await log.reads.page(query)
            if (hold && query.cursor === null) await held.promise
            return answer
          },
        })
        const keys = () => hook.result.current.rows.map((row) => `${row.branchId}:${row.id}`)
        const request = requestOf({ scope })
        const hook = setup({ request })
        await waitFor(() => expect(hook.result.current.status).toBe('ready'))
        expect(keys()).toEqual(order(100).slice(0, 50))
        expect(keys().at(-1)).toBe(lastLoaded)

        log.setRows([...deltasFrom(140, 140), ...forked])
        hold = true
        hook.rerender({ request, version: 1 })
        await flush()
        act(() => hook.result.current.loadMore())
        expect(hook.result.current.status).toBe('loading-more')
        await flush()
        expect(log.pageQueries.map((query) => query.limit)).toEqual([50, afterRefresh])

        await act(async () => held.resolve())
        await waitFor(() => expect(hook.result.current.status).toBe('ready'))
        expect(keys()).toEqual(order(140).slice(0, afterRefresh + 50))
      },
    )

    /** 50 rows loaded in `scope`, over a log a row lands in between each of three counts and its read. */
    async function openUnderWrites(scope: DeltaLogScope) {
      const forked = deltasFrom(99, 99).map((row) => ({ ...row, branchId: 'br_fork' }))
      const log = createDeltaLogStoryReads([...deltasFrom(100, 100), ...forked])
      let newest = 100
      __setDeltaLogReads({
        ...log.reads,
        countThrough: async (query) => {
          const counted = await log.reads.countThrough(query)
          if (newest < 103) {
            newest += 1
            log.setRows([...deltasFrom(newest, newest), ...forked])
          }
          return counted
        },
      })
      const request = requestOf({ scope })
      const hook = setup({ request })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      return {
        hook,
        keys: () => hook.result.current.rows.map((row) => `${row.branchId}:${row.id}`),
        limits: () => log.pageQueries.map((query) => query.limit),
        refresh: (version: number) => hook.rerender({ request, version }),
      }
    }

    it.each(SCOPES)(
      'keeps its rows when writes push the last one out of every read, on $name',
      async ({ scope, order, lastLoaded }) => {
        const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
        const { hook, keys, limits, refresh } = await openUnderWrites(scope)
        const before = hook.result.current.rows
        refresh(1)
        await flush()

        expect(limits()).toEqual([50, 50, 51, 52])
        expect(keys()).toEqual(order(100).slice(0, 50))
        expect(keys().at(-1)).toBe(lastLoaded)
        expect(hook.result.current.rows).toBe(before)
        expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: true })
        expect(error).not.toHaveBeenCalled()

        refresh(2)
        await flush()
        expect(keys()).toEqual(order(103).slice(0, 53))
        expect(keys().at(-1)).toBe(lastLoaded)
      },
    )

    it.each(SCOPES)(
      'runs a loadMore pressed meanwhile from the rows it kept, on $name',
      async ({ scope, order }) => {
        const { hook, keys, limits, refresh } = await openUnderWrites(scope)
        refresh(1)
        act(() => hook.result.current.loadMore())
        expect(hook.result.current.status).toBe('loading-more')
        await flush()

        expect(limits()).toEqual([50, 50, 51, 52, 50])
        expect(keys()).toEqual(order(100).slice(0, 100))
        expect(hook.result.current.status).toBe('ready')

        refresh(2)
        await flush()
        expect(keys()).toEqual(order(103).slice(0, 103))
      },
    )

    it('takes the last row for gone once the count holds after its last read', async () => {
      const { log, hook, refresh } = await openHundred()
      log.drop(101)
      for (const counted of [99, 100]) {
        log.countThrough.mockImplementationOnce(async () => {
          log.write(1)
          return counted
        })
      }
      await refresh(1)

      expect(log.limits()).toEqual([50, 50, 99, 100, 101])
      expect(positions(hook.result.current)).toEqual(downFrom(202, 102))
    })

    it('reads a whole page when fewer rows are loaded', async () => {
      const { calls, hook, request } = await openOn(page([delta(4)]))
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))
      expect(calls[1].query.limit).toBe(50)
    })

    it('runs a loadMore pressed meanwhile once it lands, from its own last row', async () => {
      const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))

      act(() => hook.result.current.loadMore())
      expect(hook.result.current.status).toBe('loading-more')
      await flush()
      expect(calls).toHaveLength(2)

      await act(async () => calls[1].resolve(page([delta(5), delta(4)], true)))
      await waitFor(() => expect(calls).toHaveLength(3))
      expect(calls[2].query.cursor?.id).toBe('d_4')
      await act(async () => calls[2].resolve(page([delta(3)])))
      expect(positions(hook.result.current)).toEqual([5, 4, 3])
      expect(hook.result.current.status).toBe('ready')
    })

    it('runs a loadMore it overtook again, dropping the page read before it', async () => {
      const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
      act(() => hook.result.current.loadMore())
      await waitFor(() => expect(calls).toHaveLength(2))

      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(3))
      await act(async () => calls[1].resolve(page([delta(2)])))
      expect(positions(hook.result.current)).toEqual([4, 3])
      await act(async () => calls[2].resolve(page([delta(5), delta(4)], true)))
      await waitFor(() => expect(calls).toHaveLength(4))
      expect(calls[3].query.cursor?.id).toBe('d_4')
      await act(async () => calls[3].resolve(page([delta(3)])))
      expect(positions(hook.result.current)).toEqual([5, 4, 3])
    })

    it('pages on from its own last row for a press before its rows render', async () => {
      const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))

      // Nothing renders until the act ends, so the press comes from the last render's button.
      await act(async () => {
        calls[1].resolve(page([delta(6), delta(5)], true))
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(positions(hook.result.current)).toEqual([4, 3])
        hook.result.current.loadMore()
      })

      await waitFor(() => expect(calls).toHaveLength(3))
      expect(calls[2].query.cursor?.id).toBe('d_5')
      await act(async () => calls[2].resolve(page([delta(4), delta(3)])))
      expect(positions(hook.result.current)).toEqual([6, 5, 4, 3])
    })

    it('hands a queued loadMore on to the refresh that overtakes it', async () => {
      const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))
      act(() => hook.result.current.loadMore())
      hook.rerender({ request, version: 2 })
      await waitFor(() => expect(calls).toHaveLength(3))

      await act(async () => calls[1].resolve(page([delta(5), delta(4)], true)))
      expect(positions(hook.result.current)).toEqual([4, 3])
      expect(calls).toHaveLength(3)
      await act(async () => calls[2].resolve(page([delta(6), delta(5)], true)))
      await waitFor(() => expect(calls).toHaveLength(4))
      expect(calls[3].query.cursor?.id).toBe('d_5')
    })

    it('keeps the rows when it fails, logs it, and still runs a queued loadMore', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))
      act(() => hook.result.current.loadMore())

      await act(async () => calls[1].reject(new Error('busy')))

      expect(positions(hook.result.current)).toEqual([4, 3])
      expect(error).toHaveBeenCalledExactlyOnceWith('app.delta_log_load_failed', {
        scope: 'branch',
        branchIds: ['br_main'],
        error: 'busy',
      })
      await waitFor(() => expect(calls).toHaveLength(3))
      expect(calls[2].query.cursor?.id).toBe('d_3')
    })

    it('starts a first read over when it overtakes one, sized to the row as before', async () => {
      const calls = manualPages({ countThrough: async () => 250 })
      const request = requestOf()
      const through = cursorOf(delta(751))
      const hook = setup({ request, through })
      await waitFor(() => expect(calls).toHaveLength(1))

      hook.rerender({ request, version: 1, through })
      await waitFor(() => expect(calls).toHaveLength(2))
      expect(calls.map(({ query }) => query.limit)).toEqual([300, 300])
      await act(async () => calls[0].resolve(page([delta(751)])))
      expect(hook.result.current.status).toBe('loading')
      await act(async () => calls[1].resolve(page([delta(752), delta(751)])))
      expect(positions(hook.result.current)).toEqual([752, 751])
    })

    describe('whose commit the first page lands in, before its effects', () => {
      async function landInCommit() {
        const calls = manualPages()
        const request = requestOf()
        let setVersion: (version: number) => void = () => {}
        const hook = renderHook(() => {
          const [version, set] = useState(0)
          setVersion = set
          useLayoutEffect(() => {
            if (version === 1) calls[0].resolve(page([delta(4), delta(3)], true))
          }, [version])
          return useDeltaLogPages({ request, version, mapsFor: NO_MAPS, through: null })
        })
        await waitFor(() => expect(calls).toHaveLength(1))
        // From a timer, so React renders it at default priority and defers the passive effects.
        setTimeout(() => setVersion(1), 0)
        await waitFor(() => expect(calls).toHaveLength(2))
        await waitFor(() => expect(positions(hook.result.current)).toEqual([4, 3]))
        return { calls, hook }
      }

      it('still holds a loadMore back until it lands', async () => {
        const { calls, hook } = await landInCommit()
        act(() => hook.result.current.loadMore())
        await flush()
        expect(calls).toHaveLength(2)

        await act(async () => calls[1].resolve(page([delta(5), delta(4)], true)))
        await waitFor(() => expect(calls).toHaveLength(3))
        expect(calls[2].query.cursor?.id).toBe('d_4')
        await act(async () => calls[2].resolve(page([delta(3)])))
        expect(positions(hook.result.current)).toEqual([5, 4, 3])
      })

      it('still keeps the rows when it fails', async () => {
        vi.spyOn(logger, 'error').mockImplementation(() => {})
        const { calls, hook } = await landInCommit()
        await act(async () => calls[1].reject(new Error('busy')))
        expect(positions(hook.result.current)).toEqual([4, 3])
        expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: true })
      })
    })
  })

  describe('a request changed while a read is in flight', () => {
    // Either order: the late page must neither show nor join the new filter's rows.
    it.each(['before', 'after'])(
      "drops a Load older that lands %s the new filter's first page",
      async (order) => {
        const { calls, hook } = await openOn(page([delta(4), delta(3)], true))
        act(() => hook.result.current.loadMore())
        await waitFor(() => expect(calls).toHaveLength(2))

        hook.rerender({ request: requestOf({ sources: ['lore_agent'] }), version: 0 })
        await waitFor(() => expect(calls).toHaveLength(3))
        const landLate = () => act(async () => calls[1].resolve(page([delta(2)])))
        if (order === 'before') await landLate()
        await act(async () => calls[2].resolve(page([delta(9)], true)))
        if (order === 'after') await landLate()

        expect(positions(hook.result.current)).toEqual([9])
        expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: true })
        act(() => hook.result.current.loadMore())
        await waitFor(() => expect(calls).toHaveLength(4))
        expect(calls[3].query).toMatchObject({
          filters: { sources: ['lore_agent'] },
          cursor: { id: 'd_9' },
        })
      },
    )

    it('drops a first page that lands after the newer one', async () => {
      const calls = manualPages()
      const hook = setup()
      await waitFor(() => expect(calls).toHaveLength(1))
      hook.rerender({ request: requestOf({ sources: ['lore_agent'] }), version: 0 })
      await waitFor(() => expect(calls).toHaveLength(2))

      await act(async () => calls[1].resolve(page([delta(9)])))
      await act(async () => calls[0].resolve(page([delta(4), delta(3)], true)))

      expect(positions(hook.result.current)).toEqual([9])
      expect(hook.result.current.hasMore).toBe(false)
    })

    it('stays silent when the old first page fails after the newer one landed', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const calls = manualPages()
      const hook = setup()
      await waitFor(() => expect(calls).toHaveLength(1))
      hook.rerender({ request: requestOf({ sources: ['lore_agent'] }), version: 0 })
      await waitFor(() => expect(calls).toHaveLength(2))

      await act(async () => calls[1].resolve(page([delta(9)])))
      await act(async () => calls[0].reject(new Error('busy')))

      expect(positions(hook.result.current)).toEqual([9])
      expect(hook.result.current.status).toBe('ready')
      expect(error).not.toHaveBeenCalled()
    })

    it('drops a loadMore queued behind a refresh of the old request', async () => {
      const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))
      act(() => hook.result.current.loadMore())

      hook.rerender({ request: requestOf({ sources: ['lore_agent'] }), version: 1 })
      await waitFor(() => expect(calls).toHaveLength(3))
      await act(async () => calls[1].resolve(page([delta(5), delta(4)], true)))
      await act(async () => calls[2].resolve(page([delta(8)], true)))
      await flush()

      expect(calls).toHaveLength(3)
      expect(hook.result.current.status).toBe('ready')
    })

    it('never shows an old first page that lands between the reset commit and its effects', async () => {
      const calls = manualPages()
      const first = requestOf()
      const second = requestOf({ sources: ['lore_agent'] })
      const shown: { request: DeltaLogRequest; status: string }[] = []
      let setRequest: (request: DeltaLogRequest) => void = () => {}
      const hook = renderHook(() => {
        const [request, set] = useState(first)
        setRequest = set
        const pages = useDeltaLogPages({ request, version: 0, mapsFor: NO_MAPS, through: null })
        shown.push({ request, status: pages.status })
        // Settles the old read inside the new request's commit, before its passive effects run.
        useLayoutEffect(() => {
          if (request === second) calls[0].resolve(page([delta(4), delta(3)], true))
        }, [request])
        return pages
      })
      await waitFor(() => expect(calls).toHaveLength(1))

      // From a timer, so React renders it at default priority and defers the passive effects.
      setTimeout(() => setRequest(second), 0)
      await waitFor(() => expect(calls).toHaveLength(2))
      await flush()
      expect(shown.filter((s) => s.request === second && s.status === 'ready')).toEqual([])

      await act(async () => calls[1].resolve(page([delta(9)])))
      expect(positions(hook.result.current)).toEqual([9])
    })
  })

  describe('through', () => {
    const MAIN = { kind: 'branch', branchId: 'br_main' }

    it('reads down to a row 250 deep in one read, and a refresh adds no page to that', async () => {
      const log = fakeLog(1_000)
      const request = requestOf({
        sources: ['user_edit'],
        tables: ['entities'],
        actionId: 'act_1',
        search: 'Kael',
      })
      const names: DeltaNameMap = [{ table: 'entities', id: 'char_kael', name: 'Entity · Kael' }]
      const mapsFor: DeltaNameMaps = async () => new Map([['br_main', names]])
      const through = cursorOf(delta(751))
      const hook = setup({ request, through }, mapsFor)
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))

      const filters = {
        sources: ['user_edit'],
        tables: ['entities'],
        since: null,
        actionId: 'act_1',
        text: {
          tables: [],
          targets: [{ branchId: 'br_main', table: 'entities', id: 'char_kael' }],
          paths: {},
        },
      }
      expect(log.countThrough).toHaveBeenCalledExactlyOnceWith({
        scope: MAIN,
        filters,
        through: { createdAt: 751, logPosition: 751, branchId: 'br_main', id: 'd_751' },
      })
      expect(log.page).toHaveBeenCalledExactlyOnceWith({
        scope: MAIN,
        filters,
        cursor: null,
        limit: 300,
      })
      expect(positions(hook.result.current)[249]).toBe(751)
      expect(hook.result.current.rows).toHaveLength(300)

      hook.rerender({ request, version: 1, through })
      await waitFor(() => expect(log.page).toHaveBeenCalledTimes(2))
      await flush()
      expect(log.limits()).toEqual([300, 300])
      expect(log.countThrough).toHaveBeenCalledTimes(2)
      expect(log.countThrough).toHaveBeenLastCalledWith({
        scope: MAIN,
        filters,
        through: { createdAt: 701, logPosition: 701, branchId: 'br_main', id: 'd_701' },
      })
      expect(log.page).toHaveBeenLastCalledWith({ scope: MAIN, filters, cursor: null, limit: 300 })
    })

    it('reads again when a write between the count and the read pushed the row out', async () => {
      const log = fakeLog(1_000)
      log.countThrough.mockImplementationOnce(async () => {
        log.write(60)
        return 250
      })
      const hook = setup({ through: cursorOf(delta(751)) })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))

      expect(log.limits()).toEqual([300, 360])
      expect(positions(hook.result.current)).toContain(751)
    })

    it('stops at three reads while writes keep pushing the row down', async () => {
      const log = fakeLog(1_000)
      let above = 250
      log.countThrough.mockImplementation(async () => {
        const counted = above
        above += 60
        log.write(60)
        return counted
      })
      const hook = setup({ through: cursorOf(delta(751)) })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      await flush()

      expect(log.limits()).toEqual([300, 360, 420])
      expect(positions(hook.result.current)).toEqual(downFrom(1_180, 761))
      expect(hook.result.current.hasMore).toBe(true)
      expect(positions(hook.result.current)).not.toContain(751)
    })

    it('reads once for a row that is gone, since the count holds', async () => {
      const log = fakeLog(1_000)
      log.drop(751)
      const hook = setup({ through: cursorOf(delta(751)) })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      await flush()

      expect(log.limits()).toEqual([299])
      expect(log.countThrough).toHaveBeenCalledTimes(2)
    })

    it('holds one time floor over its counts and reads, however long they take', async () => {
      const log = fakeLog(1_000)
      const now = vi.spyOn(Date, 'now').mockReturnValue(300_500)
      log.countThrough.mockImplementationOnce(async () => {
        now.mockReturnValue(300_900)
        log.write(60)
        return 250
      })
      const hook = setup({
        request: requestOf({ timeRange: '5m' }),
        through: cursorOf(delta(751)),
      })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))

      expect(log.countThrough.mock.calls.map(([query]) => query.filters.since)).toEqual([500, 500])
      expect(log.page.mock.calls.map(([query]) => query.filters.since)).toEqual([500, 500])
    })

    it("does not take another branch's copy of the row for it", async () => {
      const copy = { ...delta(751), branchId: 'br_fork' }
      const counts = [1, 2]
      const calls = manualPages({ countThrough: async () => counts.shift() ?? 2 })
      const hook = setup({
        request: requestOf({ scope: { kind: 'story', branchIds: ['br_fork', 'br_main'] } }),
        through: cursorOf(delta(751)),
      })
      await waitFor(() => expect(calls).toHaveLength(1))
      await act(async () => calls[0].resolve(page([copy], true)))
      await waitFor(() => expect(calls).toHaveLength(2))
      await act(async () => calls[1].resolve(page([copy, delta(751)])))

      expect(hook.result.current.rows.map((row) => row.branchId)).toEqual(['br_fork', 'br_main'])
    })

    it('is taken as a request starts reading, and never watched', async () => {
      const log = fakeLog(1_000)
      const request = requestOf()
      const through = cursorOf(delta(751))
      const hook = setup({ request })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      hook.rerender({ request, version: 0, through })
      await flush()
      expect(log.limits()).toEqual([50])

      hook.rerender({ request: requestOf({ actionId: 'act_1' }), version: 0, through })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      hook.rerender({ request: requestOf({ actionId: 'act_2' }), version: 0, through: null })
      await waitFor(() => expect(hook.result.current.status).toBe('ready'))
      expect(log.limits()).toEqual([50, 300, 50])
    })
  })

  describe('failures', () => {
    it('fails a first read whose name map fails, and reads again on retry', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const calls = manualPages()
      const mapsFor = vi
        .fn<DeltaNameMaps>()
        .mockRejectedValueOnce(new Error('busy'))
        .mockResolvedValue(new Map())
      const hook = setup({ request: requestOf({ search: 'Kael' }) }, mapsFor)
      await waitFor(() => expect(hook.result.current.status).toBe('failed'))
      expect(calls).toHaveLength(0)
      expect(error).toHaveBeenCalledExactlyOnceWith('app.delta_log_load_failed', {
        scope: 'branch',
        branchIds: ['br_main'],
        error: 'busy',
      })

      act(() => hook.result.current.retry())
      expect(hook.result.current.status).toBe('loading')
      await waitFor(() => expect(calls).toHaveLength(1))
      await act(async () => calls[0].resolve(page([delta(4)])))
      expect(positions(hook.result.current)).toEqual([4])
    })

    it('reads again on a refresh after a failed first read', async () => {
      vi.spyOn(logger, 'error').mockImplementation(() => {})
      const calls = manualPages()
      const request = requestOf()
      const hook = setup({ request })
      await waitFor(() => expect(calls).toHaveLength(1))
      await act(async () => calls[0].reject(new Error('busy')))
      expect(hook.result.current).toMatchObject({ rows: [], status: 'failed', hasMore: false })

      hook.rerender({ request, version: 1 })
      await waitFor(() => expect(calls).toHaveLength(2))
      await act(async () => calls[1].resolve(page([delta(4)])))
      expect(hook.result.current.status).toBe('ready')
    })

    it('stays failed when that refresh fails too, and still reads down to the row', async () => {
      vi.spyOn(logger, 'error').mockImplementation(() => {})
      const calls = manualPages({ countThrough: async () => 250 })
      const request = requestOf()
      const through = cursorOf(delta(751))
      const hook = setup({ request, through })
      await waitFor(() => expect(calls).toHaveLength(1))
      await act(async () => calls[0].reject(new Error('busy')))
      hook.rerender({ request, version: 1, through })
      await waitFor(() => expect(calls).toHaveLength(2))
      await act(async () => calls[1].reject(new Error('busy')))
      expect(hook.result.current).toMatchObject({ rows: [], status: 'failed', hasMore: false })

      act(() => hook.result.current.retry())
      await waitFor(() => expect(calls).toHaveLength(3))
      expect(calls.map(({ query }) => query.limit)).toEqual([300, 300, 300])
    })

    it('keeps the rows and the button when a loadMore fails, with a toast, then loads again', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const toastError = vi.spyOn(toast, 'error')
      const { calls, hook } = await openOn(page([delta(4), delta(3)], true))
      act(() => hook.result.current.loadMore())
      await waitFor(() => expect(calls).toHaveLength(2))
      await act(async () => calls[1].reject(new Error('busy')))

      expect(toastError).toHaveBeenCalledExactlyOnceWith("Older deltas couldn't be read")
      expect(error).toHaveBeenCalledExactlyOnceWith('app.delta_log_load_more_failed', {
        scope: 'branch',
        branchIds: ['br_main'],
        error: 'busy',
      })
      expect(positions(hook.result.current)).toEqual([4, 3])
      expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: true })

      act(() => hook.result.current.loadMore())
      await waitFor(() => expect(calls).toHaveLength(3))
      expect(calls[2].query.cursor?.id).toBe('d_3')
    })

    it('stays silent when a loadMore fails after the tab is gone', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const toastError = vi.spyOn(toast, 'error')
      const { calls, hook } = await openOn(page([delta(4), delta(3)], true))
      act(() => hook.result.current.loadMore())
      await waitFor(() => expect(calls).toHaveLength(2))

      hook.unmount()
      await act(async () => calls[1].reject(new Error('busy')))

      expect(toastError).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
    })
  })

  it('drops a queued loadMore when the refresh finds nothing older', async () => {
    const { calls, hook, request } = await openOn(page([delta(4), delta(3)], true))
    hook.rerender({ request, version: 1 })
    await waitFor(() => expect(calls).toHaveLength(2))
    act(() => hook.result.current.loadMore())
    await act(async () => calls[1].resolve(page([delta(4), delta(3)])))
    await flush()

    expect(calls).toHaveLength(2)
    expect(positions(hook.result.current)).toEqual([4, 3])
    expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: false })
  })

  it('reads one page for two presses in one render, and the next for a press after it lands', async () => {
    const { calls, hook } = await openOn(page([delta(4), delta(3)], true))
    act(() => {
      hook.result.current.loadMore()
      hook.result.current.loadMore()
    })
    await flush()
    expect(calls).toHaveLength(2)
    await act(async () => calls[1].resolve(page([delta(2)], true)))
    expect(positions(hook.result.current)).toEqual([4, 3, 2])

    act(() => hook.result.current.loadMore())
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[2].query.cursor?.id).toBe('d_2')
  })
})
