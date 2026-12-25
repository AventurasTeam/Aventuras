import { afterEach, describe, expect, it, vi } from 'vitest'

import { db } from '@/lib/db'
import { diagnosticsHubStore, type HubArrival } from '@/lib/stores'

import { leaveDeadEnd, pressTurns } from './press-turns'
import { pushDetail, selectRun } from './turns-slot'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'

const EDIT_ARRIVAL: HubArrival = {
  tab: 'turns',
  focusBranchId: 'br_main',
  focusDeltaId: 'delta_1',
}

function storyReads() {
  return createHubStoryReads({
    stories: [{ id: 's1', currentBranchId: 'br_main' }],
    branches: [
      {
        id: 'br_main',
        storyId: 's1',
        name: 'main',
        parentBranchId: null,
        forkEntryId: null,
        createdAt: 1,
      },
    ],
  })
}

const hub = () => diagnosticsHubStore.getHub()

afterEach(() => {
  vi.restoreAllMocks()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
})

describe('pressTurns', () => {
  it("applies the update to the inspector's slot", () => {
    pressTurns((slot) => selectRun(slot, 'act_1'))

    expect(hub().slots.turns.selection).toEqual({ kind: 'run', actionId: 'act_1' })
  })

  it('consumes an arrival that aged out, a press that changes nothing included', async () => {
    await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_gone' }, HUB_STORY_DB)
    expect(hub().arrival).toMatchObject({ tab: 'turns', resolution: 'aged-out' })

    pressTurns((slot) => slot)

    expect(hub().arrival).toBeNull()
  })

  it('leaves one still resolving, and consumes it once it is ready', async () => {
    const reads = storyReads()
    const release = reads.hold()
    diagnosticsHubStore.__setReads(reads)
    const pending = diagnosticsHubStore.arrive(EDIT_ARRIVAL, HUB_STORY_DB)
    expect(hub().arrival).toMatchObject({ resolution: 'resolving' })

    pressTurns((slot) => selectRun(slot, 'act_1'))
    expect(hub().arrival).toMatchObject({ resolution: 'resolving' })

    release()
    await pending
    expect(hub().arrival).toMatchObject({ resolution: 'ready' })
    pressTurns((slot) => slot)
    expect(hub().arrival).toBeNull()
  })

  it("leaves another tab's arrival held", async () => {
    await diagnosticsHubStore.arrive({ tab: 'deltas', actionId: 'act_1' }, HUB_STORY_DB)

    pressTurns((slot) => selectRun(slot, 'act_1'))

    expect(hub().arrival).toEqual({ tab: 'deltas', actionId: 'act_1' })
  })
})

describe('leaveDeadEnd', () => {
  const TO_CALLS: HubArrival = { tab: 'calls', actionId: 'act_gone' }

  it('steps the pushed detail back, keeps the selection, and opens the tab it is sent to', async () => {
    await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_gone' }, HUB_STORY_DB)
    diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(selectRun(slot, 'act_1'), true))

    leaveDeadEnd(TO_CALLS)

    expect(hub().activeTab).toBe('calls')
    expect(hub().arrival).toBeNull()
    expect(hub().slots.calls.actionId).toBe('act_gone')
    expect(hub().slots.turns).toMatchObject({
      detailPushed: false,
      selection: { kind: 'run', actionId: 'act_1' },
    })
  })

  it('sends the arrival with the app database, once the push is gone', () => {
    diagnosticsHubStore.setSlot('turns', (slot) => pushDetail(slot, true))
    const pushedWhenSent: boolean[] = []
    const arrive = vi.spyOn(diagnosticsHubStore, 'arrive').mockImplementation(async () => {
      pushedWhenSent.push(hub().slots.turns.detailPushed)
    })

    leaveDeadEnd(TO_CALLS)

    expect(arrive).toHaveBeenCalledExactlyOnceWith(TO_CALLS, db)
    expect(pushedWhenSent).toEqual([false])
  })
})
