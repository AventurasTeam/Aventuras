// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import { CAPTURE_VERSION } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  __resetCaptureChanges,
  capturesChanged,
  compressPayload,
  type CaptureRow,
  type StoredCapture,
} from '@/lib/probe'
import { diagnosticsHubStore, withCaptureOpen } from '@/lib/stores'

import { lightCapturePayload, lightCaptureRow } from './fixtures/light-capture'
import { __setProbeReads, type ProbeReads } from './reads'
import { useOpenedCapture, type OpenedCaptureRead } from './use-opened-capture'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
const onDecode = vi.hoisted(() => vi.fn<() => void>())
vi.mock('@/lib/probe', async (importOriginal) => {
  const probe = await importOriginal<{
    decodeCapture: (raw: CaptureRow) => StoredCapture
  }>()
  return {
    ...probe,
    decodeCapture: (raw: CaptureRow) => {
      onDecode()
      return probe.decodeCapture(raw)
    },
  }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type RowOver = NonNullable<Parameters<typeof lightCaptureRow>[0]>
type Opened = { branchId: string; captureId: string }

const PC_1: Opened = { branchId: 'br_main', captureId: 'pc_1' }
const PC_2: Opened = { branchId: 'br_main', captureId: 'pc_2' }
const GARBAGE = new Uint8Array([1, 2, 3])
const UNDECODED = 'probe capture payload could not be decoded'
const OLDER_SUMMARY = JSON.stringify({ capture_version: CAPTURE_VERSION - 1 })

const row = (over: RowOver = {}) => lightCaptureRow({ id: 'pc_1', branchId: 'br_main', ...over })

const capture = vi.fn<ProbeReads['capture']>()
const exists = vi.fn<ProbeReads['exists']>()
let error: MockInstance<typeof logger.error>

const openInSlot = (opened: Opened) =>
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withCaptureOpen(slot, { ...opened, entryNumber: 46 }),
  )
/** What the slot has open; null shows the list. */
const openId = () => {
  const { open } = diagnosticsHubStore.getHub().slots.probe
  return open?.kind === 'capture' ? open.captureId : null
}

/** Serves the row with no task between, as native's read does; `then` runs in the next task. */
function serveAtOnce(then: () => void): void {
  capture.mockImplementation(() => {
    setTimeout(then, 0)
    return Promise.resolve(row())
  })
}

function renderOpened({ focused = true, client = createQueryClient() } = {}) {
  const navigation = stubNavigation(focused)
  const seen = new Set<OpenedCaptureRead['status']>()
  const view = renderHook(
    (opened: Opened) => {
      const read = useOpenedCapture(opened)
      seen.add(read.status)
      return read
    },
    {
      initialProps: PC_1,
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </NavigationContext.Provider>
      ),
    },
  )
  const { result } = view
  return {
    ...view,
    /** Every status a render has given. */
    seen,
    focus: () => act(() => navigation.emit('focus')),
    expectStatus: (status: OpenedCaptureRead['status']) =>
      waitFor(() => expect(result.current.status).toBe(status)),
  }
}

function payloadOf({ result }: { result: { current: OpenedCaptureRead } }) {
  if (result.current.status !== 'ready') throw new Error('the capture is not ready')
  return result.current.capture.payload
}

beforeEach(() => {
  onDecode.mockReset()
  capture.mockReset()
  capture.mockResolvedValue(row())
  exists.mockReset()
  exists.mockResolvedValue(true)
  __setProbeReads({ capture, exists })
  error = vi.spyOn(logger, 'error').mockImplementation(() => {})
  openInSlot(PC_1)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
})

describe('the capture it reads', () => {
  it('is loading until its row lands, then the decoded capture', async () => {
    const { result, expectStatus } = renderOpened()
    expect(result.current.status).toBe('loading')
    await expectStatus('ready')

    const read = result.current
    if (read.status !== 'ready') throw new Error('the capture is not ready')
    expect(read.capture.payload.queries).toEqual(lightCapturePayload().queries)
    expect(read.columns).toMatchObject({ id: 'pc_1', summary: { state: 'readable' } })
    expect(capture).toHaveBeenCalledExactlyOnceWith('br_main', 'pc_1')
    expect(error).not.toHaveBeenCalled()
  })

  // Android draws a commit only once its task has ended, and an unpack can hold one for long.
  it('ends the task that committed the loading state before it unpacks', async () => {
    const order: string[] = []
    onDecode.mockImplementation(() => order.push('unpack'))
    serveAtOnce(() => order.push(`next task, ${view.result.current.status}`))
    const view = renderOpened()
    await view.expectStatus('ready')
    expect(order).toEqual(['next task, loading', 'unpack'])
  })

  it('unpacks nothing for a body that goes before its unpack', async () => {
    serveAtOnce(() => view.unmount())
    const view = renderOpened()
    await flushReads()
    expect(capture).toHaveBeenCalledTimes(1)
    expect(onDecode).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('decodes nothing of an older version, told by its summary', async () => {
    // A payload that can't unpack: a decode would log and read as damage.
    capture.mockResolvedValue(row({ summary: OLDER_SUMMARY, payload: GARBAGE }))
    const { result, expectStatus } = renderOpened()
    await expectStatus('older-version')
    expect(result.current).toMatchObject({ columns: { id: 'pc_1' } })
    expect(error).not.toHaveBeenCalled()
  })

  // Functions: the light payload is ranked and priced when first asked for.
  it.each<[string, () => RowOver, { error: unknown; cause?: unknown }]>([
    [
      'a corrupt blob',
      () => ({ payload: GARBAGE }),
      { error: UNDECODED, cause: 'invalid gzip data' },
    ],
    [
      'a payload the shape guard refuses',
      () => ({ payload: compressPayload({ ...lightCapturePayload(), pools: null } as never) }),
      { error: 'capture payload pools must be an object, got null' },
    ],
    [
      'a row with no payload',
      () => ({ payload: null }),
      // The engine words the rest of it.
      { error: UNDECODED, cause: expect.stringMatching(/\bnull\b/) },
    ],
    [
      "a summary that isn't JSON over a corrupt blob",
      () => ({ summary: 'x', payload: GARBAGE }),
      { error: UNDECODED, cause: 'invalid gzip data' },
    ],
    [
      'a damaged summary over an older payload',
      () => ({
        summary: 'x',
        payload: compressPayload({
          ...lightCapturePayload(),
          capture_version: CAPTURE_VERSION - 1,
        }),
      }),
      { error: expect.stringMatching(/^capture pc_1 is format version \d+, expected \d+$/) },
    ],
  ])('reads %s as damaged, its cause logged once per open', async (_what, over, logged) => {
    capture.mockResolvedValue(row(over()))
    const { result, rerender, expectStatus } = renderOpened()
    await expectStatus('damaged')
    expect(result.current).toMatchObject({ columns: { id: 'pc_1' } })
    rerender(PC_1)
    rerender(PC_1)
    await flushReads()
    expect(error.mock.calls).toStrictEqual([
      ['app.probe_capture_damaged', { branchId: 'br_main', captureId: 'pc_1', ...logged }],
    ])
    expect(openId()).toBe('pc_1')
  })

  it("opens a sound payload whose summary isn't JSON, with no damaged state", async () => {
    capture.mockResolvedValue(row({ summary: 'x' }))
    const { result, seen, expectStatus } = renderOpened()
    await expectStatus('ready')
    expect(result.current).toMatchObject({ columns: { summary: { state: 'damaged' } } })
    expect(seen).not.toContain('damaged')
    expect(error).not.toHaveBeenCalled()
  })

  it('closes to the list when its row is gone: no damage, and nothing logged', async () => {
    capture.mockResolvedValue(null)
    const { seen } = renderOpened()
    await waitFor(() => expect(openId()).toBeNull())
    await flushReads()
    expect([...seen]).toEqual(['loading'])
    expect(error).not.toHaveBeenCalled()
  })

  it('offers a retry for a read that fails, and closes nothing', async () => {
    capture.mockRejectedValueOnce(new Error('busy'))
    const { result, expectStatus } = renderOpened()
    await expectStatus('failed')
    expect(openId()).toBe('pc_1')
    expect(error.mock.calls).toEqual([
      ['app.probe_capture_read_failed', { branchId: 'br_main', captureId: 'pc_1', error: 'busy' }],
    ])

    const read = result.current
    if (read.status !== 'failed') throw new Error('the read has not failed')
    act(() => read.retry())
    await expectStatus('ready')
  })

  it('stays failed while its retry is in flight', async () => {
    let land: (found: CaptureRow) => void = () => {}
    capture
      .mockRejectedValueOnce(new Error('busy'))
      .mockReturnValueOnce(new Promise((resolve) => (land = resolve)))
    const { result, expectStatus } = renderOpened()
    await expectStatus('failed')

    const read = result.current
    if (read.status !== 'failed') throw new Error('the read has not failed')
    act(() => read.retry())
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(2))
    await flushReads()
    expect(result.current.status).toBe('failed')
    await act(async () => land(row()))
    await expectStatus('ready')
  })

  it.each<[string, (left: Promise<void>) => void]>([
    [
      'read that fails',
      (left) => {
        capture.mockReturnValueOnce(left.then(() => Promise.reject(new Error('busy'))))
      },
    ],
    [
      'read that lands damaged',
      (left) => {
        capture.mockReturnValueOnce(left.then(() => row({ payload: null })))
      },
    ],
    [
      'row check that fails',
      (left) => {
        exists.mockReturnValueOnce(left.then(() => Promise.reject(new Error('busy'))))
      },
    ],
  ])('says nothing of a %s once its body has gone', async (_what, arrange) => {
    let leave: () => void = () => {}
    arrange(new Promise<void>((resolve) => (leave = resolve)))
    const { unmount } = renderOpened()
    await flushReads()
    unmount()
    await act(async () => leave())
    await flushReads()
    expect(error).not.toHaveBeenCalled()
  })

  // A deep one is large.
  it('keeps no decoded capture once its body has gone', async () => {
    const client = createQueryClient()
    const { unmount, expectStatus } = renderOpened({ client })
    await expectStatus('ready')
    unmount()
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0))
  })

  // A hub pushed over another opens the same capture in its own body.
  it('hands a second body the same payload, and reads again once both have gone', async () => {
    const client = createQueryClient()
    const first = renderOpened({ client })
    await first.expectStatus('ready')
    const payload = payloadOf(first)

    const second = renderOpened({ client })
    await flushReads()
    expect(capture).toHaveBeenCalledTimes(1)
    expect(payloadOf(second)).toBe(payload)
    expect(payloadOf(first)).toBe(payload)

    first.unmount()
    second.unmount()
    await flushReads()
    const next = renderOpened({ client })
    await next.expectStatus('ready')
    expect(capture).toHaveBeenCalledTimes(2)
    expect(payloadOf(next)).not.toBe(payload)
  })
})

describe('what closes it (R16)', () => {
  it('stays through a capture change with its row gone, and asks nothing', async () => {
    const { expectStatus } = renderOpened()
    await expectStatus('ready')
    await flushReads()
    exists.mockResolvedValue(false)
    capture.mockResolvedValue(null)
    const checks = exists.mock.calls.length
    const reads = capture.mock.calls.length

    act(() => capturesChanged())
    await flushReads()

    expect(exists).toHaveBeenCalledTimes(checks)
    expect(capture).toHaveBeenCalledTimes(reads)
    await expectStatus('ready')
    expect(openId()).toBe('pc_1')
  })

  it('closes when its body mounts with the row gone, whatever its own read gives', async () => {
    exists.mockResolvedValue(false)
    renderOpened()
    await waitFor(() => expect(openId()).toBeNull())
    expect(exists).toHaveBeenCalledExactlyOnceWith('br_main', 'pc_1')
  })

  it('closes on a mount soon after the last one, which found the row there', async () => {
    const client = createQueryClient()
    const first = renderOpened({ client })
    await first.expectStatus('ready')
    first.unmount()
    exists.mockResolvedValue(false)

    renderOpened({ client })
    await waitFor(() => expect(openId()).toBeNull())
  })

  it('closes as the hub regains the focus with the row gone', async () => {
    const { expectStatus } = renderOpened()
    await expectStatus('ready')
    await flushReads()
    exists.mockResolvedValue(false)

    act(() => diagnosticsHubStore.bumpFocusTick())
    await waitFor(() => expect(openId()).toBeNull())
  })

  it.each<[string, () => void]>([
    ['its row check', () => exists.mockResolvedValue(false)],
    ['its own read', () => capture.mockResolvedValue(null)],
  ])('holds the answer of %s while the hub is covered', async (_what, arrange) => {
    arrange()
    const { focus } = renderOpened({ focused: false })
    await flushReads()
    expect(openId()).toBe('pc_1')
    focus()
    expect(openId()).toBeNull()
  })

  it('keeps a "gone" held while covered to its own capture', async () => {
    exists.mockResolvedValueOnce(false)
    const { rerender, focus } = renderOpened({ focused: false })
    await flushReads()
    // The hub on top opened another in the slot they share.
    openInSlot(PC_2)
    rerender(PC_2)
    await flushReads()
    focus()
    await flushReads()
    expect(openId()).toBe('pc_2')
  })

  it('leaves a capture opened since its check was sent', async () => {
    let answer: (found: boolean) => void = () => {}
    exists.mockReturnValueOnce(new Promise<boolean>((resolve) => (answer = resolve)))
    renderOpened()
    // The slot has moved on; this body hasn't rendered again.
    openInSlot(PC_2)
    await act(async () => answer(false))
    await flushReads()
    expect(openId()).toBe('pc_2')
  })

  it("keeps the next capture under the same body from the last one's answer", async () => {
    let answer: (found: boolean) => void = () => {}
    exists.mockReturnValueOnce(new Promise<boolean>((resolve) => (answer = resolve)))
    const { rerender, expectStatus } = renderOpened()
    openInSlot(PC_2)
    rerender(PC_2)
    await act(async () => answer(false))
    await expectStatus('ready')
    await flushReads()
    expect(openId()).toBe('pc_2')
    expect(exists).toHaveBeenLastCalledWith('br_main', 'pc_2')
  })

  it('closes nothing when the check itself fails, and logs it', async () => {
    exists.mockRejectedValue(new Error('busy'))
    const { expectStatus } = renderOpened()
    await expectStatus('ready')
    await waitFor(() =>
      expect(error.mock.calls).toEqual([
        [
          'app.probe_capture_check_failed',
          { branchId: 'br_main', captureId: 'pc_1', error: 'busy' },
        ],
      ]),
    )
    expect(openId()).toBe('pc_1')
  })
})
