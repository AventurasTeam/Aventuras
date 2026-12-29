// @vitest-environment jsdom
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { createQueryClient } from '@/lib/cache'

import { readSince, stamp, stamped } from './read-since'

const KEY = ['rows']

/** Each read waits until the test settles it; `land[n]` and `fail[n]` settle the n-th. */
function heldReads() {
  const land: ((value: number) => Promise<void>)[] = []
  const fail: (() => Promise<void>)[] = []
  const read = () => {
    const { promise, resolve, reject } = Promise.withResolvers<number>()
    land.push(async (value) => {
      resolve(value)
      await flush()
    })
    fail.push(async () => {
      reject(new Error('busy'))
      await flush()
    })
    return promise
  }
  return { land, fail, read }
}

/** Past TanStack's own timers of 0, so a "no read" check can fail. */
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

async function openQuery() {
  const client = createQueryClient()
  const { land, fail, read } = heldReads()
  const queryFn = stamped(read)
  const { result, unmount } = renderHook(
    () => useQuery({ queryKey: KEY, queryFn, staleTime: 0 }).data,
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  )
  await waitFor(() => expect(land).toHaveLength(1))
  const write = async (since = stamp()) => {
    act(() => void readSince(client, KEY, since))
    await flush()
  }
  return { client, land, fail, result, unmount, write }
}

afterEach(cleanup)

describe('stamp', () => {
  it('gives each call a larger number', () => {
    const [first, second] = [stamp(), stamp()]
    expect(second).toBeGreaterThan(first)
  })
})

describe('readSince', () => {
  it('reads again after a write, and not for a write that the last read was sent after', async () => {
    const { land, result, write } = await openQuery()
    const before = stamp()
    await land[0](1)
    await write()
    expect(land).toHaveLength(2)
    await land[1](2)
    await waitFor(() => expect(result.current).toBe(2))

    await write(before)
    expect(land).toHaveLength(2)
  })

  // With no data yet, a refetch alone would only join the read in flight.
  it('lands a first read older than the write, then reads once more', async () => {
    const { land, result, write } = await openQuery()
    await write()
    expect(land).toHaveLength(1)
    await land[0](1)
    await waitFor(() => expect(result.current).toBe(1))
    expect(land).toHaveLength(2)
    await land[1](2)
    await flush()
    await waitFor(() => expect(result.current).toBe(2))
    expect(land).toHaveLength(2)
  })

  it('shows each read as it lands while writes come faster than reads', async () => {
    const { land, result, write } = await openQuery()
    await land[0](1)
    await write()
    await write()
    await write()
    expect(land).toHaveLength(2)
    await land[1](2)
    await waitFor(() => expect(result.current).toBe(2))
    expect(land).toHaveLength(3)
    await write()
    await land[2](3)
    await waitFor(() => expect(result.current).toBe(3))
    expect(land).toHaveLength(4)
  })

  it('reads once for two readers of one write', async () => {
    const { land, write } = await openQuery()
    await land[0](1)
    const since = stamp()
    await write(since)
    await write(since)
    await land[1](2)
    await flush()
    expect(land).toHaveLength(2)
  })

  it('reads once more after an older read that failed, and never again after a newer one', async () => {
    const { land, fail, result, write } = await openQuery()
    await land[0](1)
    await write()
    await write()
    await fail[1]()
    await waitFor(() => expect(result.current).toBe(1))
    expect(land).toHaveLength(3)
    await fail[2]()
    await flush()
    expect(land).toHaveLength(3)
  })

  it('reads nothing for a query that nothing shows, or that the cache never held', async () => {
    const { client, land, unmount, write } = await openQuery()
    await land[0](1)
    unmount()
    await write()
    await readSince(client, ['other'], stamp())
    expect(land).toHaveLength(1)
  })
})
