// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useLayoutEffect, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Delta } from '@/lib/db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  logger,
} from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'
import {
  diagnosticsHubStore,
  TURNS_SLOT_DEFAULTS,
  type HubArrival,
  type PendingArrival,
} from '@/lib/stores'

import { groupTurns, type Turn } from './group-turns'
import { pressTurns } from './press-turns'
import { selectTurn } from './turns-slot'
import { useBranchTurns } from './use-branch-turns'
import { useTurnsArrival } from './use-turns-arrival'
import { __setDeltaLogReads, type DeltaLogReads } from '../delta-log/reads'
import { storyDelta } from '../stories/delta-fixtures'
import { createHubStoryReads, HUB_STORY_DB, type HubStoryFixture } from '../stories/hub-story-reads'
import { stubNavigation } from '../stories/stub-navigation'
import { recordRun, storyRun, TURN_BRANCH } from '../stories/turn-fixtures'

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
  const { result, rerender, unmount } = renderHook(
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
    returned: () => returned,
    focus: () => act(() => navigation.emit('focus')),
    cover: () => act(() => navigation.emit('blur')),
    leave: unmount,
    coverAndLeave: () =>
      act(() => {
        navigation.emit('blur')
        unmount()
      }),
    setTier: (next: string) => {
      tier.current = next
      rerender()
    },
  }
}

const slot = () => diagnosticsHubStore.getHub().slots.turns
const held = () => diagnosticsHubStore.getHub().arrival
/** The arrival as the inspector's; undefined for another tab's, or none. */
const asTurns = (arrival: PendingArrival | null) => (arrival?.tab === 'turns' ? arrival : undefined)
const arrive = (actionId: string) =>
  act(() => diagnosticsHubStore.arrive({ tab: 'turns', actionId }, HUB_STORY_DB))

describe('a run arrival that lands', () => {
  it('writes the landing, then consumes the arrival it applied, once', async () => {
    const consume = diagnosticsHubStore.consumeArrival
    const seen: { applied: unknown; wasHeld: boolean; selection: unknown }[] = []
    vi.spyOn(diagnosticsHubStore, 'consumeArrival').mockImplementation((arrival) => {
      seen.push({
        applied: asTurns(arrival)?.actionId,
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

  it('ends with the hub, so reopening it shows no old state', async () => {
    const { leave } = renderArrival()
    await arrive('act_gone')
    leave()
    expect(held()).toBeNull()
  })

  it('ends with the hub after a cover too', async () => {
    const { cover, focus, leave } = renderArrival()
    await arrive('act_gone')
    cover()
    focus()
    leave()
    expect(held()).toBeNull()
  })

  it('stays held as a covered hub closes under the one it stands in', async () => {
    const { cover, leave } = renderArrival()
    await arrive('act_gone')
    cover()
    leave()
    expect(held()).toMatchObject({ actionId: 'act_gone' })
  })

  // With no story picked, the shell swaps a covered hub's body for its prompt.
  it('stays held as the cover itself takes the body away', async () => {
    const { coverAndLeave } = renderArrival()
    await arrive('act_gone')
    coverAndLeave()
    expect(held()).toMatchObject({ actionId: 'act_gone' })
  })

  it('leaves an arrival still resolving to the hub that opens next', async () => {
    const release = reads.hold()
    const { leave } = renderArrival()
    let arriving: Promise<void> = Promise.resolve()
    act(() => {
      arriving = diagnosticsHubStore.arrive({ tab: 'turns', actionId: 'act_harbor' }, HUB_STORY_DB)
    })
    leave()
    expect(held()).toMatchObject({ resolution: 'resolving' })
    await act(async () => {
      release()
      await arriving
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

describe("a user edit's arrival", () => {
  const BOUNDARIES: TurnBoundary[] = [
    {
      entryId: 'entry_u1',
      position: 2,
      kind: 'user_action',
      createPosition: 1,
      createActionId: 'act_t1',
    },
    {
      entryId: 'entry_r1',
      position: 3,
      kind: 'ai_reply',
      createPosition: 2,
      createActionId: 'act_t1',
    },
    {
      entryId: 'entry_u2',
      position: 4,
      kind: 'user_action',
      createPosition: 10,
      createActionId: 'act_t2',
    },
    {
      entryId: 'entry_r2',
      position: 5,
      kind: 'ai_reply',
      createPosition: 11,
      createActionId: 'act_t2',
    },
  ]
  const FIRST = storyRun({
    actionId: 'act_t1',
    anchorEntryId: 'entry_r1',
    targetEntryId: 'entry_r1',
  })
  const SECOND = storyRun({
    actionId: 'act_t2',
    anchorEntryId: 'entry_r2',
    targetEntryId: 'entry_r2',
  })
  const BOTH = groupTurns([FIRST, SECOND], TURN_BRANCH)
  const FIRST_ONLY = groupTurns([FIRST], TURN_BRANCH)
  const ON_FIRST = { kind: 'turn', key: 'br_main:entry_r1' }
  const ON_SECOND = { kind: 'turn', key: 'br_main:entry_r2' }

  const edit = (id: string, logPosition: number): Delta =>
    storyDelta({ id, branchId: TURN_BRANCH, source: 'user_edit', logPosition })
  const EDIT_ROW = edit('d_edit', 12)
  const LATER_ROW = edit('d_later', 5)
  const TO_EDIT: HubArrival = {
    tab: 'turns',
    focusBranchId: TURN_BRANCH,
    focusDeltaId: 'd_edit',
  }
  const TO_LATER: HubArrival = {
    tab: 'turns',
    focusBranchId: TURN_BRANCH,
    focusDeltaId: 'd_later',
  }

  const row = vi.fn<DeltaLogReads['row']>()
  const turnBoundaries = vi.fn<DeltaLogReads['turnBoundaries']>()

  beforeEach(() => {
    row
      .mockReset()
      .mockImplementation(
        async (_branchId, id) => [EDIT_ROW, LATER_ROW].find((delta) => delta.id === id) ?? null,
      )
    turnBoundaries.mockReset().mockResolvedValue(BOUNDARIES)
    __setDeltaLogReads({ row, turnBoundaries })
  })

  afterEach(() => {
    cleanup()
    __setDeltaLogReads()
  })

  function renderEdits(turns: readonly Turn[], { focused = true }: { focused?: boolean } = {}) {
    const navigation = stubNavigation(focused)
    const wrapper = ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
        {children}
      </NavigationContext.Provider>
    )
    const { result, rerender, unmount } = renderHook(
      ({ resident }: { resident: readonly Turn[] }) =>
        useTurnsArrival({ branchId: TURN_BRANCH, turns: resident }),
      { wrapper, initialProps: { resident: turns } },
    )
    return {
      navigation,
      deadEnd: () => result.current,
      setTurns: (next: readonly Turn[]) => rerender({ resident: next }),
      unmount,
    }
  }

  const send = (arrival: HubArrival) =>
    act(async () => {
      await diagnosticsHubStore.arrive(arrival, HUB_STORY_DB)
    })
  const applied = () => waitFor(() => expect(held()).toBeNull())
  /** Past every microtask of a read that has just landed. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  it('selects its turn at turn-scope and is consumed once, on a read of its own', async () => {
    const consumed = vi.spyOn(diagnosticsHubStore, 'consumeArrival')
    const { deadEnd } = renderEdits(BOTH)
    await send(TO_EDIT)
    await applied()
    expect(slot()).toMatchObject({
      selection: ON_SECOND,
      expandedTurns: ['br_main:entry_r2'],
      focusKey: 'turn:br_main:entry_r2',
      detailPushed: false,
    })
    expect(consumed).toHaveBeenCalledTimes(1)
    expect(row.mock.calls.map((args) => args.slice(0, 2))).toEqual([[TURN_BRANCH, 'd_edit']])
    expect(turnBoundaries.mock.calls).toEqual([[TURN_BRANCH]])
    expect(deadEnd()).toBeNull()
  })

  it('pushes the detail on phone', async () => {
    tier.current = 'phone'
    renderEdits(BOTH)
    await send(TO_EDIT)
    await applied()
    expect(slot()).toMatchObject({ selection: ON_SECOND, detailPushed: true })
  })

  it('turns on the outcomes of a turn the chips would hide', async () => {
    diagnosticsHubStore.setSlot('turns', (current) => ({ ...current, outcomes: ['failed'] }))
    renderEdits(BOTH)
    await send(TO_EDIT)
    await applied()
    expect(slot().outcomes).toEqual(['failed', 'completed'])
  })

  it.each(['the row', 'the boundaries'])(
    'writes nothing while %s is still being read',
    async (late) => {
      const pendingRow = Promise.withResolvers<Delta | null>()
      const pendingBoundaries = Promise.withResolvers<TurnBoundary[]>()
      if (late === 'the row') row.mockReturnValueOnce(pendingRow.promise)
      else turnBoundaries.mockReturnValueOnce(pendingBoundaries.promise)
      const { deadEnd } = renderEdits(BOTH)
      await send(TO_EDIT)
      await act(settle)
      expect(slot().selection).toBeNull()
      expect(held()).not.toBeNull()
      expect(deadEnd()).toBeNull()

      pendingRow.resolve(EDIT_ROW)
      pendingBoundaries.resolve(BOUNDARIES)
      await applied()
      expect(slot().selection).toEqual(ON_SECOND)
    },
  )

  it('stands at the dead end while no capture of its turn is resident, pushed on phone', async () => {
    tier.current = 'phone'
    const { deadEnd } = renderEdits(FIRST_ONLY)
    await send(TO_EDIT)
    await waitFor(() => expect(deadEnd()).toEqual({ kind: 'edit-unplaced', delta: EDIT_ROW }))
    expect(slot()).toMatchObject({ selection: null, detailPushed: true })
    expect(held()).not.toBeNull()
  })

  it('keeps standing there when a new run gives the turn a capture again', async () => {
    const { deadEnd, setTurns } = renderEdits(FIRST_ONLY)
    await send(TO_EDIT)
    await waitFor(() => expect(deadEnd()).not.toBeNull())
    setTurns(BOTH)
    await act(settle)
    expect(deadEnd()).toEqual({ kind: 'edit-unplaced', delta: EDIT_ROW })
    expect(slot().selection).toBeNull()
    expect(held()).not.toBeNull()
  })

  it('lands a newer arrival past a dead end that stood', async () => {
    const { deadEnd } = renderEdits(FIRST_ONLY)
    await send(TO_EDIT)
    await waitFor(() => expect(deadEnd()).not.toBeNull())
    await send(TO_LATER)
    await applied()
    expect(slot().selection).toEqual(ON_FIRST)
    expect(deadEnd()).toBeNull()
  })

  it("reads nothing for an edit whose branch couldn't be resolved", async () => {
    const { deadEnd } = renderEdits(BOTH)
    await send({ tab: 'turns', focusBranchId: 'br_elsewhere', focusDeltaId: 'd_edit' })
    await waitFor(() => expect(deadEnd()).toEqual({ kind: 'edit-unplaced', delta: null }))
    expect(row).not.toHaveBeenCalled()
    expect(turnBoundaries).not.toHaveBeenCalled()
  })

  it("reads nothing while the edit's branch is still being resolved", async () => {
    const release = reads.hold()
    renderEdits(BOTH)
    let arriving: Promise<void> = Promise.resolve()
    act(() => {
      arriving = diagnosticsHubStore.arrive(
        { tab: 'turns', focusBranchId: 'br_harbor', focusDeltaId: 'd_edit' },
        HUB_STORY_DB,
      )
    })
    expect(held()).toMatchObject({ resolution: 'resolving' })
    expect(row).not.toHaveBeenCalled()
    expect(turnBoundaries).not.toHaveBeenCalled()
    await act(async () => {
      release()
      await arriving
    })
  })

  it("reads nothing for a run's arrival", async () => {
    renderEdits(BOTH)
    await send({ tab: 'turns', actionId: 'act_pass' })
    await act(settle)
    expect(held()).toMatchObject({ actionId: 'act_pass', resolution: 'ready' })
    expect(row).not.toHaveBeenCalled()
    expect(turnBoundaries).not.toHaveBeenCalled()
  })

  it.each([
    ['the row', () => row.mockRejectedValueOnce(new Error('the database is busy')), null],
    [
      'the boundaries',
      () => turnBoundaries.mockRejectedValueOnce(new Error('the database is busy')),
      EDIT_ROW,
    ],
  ])('logs a failed read of %s once and stands at the dead end', async (_read, fail, delta) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    fail()
    const { deadEnd } = renderEdits(BOTH)
    await send(TO_EDIT)
    await waitFor(() => expect(deadEnd()).toEqual({ kind: 'edit-unplaced', delta }))
    expect(error.mock.calls).toEqual([
      [
        'app.turn_edit_arrival_failed',
        { branchId: TURN_BRANCH, deltaId: 'd_edit', error: 'the database is busy' },
      ],
    ])
  })

  // The store holds the newer one before React drops the older one's effect, so each distance of
  // the older read's landing from that moment is tried.
  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    'applies a newer arrival, the older read landing %i microtasks before it',
    async (ticks) => {
      const older = Promise.withResolvers<Delta | null>()
      row.mockReturnValueOnce(older.promise)
      renderEdits(BOTH)
      await send(TO_EDIT)
      const writes: [heldDelta: string | undefined, selection: unknown][] = []
      const setSlot = diagnosticsHubStore.setSlot
      vi.spyOn(diagnosticsHubStore, 'setSlot').mockImplementation((tab, update) => {
        setSlot(tab, update)
        writes.push([asTurns(held())?.focusDeltaId, slot().selection])
      })
      await act(async () => {
        older.resolve(EDIT_ROW)
        for (let tick = 0; tick < ticks; tick++) await Promise.resolve()
        void diagnosticsHubStore.arrive(TO_LATER, HUB_STORY_DB)
        await settle()
      })
      await applied()
      expect(writes.at(-1)).toEqual(['d_later', ON_FIRST])
      // At most the older's own landing, made while it was still the one held.
      expect(writes.slice(0, -1).filter(([heldDelta]) => heldDelta !== 'd_edit')).toEqual([])
      expect(slot().selection).toEqual(ON_FIRST)
    },
  )

  it("keeps the newer arrival's read though the older one lands right after it", async () => {
    const older = Promise.withResolvers<Delta | null>()
    const newer = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    renderEdits(BOTH)
    await send(TO_EDIT)
    await send(TO_LATER)
    // In one act, so React renders only once both have landed.
    await act(async () => {
      newer.resolve(LATER_ROW)
      await settle()
      older.resolve(EDIT_ROW)
      await settle()
    })
    await applied()
    expect(slot().selection).toEqual(ON_FIRST)
  })

  it('says nothing of a read that fails once a newer arrival is held', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const older = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(older.promise)
    renderEdits(BOTH)
    await send(TO_EDIT)
    await act(async () => {
      void diagnosticsHubStore.arrive(TO_LATER, HUB_STORY_DB)
      older.reject(new Error('the database is busy'))
      await settle()
    })
    await applied()
    expect(error).not.toHaveBeenCalled()
    expect(slot().selection).toEqual(ON_FIRST)
  })

  // At one of these the store holds the newer one and React has yet to drop the older one's effect.
  it.each([0, 1, 2, 3, 4, 5, 6, 7])(
    'logs no failed read under a newer arrival, sent %i microtasks after the failure',
    async (ticks) => {
      const heldAtLog: (string | undefined)[] = []
      vi.spyOn(logger, 'error').mockImplementation(() => {
        heldAtLog.push(asTurns(held())?.focusDeltaId)
      })
      const older = Promise.withResolvers<Delta | null>()
      row.mockReturnValueOnce(older.promise)
      renderEdits(BOTH)
      await send(TO_EDIT)
      await act(async () => {
        older.reject(new Error('the database is busy'))
        for (let tick = 0; tick < ticks; tick++) await Promise.resolve()
        void diagnosticsHubStore.arrive(TO_LATER, HUB_STORY_DB)
        await settle()
      })
      await applied()
      expect(heldAtLog.filter((heldDelta) => heldDelta !== 'd_edit')).toEqual([])
    },
  )

  it.each([
    ['a turn that is resident', BOTH],
    ['one with no capture', FIRST_ONLY],
  ])(
    'writes nothing once a press has consumed it, its reads then finding %s',
    async (_found, turns) => {
      tier.current = 'phone'
      const pending = Promise.withResolvers<Delta | null>()
      row.mockReturnValueOnce(pending.promise)
      const { deadEnd } = renderEdits(turns)
      await send(TO_EDIT)
      let pressed = slot()
      await act(async () => {
        pressTurns((current) => selectTurn(current, 'br_main:entry_r1'))
        pressed = slot()
        pending.resolve(EDIT_ROW)
        await settle()
      })
      expect(held()).toBeNull()
      expect(slot()).toBe(pressed)
      expect(slot()).toMatchObject({ selection: ON_FIRST, focusKey: null, detailPushed: false })
      expect(deadEnd()).toBeNull()
    },
  )

  it('says nothing of a read that fails once a press has consumed its arrival', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const pending = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(pending.promise)
    renderEdits(BOTH)
    await send(TO_EDIT)
    await act(async () => {
      pressTurns((current) => selectTurn(current, 'br_main:entry_r1'))
      pending.reject(new Error('the database is busy'))
      await settle()
    })
    expect(error).not.toHaveBeenCalled()
  })

  it('writes nothing once the tab is gone', async () => {
    const pending = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(pending.promise)
    const { unmount } = renderEdits(BOTH)
    await send(TO_EDIT)
    unmount()
    pending.resolve(EDIT_ROW)
    await act(settle)
    expect(slot().selection).toBeNull()
    expect(held()).not.toBeNull()
  })

  it('says nothing of a read that fails once the tab is gone', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const pending = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(pending.promise)
    const { unmount } = renderEdits(BOTH)
    await send(TO_EDIT)
    unmount()
    pending.reject(new Error('the database is busy'))
    await act(settle)
    expect(error).not.toHaveBeenCalled()
  })

  it('reads nothing in a covered hub, and lands once that hub is focused', async () => {
    const { navigation } = renderEdits(BOTH, { focused: false })
    await send(TO_EDIT)
    await act(settle)
    expect(row).not.toHaveBeenCalled()
    expect(held()).not.toBeNull()
    act(() => navigation.emit('focus'))
    await applied()
    expect(slot().selection).toEqual(ON_SECOND)
  })

  it('reads and logs once for a dead end that stood while another screen covered the hub', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    row.mockRejectedValue(new Error('the database is busy'))
    const { navigation, deadEnd } = renderEdits(BOTH)
    await send(TO_EDIT)
    await waitFor(() => expect(deadEnd()).toEqual({ kind: 'edit-unplaced', delta: null }))
    act(() => navigation.emit('blur'))
    expect(deadEnd()).toBeNull()
    act(() => navigation.emit('focus'))
    await act(settle)
    expect(deadEnd()).toEqual({ kind: 'edit-unplaced', delta: null })
    expect(row).toHaveBeenCalledTimes(1)
    expect(turnBoundaries).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('reads again for an arrival whose reads the cover cut off, and lands', async () => {
    const cutOff = Promise.withResolvers<Delta | null>()
    row.mockReturnValueOnce(cutOff.promise)
    const { navigation } = renderEdits(BOTH)
    await send(TO_EDIT)
    act(() => navigation.emit('blur'))
    cutOff.resolve(EDIT_ROW)
    await act(settle)
    expect(slot().selection).toBeNull()
    act(() => navigation.emit('focus'))
    await applied()
    expect(slot().selection).toEqual(ON_SECOND)
    expect(row).toHaveBeenCalledTimes(2)
  })

  it('reads again for the same edit sent again over its dead end', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    row.mockRejectedValueOnce(new Error('the database is busy'))
    const { deadEnd } = renderEdits(BOTH)
    await send(TO_EDIT)
    await waitFor(() => expect(deadEnd()).not.toBeNull())
    await send(TO_EDIT)
    await applied()
    expect(slot().selection).toEqual(ON_SECOND)
  })
})
