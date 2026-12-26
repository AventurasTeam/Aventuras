// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useLayoutEffect, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetDiagnosticsGate, clearBuffers, configureDiagnosticsGate } from '@/lib/diagnostics'
import { diagnosticsHubStore, TURNS_SLOT_DEFAULTS } from '@/lib/stores'

import { useBranchTurns } from './use-branch-turns'
import { useTurnsArrival } from './use-turns-arrival'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { stubNavigation } from '../stories/stub-navigation'
import { recordRun, storyRun } from '../stories/turn-fixtures'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
const tier = vi.hoisted(() => ({ current: 'desktop' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.current }))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const FIXTURE: HubStoryFixture = {
  stories: [
    { id: 'story_tower', currentBranchId: 'br_main' },
    { id: 'story_harbor', currentBranchId: 'br_harbor' },
  ],
  branches: [
    {
      id: 'br_main',
      storyId: 'story_tower',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
    },
    {
      id: 'br_fork',
      storyId: 'story_tower',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_40',
      createdAt: 2,
    },
    {
      id: 'br_harbor',
      storyId: 'story_harbor',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 3,
    },
  ],
}

const NOON = 1_767_268_800_000

const PASS = storyRun({
  actionId: 'act_pass',
  kind: 'periodic-classifier',
  branchId: 'br_main',
  anchorEntryId: 'entry_47',
  startedAt: NOON,
  endedAt: NOON + 1200,
  outcome: 'failed',
  outcomeReason: 'timeout',
})
const LATER = storyRun({
  actionId: 'act_later',
  kind: 'per-turn',
  branchId: 'br_main',
  anchorEntryId: 'entry_49',
  startedAt: NOON + 60_000,
  endedAt: NOON + 68_000,
  outcome: 'completed',
})
const ON_FORK = storyRun({
  actionId: 'act_fork',
  kind: 'per-turn',
  branchId: 'br_fork',
  anchorEntryId: 'entry_41',
  startedAt: NOON + 120_000,
  endedAt: NOON + 128_000,
  outcome: 'completed',
})
const IN_HARBOR = storyRun({
  actionId: 'act_harbor',
  kind: 'per-turn',
  branchId: 'br_harbor',
  anchorEntryId: 'entry_3',
  startedAt: NOON + 180_000,
  endedAt: NOON + 188_000,
  outcome: 'completed',
})

const LANDED_ON_PASS = {
  ...TURNS_SLOT_DEFAULTS,
  selection: { kind: 'run', actionId: 'act_pass' },
  expandedTurns: ['br_main:entry_47'],
  focusKey: 'run:act_pass',
}

let reads = createHubStoryReads(FIXTURE)

beforeEach(async () => {
  tier.current = 'desktop'
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  for (const run of [PASS, LATER, ON_FORK, IN_HARBOR]) recordRun(run)
  reads = createHubStoryReads(FIXTURE)
  diagnosticsHubStore.__setReads(reads)
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  clearBuffers()
  __resetDiagnosticsGate()
})

function renderArrival({
  focused = true,
  onCommit = () => {},
}: { focused?: boolean; onCommit?: () => void } = {}) {
  const navigation = stubNavigation(focused)
  const returned: ReturnType<typeof useTurnsArrival>[] = []
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      {children}
    </NavigationContext.Provider>
  )
  const { result, rerender } = renderHook(
    () => {
      const deadEnd = useTurnsArrival(useBranchTurns())
      returned.push(deadEnd)
      useLayoutEffect(onCommit)
      return deadEnd
    },
    { wrapper },
  )
  return {
    deadEnd: () => result.current,
    /** What every render so far got back. */
    returned: () => returned,
    focus: () => act(() => navigation.emit('focus')),
    setTier: (next: string) => {
      tier.current = next
      rerender()
    },
  }
}

const slot = () => diagnosticsHubStore.getHub().slots.turns
const held = () => diagnosticsHubStore.getHub().arrival
const arrive = (actionId: string) =>
  act(() => diagnosticsHubStore.arrive({ tab: 'turns', actionId }, HUB_STORY_DB))

describe('a run arrival that lands', () => {
  it('writes the landing, then consumes the arrival it applied, once', async () => {
    const consume = diagnosticsHubStore.consumeArrival
    const seen: { applied: unknown; wasHeld: boolean; selection: unknown }[] = []
    vi.spyOn(diagnosticsHubStore, 'consumeArrival').mockImplementation((arrival) => {
      seen.push({
        applied: arrival.actionId,
        wasHeld: held() === arrival,
        selection: slot().selection,
      })
      consume(arrival)
    })
    const { deadEnd } = renderArrival()
    await arrive('act_pass')
    expect(slot()).toEqual(LANDED_ON_PASS)
    expect(held()).toBeNull()
    expect(deadEnd()).toBeNull()
    expect(seen).toEqual([
      { applied: 'act_pass', wasHeld: true, selection: { kind: 'run', actionId: 'act_pass' } },
    ])
  })

  it("never hands a landing back as a state that couldn't land", async () => {
    const { returned } = renderArrival()
    await arrive('act_pass')
    expect(returned().filter((value) => value !== null)).toEqual([])
  })

  it("adds the run's outcome to the chips and takes none away", async () => {
    diagnosticsHubStore.setSlot('turns', (current) => ({ ...current, outcomes: ['completed'] }))
    renderArrival()
    await arrive('act_pass')
    expect([...slot().outcomes].sort()).toEqual(['completed', 'failed'])
  })

  it('pushes the detail on phone', async () => {
    tier.current = 'phone'
    renderArrival()
    await arrive('act_pass')
    expect(slot()).toEqual({ ...LANDED_ON_PASS, detailPushed: true })
  })

  it("lands on another branch's run, whose branch the arrival has picked", async () => {
    renderArrival()
    await arrive('act_fork')
    expect(diagnosticsHubStore.getHub().selection).toMatchObject({ branchId: 'br_fork' })
    expect(slot().expandedTurns).toEqual(['br_fork:entry_41'])
    expect(held()).toBeNull()
  })

  it("waits for another story's read, then lands", async () => {
    const release = reads.hold()
    const { deadEnd } = renderArrival()
    let arriving: Promise<void> = Promise.resolve()
    act(() => {
      arriving = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_harbor' }, HUB_STORY_DB)
    })
    expect(held()).toMatchObject({ resolution: 'resolving' })
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
    expect(deadEnd()).toBeNull()
    await act(async () => {
      release()
      await arriving
    })
    expect(slot().selection).toEqual({ kind: 'run', actionId: 'act_harbor' })
    expect(held()).toBeNull()
  })

  it('pushes nothing on phone while the read is out', async () => {
    tier.current = 'phone'
    const release = reads.hold()
    renderArrival()
    let arriving: Promise<void> = Promise.resolve()
    act(() => {
      arriving = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_harbor' }, HUB_STORY_DB)
    })
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
    await act(async () => {
      release()
      await arriving
    })
  })

  it('leaves alone an arrival replaced before its effect runs, and lands the newer one', async () => {
    let replaced = false
    const consumed = vi.spyOn(diagnosticsHubStore, 'consumeArrival')
    renderArrival({
      // A layout effect runs in the same commit, ahead of the hook's own effect.
      onCommit: () => {
        if (replaced || held() === null) return
        replaced = true
        void diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_later' }, HUB_STORY_DB)
      },
    })
    await arrive('act_pass')
    expect(slot().selection).toEqual({ kind: 'run', actionId: 'act_later' })
    // The replaced one's turn would be open beside it.
    expect(slot().expandedTurns).toEqual(['br_main:entry_49'])
    expect(consumed).toHaveBeenCalledTimes(1)
    expect(held()).toBeNull()
  })
})

describe('a run arrival that has nowhere to land', () => {
  it('returns the aged-out state and keeps the arrival held, writing nothing on desktop', async () => {
    const { deadEnd } = renderArrival()
    await arrive('act_gone')
    expect(deadEnd()).toEqual({ kind: 'run-aged-out', actionId: 'act_gone' })
    expect(held()).toMatchObject({ actionId: 'act_gone', resolution: 'aged-out' })
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
  })

  it('pushes the detail on phone while the state stands', async () => {
    tier.current = 'phone'
    const { deadEnd } = renderArrival()
    await arrive('act_gone')
    expect(deadEnd()).toEqual({ kind: 'run-aged-out', actionId: 'act_gone' })
    expect(slot()).toEqual({ ...TURNS_SLOT_DEFAULTS, detailPushed: true })
    expect(held()).not.toBeNull()
  })

  it('pushes it once the window has narrowed to a phone', async () => {
    const { setTier } = renderArrival()
    await arrive('act_gone')
    expect(slot().detailPushed).toBe(false)
    setTier('phone')
    expect(slot().detailPushed).toBe(true)
  })

  it('pushes nothing for a state replaced before its effect runs', async () => {
    tier.current = 'phone'
    const release = reads.hold()
    let newer: Promise<void> | null = null
    renderArrival({
      // Ahead of the hook's own effect again; the newer one waits for another story's read.
      onCommit: () => {
        if (newer !== null || held() === null) return
        newer = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_harbor' }, HUB_STORY_DB)
      },
    })
    await arrive('act_gone')
    expect(held()).toMatchObject({ actionId: 'act_harbor', resolution: 'resolving' })
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
    await act(async () => {
      release()
      await newer
    })
  })

  it('returns the state for a run evicted while another screen covered the hub', async () => {
    const { deadEnd, focus } = renderArrival({ focused: false })
    await arrive('act_pass')
    act(() => clearBuffers())
    focus()
    expect(deadEnd()).toEqual({ kind: 'run-aged-out', actionId: 'act_pass' })
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
  })

  it("returns the state once a refresh has moved the pick off the run's deleted branch", async () => {
    const { deadEnd, focus } = renderArrival({ focused: false })
    await arrive('act_fork')
    await act(async () => {
      const left = FIXTURE.branches.filter((branch) => branch.id !== 'br_fork')
      diagnosticsHubStore.__setReads(createHubStoryReads({ ...FIXTURE, branches: left }))
      await diagnosticsHubStore.refreshSelection(HUB_STORY_DB)
    })
    expect(diagnosticsHubStore.getHub().selection).toMatchObject({ branchId: 'br_main' })
    focus()
    expect(deadEnd()).toEqual({ kind: 'run-aged-out', actionId: 'act_fork' })
  })
})

describe('on tablet, where both panes show', () => {
  it('lands without pushing the detail', async () => {
    tier.current = 'tablet'
    renderArrival()
    await arrive('act_pass')
    expect(slot()).toEqual(LANDED_ON_PASS)
  })

  it("pushes nothing for a state that couldn't land", async () => {
    tier.current = 'tablet'
    const { deadEnd } = renderArrival()
    await arrive('act_gone')
    expect(deadEnd()).toEqual({ kind: 'run-aged-out', actionId: 'act_gone' })
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
  })
})

describe('a covered hub', () => {
  it('applies nothing, and lands the arrival once it has the focus', async () => {
    tier.current = 'phone'
    const { deadEnd, focus } = renderArrival({ focused: false })
    await arrive('act_pass')
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
    expect(deadEnd()).toBeNull()
    expect(held()).toMatchObject({ actionId: 'act_pass', resolution: 'ready' })
    focus()
    expect(slot()).toEqual({ ...LANDED_ON_PASS, detailPushed: true })
    expect(held()).toBeNull()
  })

  it('neither shows nor pushes an aged-out state', async () => {
    tier.current = 'phone'
    const { deadEnd } = renderArrival({ focused: false })
    await arrive('act_gone')
    expect(deadEnd()).toBeNull()
    expect(slot()).toBe(TURNS_SLOT_DEFAULTS)
  })
})
