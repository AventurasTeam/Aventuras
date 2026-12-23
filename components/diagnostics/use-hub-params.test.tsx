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

function mountHub(params: HubRouteParams, reactStrictMode = false) {
  return renderHook(
    ({ current }: { current: HubRouteParams }) => useHubParams(current, clearParams, HUB_STORY_DB),
    { initialProps: { current: params }, reactStrictMode },
  )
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
})
