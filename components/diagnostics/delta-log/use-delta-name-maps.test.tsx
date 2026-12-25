// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { useMemo } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DeltaNameMap } from '@/lib/history'

import { __setDeltaLogReads, type DeltaLogReads } from './reads'
import { useDeltaLogPages } from './use-delta-log-pages'
import { useDeltaNameMaps } from './use-delta-name-maps'

const NAMES: Readonly<Record<string, DeltaNameMap>> = {
  br_main: [{ table: 'entities', id: 'char_kael', name: 'Entity · Kael' }],
  br_fork: [{ table: 'entities', id: 'char_kael', name: 'Entity · Kael the Grey' }],
}

const MAIN = ['br_main']
const BOTH = ['br_main', 'br_fork']

function swapReads() {
  const nameMap = vi.fn<DeltaLogReads['nameMap']>(async (branchId) => NAMES[branchId])
  const page = vi.fn<DeltaLogReads['page']>(async () => ({ rows: [], next: null }))
  __setDeltaLogReads({ nameMap, page })
  return { nameMap, page, loaded: () => nameMap.mock.calls.map(([branchId]) => branchId) }
}

afterEach(() => {
  cleanup()
  __setDeltaLogReads()
})

type Props = { search: string; branchIds: readonly string[]; version: number }

function useSearchedLog({ search, branchIds, version }: Props) {
  const mapsFor = useDeltaNameMaps(version)
  const request = useMemo(
    () => ({
      scope: { kind: 'story', branchIds } as const,
      sources: null,
      tables: null,
      timeRange: 'all' as const,
      actionId: null,
      search,
    }),
    [search, branchIds],
  )
  return useDeltaLogPages({ request, version, mapsFor, through: null })
}

describe('the maps a list read loads', () => {
  async function openLog(initial: Props) {
    const reads = swapReads()
    const hook = renderHook(useSearchedLog, { initialProps: initial })
    await waitFor(() => expect(reads.page).toHaveBeenCalledTimes(1))
    /** Each change is one read of the list, so the loads it caused have all been asked for. */
    async function change(props: Props) {
      const before = reads.page.mock.calls.length
      hook.rerender(props)
      await waitFor(() => expect(reads.page).toHaveBeenCalledTimes(before + 1))
    }
    return { ...reads, change }
  }

  it('are none with a blank text, across a scope change and a refresh', async () => {
    const { change, loaded } = await openLog({ search: '', branchIds: MAIN, version: 0 })
    await change({ search: '', branchIds: BOTH, version: 0 })
    await change({ search: '', branchIds: BOTH, version: 1 })
    await change({ search: '   ', branchIds: BOTH, version: 1 })
    expect(loaded()).toEqual([])
  })

  it('are one per branch once there is a text, and none for more keystrokes or a cleared one', async () => {
    const { change, loaded } = await openLog({ search: '', branchIds: BOTH, version: 0 })
    await change({ search: 'K', branchIds: BOTH, version: 0 })
    expect(loaded()).toEqual(['br_main', 'br_fork'])

    for (const search of ['Ka', 'Kae', 'Kael', 'Kael t'])
      await change({ search, branchIds: BOTH, version: 0 })
    await change({ search: '', branchIds: BOTH, version: 0 })
    await change({ search: '', branchIds: BOTH, version: 1 })
    expect(loaded()).toEqual(['br_main', 'br_fork'])
  })

  it('are the branch not held on a wider scope, and each again on a refresh', async () => {
    const { change, loaded } = await openLog({ search: 'Kael', branchIds: MAIN, version: 0 })
    expect(loaded()).toEqual(['br_main'])
    await change({ search: 'Kael', branchIds: BOTH, version: 0 })
    expect(loaded()).toEqual(['br_main', 'br_fork'])
    await change({ search: 'Kael', branchIds: BOTH, version: 1 })
    expect(loaded()).toEqual(['br_main', 'br_fork', 'br_main', 'br_fork'])
  })

  it("match each branch's rows by that branch's own names", async () => {
    const { page } = await openLog({ search: 'Grey', branchIds: BOTH, version: 0 })
    expect(page.mock.calls[0][0].filters.text).toMatchObject({
      targets: [{ branchId: 'br_fork', table: 'entities', id: 'char_kael' }],
    })
  })
})

describe('useDeltaNameMaps', () => {
  const renderMaps = () =>
    renderHook(({ version }: { version: number }) => useDeltaNameMaps(version), {
      initialProps: { version: 0 },
    })

  it('loads nothing by itself, and changes identity with the version alone', () => {
    const { nameMap } = swapReads()
    const { result, rerender } = renderMaps()
    const first = result.current
    rerender({ version: 0 })
    expect(result.current).toBe(first)
    rerender({ version: 1 })
    expect(result.current).not.toBe(first)
    expect(nameMap).not.toHaveBeenCalled()
  })

  it('gives the maps by branch, two askers sharing one load', async () => {
    const { loaded } = swapReads()
    const { result } = renderMaps()
    const [one, two] = await Promise.all([result.current(MAIN), result.current(BOTH)])
    expect(one).toStrictEqual(new Map([['br_main', NAMES.br_main]]))
    expect(two).toStrictEqual(new Map(Object.entries(NAMES)))
    expect(loaded()).toEqual(['br_main', 'br_fork'])
  })

  it('fails the asker whose load fails, keeping the branches that loaded and not the failure', async () => {
    const { nameMap, loaded } = swapReads()
    nameMap.mockImplementation(async (branchId) => {
      if (branchId === 'br_fork' && nameMap.mock.calls.length === 2) throw new Error('busy')
      return NAMES[branchId]
    })
    const { result } = renderMaps()
    await expect(result.current(BOTH)).rejects.toThrow('busy')
    await expect(result.current(BOTH)).resolves.toStrictEqual(new Map(Object.entries(NAMES)))
    expect(loaded()).toEqual(['br_main', 'br_fork', 'br_fork'])
  })
})
