// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { __resetDiagnosticsGate, clearBuffers, configureDiagnosticsGate } from '@/lib/diagnostics'
import { diagnosticsHubStore, HUB_INITIAL_STATE, type HubState } from '@/lib/stores'

import { turnsBack } from './turns-back'
import { pushDetail, pushRun, pushTurn } from './turns-slot'
import { __setDeltaLogReads } from '../delta-log/reads'
import { createDeltaLogStoryReads } from '../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { stubNavigation } from '../stories/stub-navigation'
import { recordRun, storyRun } from '../stories/turn-fixtures'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({
    children,
    numberOfLines,
    className,
  }: {
    children: ReactNode
    numberOfLines?: number
    className?: string
  }) => (
    <output data-lines={numberOfLines} className={className}>
      {children}
    </output>
  ),
}))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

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

const NOON = 1_767_268_800_000
const PASS = storyRun({
  actionId: 'act_3f9a2c11',
  kind: 'periodic-classifier',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  startedAt: NOON,
  endedAt: NOON + 1200,
  outcome: 'completed',
})

beforeEach(async () => {
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  recordRun(PASS)
  const { reads } = createDeltaLogStoryReads(
    [],
    {},
    {
      br_main: [
        {
          entryId: 'entry_47',
          position: 47,
          kind: 'ai_reply',
          createPosition: 91,
          createActionId: 'act_reply_47',
        },
      ],
    },
  )
  __setDeltaLogReads(reads)
  diagnosticsHubStore.__setReads(createHubStoryReads(FIXTURE))
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
  clearBuffers()
  __resetDiagnosticsGate()
})

const slot = () => diagnosticsHubStore.getHub().slots.turns
const arriveAtAGoneRun = () =>
  diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_0dd5ee01' }, HUB_STORY_DB)

function renderSubtitle(): HTMLElement {
  const { Subtitle } = turnsBack
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Subtitle />
    </QueryClientProvider>,
  )
  return screen.getByRole('status')
}

const expectSubtitle = (text: string) => {
  const line = renderSubtitle()
  return waitFor(() => expect(line.textContent).toBe(text))
}

describe('turnsBack', () => {
  it("is pushed by its own slot's push alone, whatever the other tabs hold", () => {
    const { probe, calls, logs, deltas, turns } = HUB_INITIAL_STATE.slots
    const others: HubState = {
      ...HUB_INITIAL_STATE,
      selection: { status: 'ready', storyId: 'story_tower', branchId: 'br_main', branches: [] },
      slots: {
        probe: {
          ...probe,
          open: {
            kind: 'capture',
            branchId: 'br_main',
            captureId: 'pc_1',
            entryNumber: 46,
            simulate: null,
          },
        },
        turns,
        calls: { ...calls, expandedId: 'call_1' },
        logs: { ...logs, expandedId: 'log_1' },
        deltas: { ...deltas, actionId: 'act_1' },
      },
    }
    expect(turnsBack.isPushed(others)).toBe(false)
    const pushed = {
      ...others,
      slots: { ...others.slots, turns: { ...turns, detailPushed: true } },
    }
    expect(turnsBack.isPushed(pushed)).toBe(true)
  })

  // The shell swaps the tab for its own prompt, so a push left standing hides the story picker.
  it("pushes nothing with no story picked, but a held arrival's state", () => {
    const { turns } = HUB_INITIAL_STATE.slots
    const pushed: HubState = {
      ...HUB_INITIAL_STATE,
      slots: { ...HUB_INITIAL_STATE.slots, turns: { ...turns, detailPushed: true } },
    }
    expect(turnsBack.isPushed(pushed)).toBe(false)
    const resolving: HubState = {
      ...pushed,
      selection: { status: 'resolving', storyId: 'story_tower', branchId: null },
    }
    expect(turnsBack.isPushed(resolving)).toBe(false)

    const agedOut: HubState['arrival'] = {
      tab: 'turns',
      actionId: 'act_0dd5ee01',
      targetBranchId: null,
      resolution: 'aged-out',
    }
    expect(turnsBack.isPushed({ ...pushed, arrival: agedOut })).toBe(true)
    expect(turnsBack.isPushed({ ...resolving, arrival: agedOut })).toBe(true)
    const otherTabs: HubState['arrival'] = { tab: 'deltas', actionId: 'act_0dd5ee01' }
    expect(turnsBack.isPushed({ ...pushed, arrival: otherTabs })).toBe(false)
  })

  it('steps the detail back and keeps the selection', () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, PASS.actionId))
    turnsBack.stepBack()
    expect(slot()).toMatchObject({
      detailPushed: false,
      selection: { kind: 'run', actionId: PASS.actionId },
    })
  })

  it('is a press: it ends the aged-out arrival whose state it steps back from', async () => {
    await arriveAtAGoneRun()
    diagnosticsHubStore.setSlot('turns', (current) => pushDetail(current, true))
    turnsBack.stepBack()
    expect(slot().detailPushed).toBe(false)
    expect(diagnosticsHubStore.getHub().arrival).toBeNull()
  })
})

describe('the subtitle', () => {
  it("names a turn by its entry, in the picked branch's own numbers", async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushTurn(current, 'br_main:entry_47'))
    await expectSubtitle('entry #47')
  })

  it('names a run by its kind and short id', async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, PASS.actionId))
    await expectSubtitle('classifier 3f9a2c')
  })

  it("names the aged-out run an arrival came for, over an earlier selection's", async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, PASS.actionId))
    await arriveAtAGoneRun()
    await expectSubtitle('turn 0dd5ee aged out')
  })

  it('names a run whose capture is still held as not shown, not aged out', async () => {
    // Its branch is gone, so nothing can open it, though the buffer still holds it.
    recordRun(storyRun({ actionId: 'act_7777beef', branchId: 'br_gone', startedAt: NOON }))
    await diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_7777beef' }, HUB_STORY_DB)
    expect(diagnosticsHubStore.getHub().arrival).toMatchObject({ resolution: 'aged-out' })
    await expectSubtitle('turn 7777be not shown')
  })

  it("keeps to the selection while a run's arrival is pending, not while an edit's is", async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushTurn(current, 'br_main:entry_47'))
    await diagnosticsHubStore.arrive({ tab: 'turns', actionId: PASS.actionId }, HUB_STORY_DB)
    await expectSubtitle('entry #47')
    cleanup()
    await diagnosticsHubStore.arrive(
      { tab: 'turns', focusBranchId: 'br_main', focusDeltaId: 'delta_1' },
      HUB_STORY_DB,
    )
    await expectSubtitle('user edit')
  })

  it('names a user edit with no turn to show, over the selection beneath it', async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, PASS.actionId))
    await diagnosticsHubStore.arrive(
      { tab: 'turns', focusBranchId: 'br_gone', focusDeltaId: 'd_edit' },
      HUB_STORY_DB,
    )
    expect(diagnosticsHubStore.getHub().arrival).toMatchObject({ resolution: 'aged-out' })
    await expectSubtitle('user edit')
  })

  it('goes back to the selection once that arrival is consumed', async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, PASS.actionId))
    await diagnosticsHubStore.arrive(
      { tab: 'turns', focusBranchId: 'br_gone', focusDeltaId: 'd_edit' },
      HUB_STORY_DB,
    )
    const line = renderSubtitle()
    const { arrival } = diagnosticsHubStore.getHub()
    if (arrival === null) throw new Error('no arrival is held')
    act(() => diagnosticsHubStore.consumeArrival(arrival))
    await waitFor(() => expect(line.textContent).toBe('classifier 3f9a2c'))
  })

  it('leaves the aged-out arrival to the hub on top while this one is covered', async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, PASS.actionId))
    await arriveAtAGoneRun()
    const { Subtitle } = turnsBack
    const covered = stubNavigation(false).value as unknown as NavigationValue
    render(
      <NavigationContext.Provider value={covered}>
        <QueryClientProvider client={createQueryClient()}>
          <Subtitle />
        </QueryClientProvider>
      </NavigationContext.Provider>,
    )
    expect(screen.getByRole('status').textContent).toBe('classifier 3f9a2c')
  })

  it('says nothing is selected once the selection has gone from under it', async () => {
    diagnosticsHubStore.setSlot('turns', (current) => pushDetail(current, true))
    await expectSubtitle('nothing selected')
  })

  it("is one line that shrinks, so a long one doesn't overrun the bar's actions", () => {
    const line = renderSubtitle()
    expect(line.dataset.lines).toBe('1')
    expect(line.classList).toContain('shrink')
  })
})
