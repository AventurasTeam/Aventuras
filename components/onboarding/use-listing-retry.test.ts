// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { installedModelsStore } from '@/lib/stores'

import { listingRetryActive, useListingRetry } from './use-listing-retry'

// As the wizard's `refresh` does: the scan begins synchronously, so the hook reads it as `newest`.
let scans: number[] = []
const refresh = () => {
  scans.push(installedModelsStore.beginRefresh())
}
const lastScan = () => scans[scans.length - 1]!

function mount(initial: { active: boolean }) {
  const onFailed = vi.fn()
  const view = renderHook(
    ({ active }) => {
      // The same reading `useInstalledModels` gives the wizard.
      const status = installedModelsStore.useInstalledModels((s) => s.status)
      const { newest, landed } = installedModelsStore.useRefreshes()
      const listingFailed = status === 'error' && newest === landed
      return useListingRetry({ active, listingFailed, refresh, onFailed })
    },
    { initialProps: initial },
  )
  return { onFailed, view }
}

beforeEach(() => {
  installedModelsStore.__reset()
  scans = []
})

afterEach(() => {
  cleanup()
})

describe('useListingRetry', () => {
  it('refuses again when the scan the retry began fails', () => {
    const { onFailed, view } = mount({ active: true })

    act(() => view.result.current())
    expect(onFailed).not.toHaveBeenCalled()

    act(() => installedModelsStore.failRefresh(lastScan(), 'disk unreadable'))

    expect(onFailed).toHaveBeenCalledTimes(1)
  })

  it('stays quiet while the scan is in flight', () => {
    const { onFailed, view } = mount({ active: true })
    act(() => installedModelsStore.failRefresh(installedModelsStore.beginRefresh(), 'first'))

    act(() => view.result.current())

    expect(onFailed).not.toHaveBeenCalled()
  })

  it('does not refuse when the retried scan lands a listing', () => {
    const { onFailed, view } = mount({ active: true })

    act(() => view.result.current())
    act(() => installedModelsStore.settleRefresh(lastScan(), []))

    expect(onFailed).not.toHaveBeenCalled()
  })

  it('ignores a later scan the user did not start, once the retry has landed', () => {
    const { onFailed, view } = mount({ active: true })
    act(() => view.result.current())
    act(() => installedModelsStore.settleRefresh(lastScan(), []))

    act(() => installedModelsStore.failRefresh(installedModelsStore.beginRefresh(), 'background'))

    expect(onFailed).not.toHaveBeenCalled()
  })

  it('does nothing for a failure when no retry was pressed', () => {
    const { onFailed } = mount({ active: true })

    act(() => installedModelsStore.failRefresh(installedModelsStore.beginRefresh(), 'background'))

    expect(onFailed).not.toHaveBeenCalled()
  })

  it('drops the retry when the wizard leaves Step 4 before the scan lands', () => {
    const { onFailed, view } = mount({ active: listingRetryActive(4, 'curated') })
    act(() => view.result.current())

    view.rerender({ active: listingRetryActive(3, 'curated') })
    act(() => installedModelsStore.failRefresh(lastScan(), 'late'))

    expect(onFailed).not.toHaveBeenCalled()
  })

  it('drops the retry when the pick leaves the curated group, and keeps it on a curated pick', () => {
    const { onFailed, view } = mount({ active: listingRetryActive(4, 'curated') })
    act(() => view.result.current())

    view.rerender({ active: listingRetryActive(4, 'provider') })
    act(() => installedModelsStore.failRefresh(lastScan(), 'late'))
    expect(onFailed).not.toHaveBeenCalled()

    view.rerender({ active: listingRetryActive(4, 'curated') })
    act(() => view.result.current())
    act(() => installedModelsStore.failRefresh(lastScan(), 'again'))
    expect(onFailed).toHaveBeenCalledTimes(1)
  })

  it('reports each failed retry once', () => {
    const { onFailed, view } = mount({ active: true })

    act(() => view.result.current())
    act(() => installedModelsStore.failRefresh(lastScan(), 'again'))
    act(() => view.result.current())
    act(() => installedModelsStore.failRefresh(lastScan(), 'again, differently'))

    expect(onFailed).toHaveBeenCalledTimes(2)
  })
})
