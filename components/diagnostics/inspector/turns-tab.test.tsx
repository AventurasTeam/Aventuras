// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { __resetDiagnosticsGate, clearBuffers, configureDiagnosticsGate } from '@/lib/diagnostics'
import { diagnosticsHubStore } from '@/lib/stores'

import { pushRun, stepBack } from './turns-slot'
import { TurnsTab } from './turns-tab'
import { __setDeltaLogReads } from '../delta-log/reads'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { recordRun, storyRun } from '../stories/turn-fixtures'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
// Stubbed: each renders through chrome the unit bundler can't load.
vi.mock('@/components/shells/master-detail-layout', () => ({
  MasterDetailLayout: ({
    listPane,
    detailPane,
  }: {
    listPane: ReactNode
    detailPane: ReactNode
  }) => (
    <div>
      {listPane}
      {detailPane}
    </div>
  ),
}))
vi.mock('./tree-pane', () => ({
  TreePane: ({ visible }: { visible: boolean }) => <p>{visible ? 'tree shown' : 'tree hidden'}</p>,
}))
vi.mock('./detail-pane', () => ({ DetailPane: () => <p>detail</p> }))
vi.mock('./detail-states', () => ({
  NoSelection: () => <p>no selection</p>,
  RunAgedOut: () => <p>aged out</p>,
  EditUnplaced: () => <p>edit unplaced</p>,
}))

const FIXTURE: HubStoryFixture = {
  stories: [{ id: 'story_tower', currentBranchId: 'br_main' }],
  branches: [
    {
      id: 'br_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
  ],
}

beforeEach(() => {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
  __setDeltaLogReads(createDeltaLogStoryReads([]).reads)
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
  clearBuffers()
  __resetDiagnosticsGate()
})

const drawn = () => screen.queryAllByText(/./).map((line) => line.textContent)

const renderTab = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <TurnsTab />
    </QueryClientProvider>,
  )

/** Sent with no story picked, for a branch whose story can't be read. */
const arriveAtAnUnreadableEdit = () =>
  diagnosticsHubStore.arrive(
    { tab: 'turns', focusBranchId: 'br_gone', focusDeltaId: 'delta_1' },
    HUB_STORY_DB,
  )

describe('TurnsTab on phone', () => {
  // Handed its focus while hidden, a list gives it up, or on native tries for it without end.
  it('tells the tree it shows only while no detail is pushed over it', async () => {
    recordRun(storyRun({ actionId: 'act_pass' }))
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    renderTab()
    expect(drawn()).toEqual(['tree shown'])

    act(() => diagnosticsHubStore.setSlot('turns', (slot) => pushRun(slot, 'act_pass')))
    expect(drawn()).toEqual(['tree hidden', 'detail'])

    act(() => diagnosticsHubStore.setSlot('turns', stepBack))
    expect(drawn()).toEqual(['tree shown'])
  })

  it('comes back to the tree once the note its pushed detail stood for went with the hub', async () => {
    recordRun(storyRun({ actionId: 'act_pass' }))
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    diagnosticsHubStore.setSlot('turns', (slot) => pushRun(slot, 'act_gone'))
    renderTab()
    const slot = () => diagnosticsHubStore.getHub().slots.turns
    expect(slot()).toMatchObject({ selection: null, agedOutNote: true, detailPushed: true })
    expect(drawn()).toEqual(['tree hidden', 'no selection'])

    cleanup()
    renderTab()
    expect(drawn()).toEqual(['tree shown'])
    expect(slot()).toMatchObject({ agedOutNote: false, detailPushed: false })
  })

  it('fills the tab with the dead end of an edit it can place in no story', async () => {
    await arriveAtAnUnreadableEdit()
    renderTab()
    expect(diagnosticsHubStore.getHub()).toMatchObject({
      selection: { status: 'none' },
      arrival: { resolution: 'aged-out' },
    })
    expect(drawn()).toEqual(['edit unplaced'])
  })

  it("draws nothing once its story is gone, while a held edit's reads are out", async () => {
    const { reads } = createDeltaLogStoryReads([])
    __setDeltaLogReads({ ...reads, row: () => new Promise(() => {}) })
    await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
    renderTab()
    await act(async () => {
      await diagnosticsHubStore.arrive(
        { tab: 'turns', focusBranchId: 'br_main', focusDeltaId: 'delta_1' },
        HUB_STORY_DB,
      )
      diagnosticsHubStore.__setReads(createHubStoryReads({ stories: [], branches: [] }))
      await diagnosticsHubStore.refreshSelection(HUB_STORY_DB)
    })
    expect(diagnosticsHubStore.getHub()).toMatchObject({
      selection: { status: 'none' },
      arrival: { resolution: 'ready' },
    })
    expect(drawn()).toEqual([])
  })
})
