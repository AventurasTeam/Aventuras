// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PipelineAction } from '@/lib/actions'
import { logRewritten } from '@/lib/actions/delta/post-commit-hook'
import { __resetBus, pipelineEventBus } from '@/lib/pipeline'
import { diagnosticsHubStore } from '@/lib/stores'

import { useDeltaLogRefresh } from './use-delta-log-refresh'
import { stamp } from '../read-since'

// The real package reaches react-native's Flow source.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  __resetBus()
  diagnosticsHubStore.reset()
})

const actionOf = (kind: PipelineAction['kind']) => ({ kind }) as PipelineAction

function emitDelta(kind: PipelineAction['kind'] = 'updateEntity'): void {
  pipelineEventBus.emit({ type: 'delta_emitted', action: actionOf(kind) })
}

function emitGroup(...kinds: PipelineAction['kind'][]): void {
  pipelineEventBus.emit({
    type: 'delta_group_emitted',
    actions: kinds.map(actionOf),
    entryId: 'e_1',
  })
}

function emitRunEnd(): void {
  pipelineEventBus.emit({
    type: 'run_complete',
    runId: 'run_1',
    kind: 'per-turn',
    actionId: 'act_1',
    beforeTurn: false,
    outcome: 'failed',
  })
}

function regainFocus(): void {
  act(() => diagnosticsHubStore.bumpFocusTick())
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** The hook in a hub that another screen can cover. */
function renderUnderRoute(options?: Parameters<typeof useDeltaLogRefresh>[1]) {
  let focused = true
  const listeners = new Map<string, () => void>()
  const navigation = {
    isFocused: () => focused,
    addListener: (event: string, listener: () => void) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  } as unknown as NavigationValue
  const onRefresh = vi.fn<() => void>()
  const { unmount } = renderHook(() => useDeltaLogRefresh(onRefresh, options), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation}>{children}</NavigationContext.Provider>
    ),
  })
  const cover = (covered: boolean) => {
    focused = !covered
    act(() => listeners.get(covered ? 'blur' : 'focus')?.())
  }
  return { onRefresh, cover, unmount }
}

describe('useDeltaLogRefresh', () => {
  it('calls back once per burst, 150 ms after its last write', () => {
    const onRefresh = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(onRefresh))

    emitDelta()
    advance(40)
    emitGroup()
    advance(40)
    emitDelta()
    advance(40)
    logRewritten('br_other')
    advance(149)
    expect(onRefresh).not.toHaveBeenCalled()
    advance(1)
    expect(onRefresh).toHaveBeenCalledTimes(1)

    advance(1_000)
    expect(onRefresh).toHaveBeenCalledTimes(1)
    emitDelta()
    advance(150)
    expect(onRefresh).toHaveBeenCalledTimes(2)
  })

  it('hands on the stamp of the last write of the burst', () => {
    const onRefresh = vi.fn<(since: number) => void>()
    renderHook(() => useDeltaLogRefresh(onRefresh))

    emitDelta()
    const between = stamp()
    advance(100)
    emitDelta()
    const after = stamp()
    advance(150)

    const [since] = onRefresh.mock.calls[0]
    expect(since).toBeGreaterThan(between)
    expect(since).toBeLessThan(after)
  })

  it.each<[string, () => void]>([
    ['a delta', emitDelta],
    ['a group of deltas', emitGroup],
    ["a branch's rewritten log", () => logRewritten('br_main')],
    ['the hub regaining the focus', regainFocus],
  ])('hears %s on its own', (_, trigger) => {
    const onRefresh = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(onRefresh))

    trigger()
    advance(150)

    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('hears neither the focus it mounts under nor an event that writes no delta', () => {
    regainFocus()
    const onRefresh = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(onRefresh))

    pipelineEventBus.emit({
      type: 'stream_chunk',
      targetEntryId: 'e_1',
      text: 'Aria',
      channel: 'text',
    })
    advance(1_000)

    expect(onRefresh).not.toHaveBeenCalled()
  })

  // The hub stays mounted beneath a screen opened over it, where a run would keep it reading.
  it('rests while another screen covers the hub, and reads once as the hub shows again', () => {
    const { onRefresh, cover } = renderUnderRoute()

    emitDelta()
    cover(true)
    advance(1_000)
    emitDelta()
    emitGroup()
    logRewritten('br_main')
    advance(1_000)
    expect(onRefresh).not.toHaveBeenCalled()

    regainFocus()
    cover(false)
    advance(150)
    expect(onRefresh).toHaveBeenCalledTimes(1)
    emitDelta()
    advance(150)
    expect(onRefresh).toHaveBeenCalledTimes(2)
  })

  it('drops a refresh that the focus of a hub above it asked for, once it unmounts covered', () => {
    const { onRefresh, cover, unmount } = renderUnderRoute()
    cover(true)
    regainFocus()
    unmount()
    advance(1_000)

    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('calls the callback of the last render, through one subscription', () => {
    const subscribe = vi.spyOn(pipelineEventBus, 'subscribe')
    const first = vi.fn<() => void>()
    const last = vi.fn<() => void>()
    const { rerender } = renderHook(({ onRefresh }) => useDeltaLogRefresh(onRefresh), {
      initialProps: { onRefresh: first },
    })

    emitDelta()
    advance(100)
    rerender({ onRefresh: last })
    advance(50)

    expect(first).not.toHaveBeenCalled()
    expect(last).toHaveBeenCalledTimes(1)
    expect(subscribe.mock.calls.map(([type]) => type)).toStrictEqual([
      'delta_emitted',
      'delta_group_emitted',
    ])
  })

  it('drops its pending burst and all three subscriptions on unmount', () => {
    const onRefresh = vi.fn<() => void>()
    const { unmount } = renderHook(() => useDeltaLogRefresh(onRefresh))

    emitDelta()
    unmount()
    advance(1_000)
    emitDelta()
    emitGroup()
    logRewritten('br_main')
    regainFocus()
    advance(1_000)

    expect(onRefresh).not.toHaveBeenCalled()
  })

  // The badge and the tab's reads each mount one, and the bus drops a listener by identity.
  it('keeps one reader subscribed when another unmounts', () => {
    const badge = vi.fn<() => void>()
    const tab = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(badge))
    const { unmount } = renderHook(() => useDeltaLogRefresh(tab))

    unmount()
    emitDelta()
    advance(150)

    expect(badge).toHaveBeenCalledTimes(1)
    expect(tab).not.toHaveBeenCalled()
  })
})

describe('useDeltaLogRefresh with onRunEnd', () => {
  it('hears a run end that wrote nothing, which it does not without the option', () => {
    const plain = vi.fn<() => void>()
    const withRunEnd = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(plain))
    renderHook(() => useDeltaLogRefresh(withRunEnd, { onRunEnd: true }))

    emitRunEnd()
    advance(149)
    expect(withRunEnd).not.toHaveBeenCalled()
    advance(1)

    expect(withRunEnd).toHaveBeenCalledTimes(1)
    advance(1_000)
    expect(plain).not.toHaveBeenCalled()
  })

  it("counts the run's end into the burst of its last writes", () => {
    const onRefresh = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(onRefresh, { onRunEnd: true }))

    emitDelta()
    advance(100)
    emitRunEnd()
    advance(149)
    expect(onRefresh).not.toHaveBeenCalled()
    advance(1)
    expect(onRefresh).toHaveBeenCalledTimes(1)
    advance(1_000)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('rests under a covering screen, and stops on unmount', () => {
    const { onRefresh, cover, unmount } = renderUnderRoute({ onRunEnd: true })
    cover(true)
    emitRunEnd()
    advance(1_000)
    expect(onRefresh).not.toHaveBeenCalled()

    regainFocus()
    cover(false)
    advance(150)
    expect(onRefresh).toHaveBeenCalledTimes(1)

    unmount()
    emitRunEnd()
    advance(1_000)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})

describe('useDeltaLogRefresh with wants', () => {
  const wantsReplies = ({ kind }: PipelineAction) => kind === 'createStoryEntry'

  function renderFiltered() {
    const onRefresh = vi.fn<() => void>()
    renderHook(() => useDeltaLogRefresh(onRefresh, { onRunEnd: true, wants: wantsReplies }))
    return onRefresh
  }

  it.each<[string, () => void]>([
    ['a delta it does not want', () => emitDelta('updateEntity')],
    ['a group with none it wants', () => emitGroup('updateEntity', 'createHappening')],
  ])('does not hear %s', (_, trigger) => {
    const onRefresh = renderFiltered()

    trigger()
    advance(1_000)

    expect(onRefresh).not.toHaveBeenCalled()
  })

  // The first write can come before the read that decides what is wanted has landed.
  it('keeps a pending refresh as what it wants changes, and goes by the last render', () => {
    const onRefresh = vi.fn<() => void>()
    const { rerender } = renderHook(({ wants }) => useDeltaLogRefresh(onRefresh, { wants }), {
      initialProps: { wants: undefined } as { wants?: typeof wantsReplies },
    })

    emitDelta('updateEntity')
    advance(100)
    rerender({ wants: wantsReplies })
    advance(50)
    expect(onRefresh).toHaveBeenCalledTimes(1)

    emitDelta('updateEntity')
    advance(1_000)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  // A rewritten log, a run's end and a return name no action, so none of them can be left out.
  it.each<[string, () => void]>([
    ['a delta it wants', () => emitDelta('createStoryEntry')],
    ['a group with one it wants', () => emitGroup('updateEntity', 'createStoryEntry')],
    ["a branch's rewritten log", () => logRewritten('br_main')],
    ["a run's end", emitRunEnd],
    ['the hub regaining the focus', regainFocus],
  ])('hears %s', (_, trigger) => {
    const onRefresh = renderFiltered()

    trigger()
    advance(150)

    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})
