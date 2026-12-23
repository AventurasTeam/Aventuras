// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LOG_SUBSYSTEMS } from '@/lib/diagnostics'
import {
  CALL_LOG_SLOT_DEFAULTS,
  diagnosticsHubStore,
  HUB_INITIAL_STATE,
  LOGS_SLOT_DEFAULTS,
  resetAllStores,
  statusBucket,
  type CallLogSlot,
} from '@/lib/stores'

beforeEach(() => {
  resetAllStores()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function hub() {
  return diagnosticsHubStore.getHub()
}

function report(tab: 'calls' | 'logs', text: string): () => void {
  return diagnosticsHubStore.reportBadgeLabel(tab, text)
}

describe('diagnosticsHubStore', () => {
  it('starts with no tab, no selection, no arrival, default slots and focusTick 0', () => {
    expect(hub()).toStrictEqual({
      activeTab: null,
      selection: { status: 'none' },
      arrival: null,
      slots: { calls: CALL_LOG_SLOT_DEFAULTS, logs: LOGS_SLOT_DEFAULTS },
      focusTick: 0,
      badgeLabels: {},
    })
  })

  it('defaults every filter to all-on, with no text, tag, expansion or focus', () => {
    expect(CALL_LOG_SLOT_DEFAULTS).toStrictEqual({
      search: '',
      states: ['in_flight', 'completed', 'failed'],
      hiddenSources: [],
      buckets: ['1xx', '2xx', '3xx', '4xx', '5xx'],
      actionId: null,
      expandedId: null,
      focusId: null,
    })
    expect(LOGS_SLOT_DEFAULTS).toStrictEqual({
      kind: '',
      levels: ['warn', 'error', 'debug'],
      subsystems: [...LOG_SUBSYSTEMS],
      actionId: null,
      expandedId: null,
      focusId: null,
    })
  })

  it("hands setSlot's update the tab's current slot and changes that slot alone", () => {
    diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, search: 'chat' }))
    diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, kind: 'retry' }))
    const before = hub()
    const update = vi.fn((slot: CallLogSlot) => ({ ...slot, actionId: 'act_1' }))

    diagnosticsHubStore.setSlot('calls', update)

    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]?.[0]).toBe(before.slots.calls)
    expect(hub().slots.calls).toStrictEqual({ ...before.slots.calls, actionId: 'act_1' })
    expect(hub().slots.logs).toBe(before.slots.logs)
  })

  it('leaves the state as it was when an update returns the slot it was given', () => {
    const before = hub()

    diagnosticsHubStore.setSlot('logs', (slot) => slot)

    expect(hub()).toBe(before)
  })

  it('advances focusTick by one per bump', () => {
    diagnosticsHubStore.bumpFocusTick()
    expect(hub().focusTick).toBe(1)
    diagnosticsHubStore.bumpFocusTick()
    expect(hub().focusTick).toBe(2)
  })

  it('opens the tab it is given', () => {
    diagnosticsHubStore.openTab('logs')
    expect(hub().activeTab).toBe('logs')
    diagnosticsHubStore.openTab('calls')
    expect(hub().activeTab).toBe('calls')
  })

  it('returns the whole state to HUB_INITIAL_STATE on reset()', () => {
    diagnosticsHubStore.openTab('calls')
    diagnosticsHubStore.setSlot('calls', (slot) => ({ ...slot, search: 'chat', actionId: 'act_1' }))
    diagnosticsHubStore.setSlot('logs', (slot) => ({ ...slot, kind: 'retry', levels: ['error'] }))
    diagnosticsHubStore.bumpFocusTick()
    report('calls', '3')

    diagnosticsHubStore.reset()

    expect(hub()).toStrictEqual(HUB_INITIAL_STATE)
  })

  it('resets on resetAllStores', () => {
    diagnosticsHubStore.openTab('logs')
    diagnosticsHubStore.bumpFocusTick()

    resetAllStores()

    expect(hub()).toStrictEqual(HUB_INITIAL_STATE)
  })

  it('re-renders a useHub reader with the slice it selects', () => {
    const { result } = renderHook(() => diagnosticsHubStore.useHub((state) => state.focusTick))
    expect(result.current).toBe(0)

    act(() => diagnosticsHubStore.bumpFocusTick())

    expect(result.current).toBe(1)
  })
})

describe('badge labels', () => {
  it("shows a tab's newest live report, and the earlier one's once the newest is released", () => {
    report('calls', '3')
    const releaseNewest = report('calls', '5, errors present')
    expect(hub().badgeLabels).toStrictEqual({ calls: '5, errors present' })

    releaseNewest()

    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })
  })

  it('keeps the newest report when an earlier one is released, and drops the tab with none left', () => {
    const releaseEarlier = report('calls', '3')
    const releaseNewest = report('calls', '5, errors present')

    releaseEarlier()
    expect(hub().badgeLabels).toStrictEqual({ calls: '5, errors present' })

    releaseNewest()
    expect(hub().badgeLabels).toStrictEqual({})
  })

  it('drops nothing more for a release run twice', () => {
    report('calls', '3')
    const release = report('calls', '4')

    release()
    release()

    expect(hub().badgeLabels).toStrictEqual({ calls: '3' })
  })

  it("keeps each tab's reports to itself", () => {
    const releaseCalls = report('calls', '3')
    report('logs', '7, warnings present')

    releaseCalls()

    expect(hub().badgeLabels).toStrictEqual({ logs: '7, warnings present' })
  })

  it('leaves the state as it was for a report repeating the label shown', () => {
    report('calls', '3')
    const before = hub()

    const releaseRepeat = report('calls', '3')
    expect(hub()).toBe(before)

    releaseRepeat()
    expect(hub()).toBe(before)
  })

  it('forgets every report on reset(), and a release from before it leaves a later report', () => {
    const releaseOld = report('calls', '3')

    diagnosticsHubStore.reset()
    expect(hub().badgeLabels).toStrictEqual({})

    const releaseNew = report('calls', '9')
    releaseOld()
    expect(hub().badgeLabels).toStrictEqual({ calls: '9' })
    releaseNew()
    expect(hub().badgeLabels).toStrictEqual({})
  })
})

describe('statusBucket', () => {
  it.each<[number, string]>([
    [100, '1xx'],
    [199, '1xx'],
    [200, '2xx'],
    [302, '3xx'],
    [404, '4xx'],
    [503, '5xx'],
    [599, '5xx'],
  ])('puts %i in %s', (status, bucket) => {
    expect(statusBucket(status)).toBe(bucket)
  })

  it.each([undefined, 0, 99, 600, 1000, Number.NaN])('puts %s in no bucket', (status) => {
    expect(statusBucket(status)).toBeNull()
  })
})
