// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useLayoutEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { usePagedRows, type PagedReads } from './use-paged-rows'

type Page = { rows: readonly number[]; next: number | null }
type Request = { filter: string }
type Reads = PagedReads<Request, Page, number>
type Call = {
  kind: 'first' | 'again' | 'more'
  request: Request
  /** What the read was handed: the rows held, or the cursor. */
  from: readonly number[] | number | null
  resolve: (page: Page) => void
  reject: (error: Error) => void
}

const page = (rows: readonly number[], next: number | null = null): Page => ({ rows, next })

/** Every set of reads it gives shares one list of calls, each waiting until the test settles it. */
function manual() {
  const calls: Call[] = []
  const onFailed = vi.fn<Reads['onFailed']>()
  const read = (kind: Call['kind'], request: Request, from: Call['from']) =>
    new Promise<Page>((resolve, reject) => calls.push({ kind, request, from, resolve, reject }))
  const reads = (): Reads => ({
    first: (request) => read('first', request, null),
    again: (request, held) => read('again', request, held.rows),
    more: (request, cursor) => read('more', request, cursor),
    append: (held, { rows, next }) => ({ rows: [...held.rows, ...rows], next }),
    onFailed,
  })
  return { calls, reads, onFailed }
}

const REQUEST: Request = { filter: 'all' }

/** Mounts a request and lands its first page: 4 and 3, with older rows left. */
async function openReady() {
  const { calls, reads, onFailed } = manual()
  const hook = renderHook(
    ({ request, reads }: { request: Request | null; reads: Reads }) => usePagedRows(request, reads),
    { initialProps: { request: REQUEST, reads: reads() } },
  )
  await act(async () => calls[0].resolve(page([4, 3], 3)))
  expect(hook.result.current).toMatchObject({ loaded: { rows: [4, 3] }, status: 'ready' })
  const shown = () => hook.result.current.loaded?.rows
  const refresh = () => hook.rerender({ request: REQUEST, reads: reads() })
  const press = () => act(() => hook.result.current.loadMore())
  return { calls, reads, onFailed, hook, shown, refresh, press }
}

const kinds = (calls: readonly Call[]) => calls.map(({ kind }) => kind)

/** Past every promise and effect in flight, so a "no read" check can fail. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

afterEach(cleanup)

describe('usePagedRows', () => {
  describe('refreshes that come faster than reads', () => {
    it('shows each read as it lands, and owes one more read for all that came meanwhile', async () => {
      const { calls, hook, shown, refresh } = await openReady()
      refresh()
      refresh()
      refresh()
      expect(kinds(calls)).toEqual(['first', 'again'])
      expect(hook.result.current.status).toBe('ready')

      await act(async () => calls[1].resolve(page([5, 4, 3], 3)))
      expect(shown()).toEqual([5, 4, 3])
      expect(kinds(calls)).toEqual(['first', 'again', 'again'])
      expect(calls[2].from).toEqual([5, 4, 3])

      refresh()
      await act(async () => calls[2].resolve(page([6, 5, 4, 3], 3)))
      expect(shown()).toEqual([6, 5, 4, 3])
      expect(kinds(calls)).toEqual(['first', 'again', 'again', 'again'])
      await act(async () => calls[3].resolve(page([6, 5, 4, 3], 3)))
      await flush()
      expect(calls).toHaveLength(4)
    })

    it('runs a press before the refresh it owes', async () => {
      const { calls, hook, shown, refresh, press } = await openReady()
      refresh()
      press()
      refresh()
      expect(hook.result.current.status).toBe('loading-more')
      expect(calls).toHaveLength(2)

      await act(async () => calls[1].resolve(page([5, 4], 4)))
      expect(hook.result.current.status).toBe('loading-more')
      expect(calls[2]).toMatchObject({ kind: 'more', from: 4 })
      await act(async () => calls[2].resolve(page([3], null)))
      expect(shown()).toEqual([5, 4, 3])
      expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: false })
      expect(calls[3]).toMatchObject({ kind: 'again', from: [5, 4, 3] })
    })

    it('still reads once more after a read that failed, and says that it failed', async () => {
      const { calls, onFailed, shown, refresh } = await openReady()
      refresh()
      refresh()
      const busy = new Error('busy')
      await act(async () => calls[1].reject(busy))
      expect(onFailed).toHaveBeenCalledExactlyOnceWith('rows', REQUEST, busy)
      expect(shown()).toEqual([4, 3])
      await act(async () => calls[2].resolve(page([5, 4, 3], 3)))
      expect(shown()).toEqual([5, 4, 3])
    })

    it('reads through the newest reads', async () => {
      const { calls, reads, hook } = await openReady()
      const again = vi.fn<Reads['again']>(() => new Promise(() => {}))
      hook.rerender({ request: REQUEST, reads: reads() })
      hook.rerender({ request: REQUEST, reads: { ...reads(), again } })
      await act(async () => calls[1].resolve(page([5, 4, 3], 3)))
      expect(again).toHaveBeenCalledExactlyOnceWith(REQUEST, page([5, 4, 3], 3))
    })
  })

  it('pages on from the last row of a refresh for a press before its rows render', async () => {
    const { calls, hook, shown, refresh } = await openReady()
    refresh()
    // Nothing renders until the act ends, so the press comes from the last render's button.
    await act(async () => {
      calls[1].resolve(page([6, 5], 5))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(shown()).toEqual([4, 3])
      hook.result.current.loadMore()
    })
    expect(calls[2]).toMatchObject({ kind: 'more', from: 5 })
    await act(async () => calls[2].resolve(page([4, 3])))
    expect(shown()).toEqual([6, 5, 4, 3])
  })

  it('drops a press when the refresh ahead of it finds nothing older', async () => {
    const { calls, hook, refresh, press } = await openReady()
    refresh()
    press()
    await act(async () => calls[1].resolve(page([4, 3])))
    await flush()
    expect(calls).toHaveLength(2)
    expect(hook.result.current).toMatchObject({ status: 'ready', hasMore: false })
  })

  describe('a refresh whose commit the first page lands in, before its effects', () => {
    async function landInCommit() {
      const { calls, reads } = manual()
      const sets = [reads(), reads()]
      let refresh: () => void = () => {}
      const hook = renderHook(() => {
        const [version, setVersion] = useState(0)
        refresh = () => setVersion(1)
        useLayoutEffect(() => {
          if (version === 1) calls[0].resolve(page([4, 3], 3))
        }, [version])
        return usePagedRows(REQUEST, sets[version])
      })
      // From a timer, so React renders it at default priority and defers the passive effects.
      setTimeout(() => refresh(), 0)
      await waitFor(() => expect(calls).toHaveLength(2))
      await waitFor(() => expect(hook.result.current.loaded?.rows).toEqual([4, 3]))
      expect(calls[1]).toMatchObject({ kind: 'again', from: [4, 3] })
      return { calls, hook }
    }

    it('holds a press back until it lands', async () => {
      const { calls, hook } = await landInCommit()
      act(() => hook.result.current.loadMore())
      await flush()
      expect(calls).toHaveLength(2)
      await act(async () => calls[1].resolve(page([5, 4], 4)))
      expect(calls[2]).toMatchObject({ kind: 'more', from: 4 })
    })

    it('keeps the rows when it fails', async () => {
      const { calls, hook } = await landInCommit()
      await act(async () => calls[1].reject(new Error('busy')))
      expect(hook.result.current).toMatchObject({
        loaded: { rows: [4, 3] },
        status: 'ready',
        hasMore: true,
      })
    })
  })

  it('starts a changed request at once, and drops what was in flight or owed for the old one', async () => {
    const { calls, reads, onFailed, hook, shown, refresh, press } = await openReady()
    refresh()
    press()
    refresh()
    const next = { filter: 'edits' }
    const sameReads = reads()
    hook.rerender({ request: next, reads: sameReads })
    expect(hook.result.current).toMatchObject({ loaded: null, status: 'loading', hasMore: false })
    expect(calls[2]).toMatchObject({ kind: 'first', request: next })
    await act(async () => calls[2].resolve(page([9, 8], 8)))
    await act(async () => calls[1].reject(new Error('busy')))
    await flush()
    expect(shown()).toEqual([9, 8])
    expect(hook.result.current.status).toBe('ready')
    expect(onFailed).not.toHaveBeenCalled()
    expect(calls).toHaveLength(3)
  })
})
