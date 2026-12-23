// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { diagnosticsHubStore } from '@/lib/stores'

import { HUB_STORY_DB } from './stories/hub-story-reads'
import { useHubParams, type HubRouteParams } from './use-hub-params'

const clearParams = vi.fn<() => void>()

beforeEach(() => {
  clearParams.mockReset()
  vi.spyOn(diagnosticsHubStore, 'selectFromParam').mockResolvedValue(undefined)
  vi.spyOn(diagnosticsHubStore, 'refreshSelection').mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type HubProps = { current: HubRouteParams; enabled?: boolean }

function mountHub(params: HubRouteParams, reactStrictMode = false, enabled = true) {
  const initialProps: HubProps = { current: params, enabled }
  return renderHook(
    ({ current, enabled: on = true }: HubProps) =>
      useHubParams(current, clearParams, HUB_STORY_DB, on),
    { initialProps, reactStrictMode },
  )
}

const mountHubOff = (params: HubRouteParams, reactStrictMode = false) =>
  mountHub(params, reactStrictMode, false)

function expectUntouched() {
  expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
  expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  expect(clearParams).not.toHaveBeenCalled()
}

describe('useHubParams', () => {
  it('hands a branch param to selectFromParam once and clears it', () => {
    const { rerender } = mountHub({ branch: 'br_1' })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'branch', branchId: 'br_1' },
      HUB_STORY_DB,
    )
    expect(clearParams).toHaveBeenCalledTimes(1)

    // A render still carrying it, before the clear lands, applies nothing again.
    rerender({ current: { branch: 'br_1' } })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(clearParams).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  })

  it('hands a story param to selectFromParam once and clears it', () => {
    mountHub({ story: 'story_1' })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'story', storyId: 'story_1' },
      HUB_STORY_DB,
    )
    expect(clearParams).toHaveBeenCalledTimes(1)
  })

  // The menu pops back to a mounted hub and sets the same param on it again.
  it('applies the same param again once it arrives after the clear', () => {
    const { rerender } = mountHub({ branch: 'br_1' })
    rerender({ current: {} })
    rerender({ current: { branch: 'br_1' } })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(2)
    expect(clearParams).toHaveBeenCalledTimes(2)
    expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
  })

  // The same id under the other param is a different arrival.
  it('applies a different param that arrives before the clear lands', () => {
    const { rerender } = mountHub({ branch: 'id_1' })
    rerender({ current: { story: 'id_1' } })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(2)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenLastCalledWith(
      { kind: 'story', storyId: 'id_1' },
      HUB_STORY_DB,
    )
    expect(clearParams).toHaveBeenCalledTimes(2)
  })

  it('reads a repeated or empty param as none', () => {
    mountHub({ branch: ['br_1', 'br_2'], story: '' })
    expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
    expect(clearParams).not.toHaveBeenCalled()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('lets branch win over story', () => {
    mountHub({ branch: 'br_1', story: 'story_2' })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'branch', branchId: 'br_1' },
      HUB_STORY_DB,
    )
  })

  it('runs the mount refresh once with no param, and a later param applies without one', () => {
    const { rerender } = mountHub({})
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledWith(HUB_STORY_DB)

    rerender({ current: {} })
    rerender({ current: { story: 'story_1' } })
    rerender({ current: {} })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it("applies a param, and refreshes, once through StrictMode's effect replay", () => {
    mountHub({ branch: 'br_1' }, true)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(clearParams).toHaveBeenCalledTimes(1)
    cleanup()
    mountHub({}, true)
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])(
    'holds a param while diagnostics is off and applies it once on turning on (StrictMode %s)',
    (reactStrictMode) => {
      const { rerender } = mountHubOff({ branch: 'br_1' }, reactStrictMode)
      rerender({ current: { branch: 'br_1' }, enabled: false })
      expectUntouched()

      rerender({ current: { branch: 'br_1' }, enabled: true })
      rerender({ current: { branch: 'br_1' }, enabled: true })
      rerender({ current: {}, enabled: true })
      expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
      expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
        { kind: 'branch', branchId: 'br_1' },
        HUB_STORY_DB,
      )
      expect(clearParams).toHaveBeenCalledTimes(1)
      expect(diagnosticsHubStore.refreshSelection).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])(
    'runs the mount refresh once on turning on with no param (StrictMode %s)',
    (reactStrictMode) => {
      const { rerender } = mountHubOff({}, reactStrictMode)
      expectUntouched()

      rerender({ current: {}, enabled: true })
      rerender({ current: {}, enabled: false })
      rerender({ current: {}, enabled: true })
      expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
      expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledWith(HUB_STORY_DB)
      expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
      expect(clearParams).not.toHaveBeenCalled()
    },
  )

  it('applies the param that is there on turning on, not the one it opened with', () => {
    const { rerender } = mountHubOff({ branch: 'br_1' })
    rerender({ current: { story: 'story_2' }, enabled: false })
    rerender({ current: { story: 'story_2' }, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledWith(
      { kind: 'story', storyId: 'story_2' },
      HUB_STORY_DB,
    )
  })

  it('runs the mount refresh when the param it opened with is gone on turning on', () => {
    const { rerender } = mountHubOff({ branch: 'br_1' })
    rerender({ current: {}, enabled: false })
    rerender({ current: {}, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).not.toHaveBeenCalled()
    expect(diagnosticsHubStore.refreshSelection).toHaveBeenCalledTimes(1)
  })

  it('applies a param again that arrives while diagnostics is off, once it is on', () => {
    const { rerender } = mountHub({ branch: 'br_1' })
    rerender({ current: {}, enabled: false })
    rerender({ current: { branch: 'br_1' }, enabled: false })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(1)

    rerender({ current: { branch: 'br_1' }, enabled: true })
    expect(diagnosticsHubStore.selectFromParam).toHaveBeenCalledTimes(2)
    expect(clearParams).toHaveBeenCalledTimes(2)
  })
})
