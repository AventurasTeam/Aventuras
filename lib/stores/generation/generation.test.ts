import { beforeEach, describe, expect, it } from 'vitest'

import { CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { STORY_SETTINGS_DEFAULTS, storyDefinitionSchema } from '@/lib/db'

import {
  awaitRunTerminal,
  cancelStoryRuns,
  generationStore,
  interruptMemoryRuns,
  isHeadReversalBlocked,
  isStoryBusy,
  isUserEditBlocked,
  selectBannerRun,
  selectMemoryRun,
  type CloseProgress,
  type DeferredWorkKind,
  type MetadataProgress,
  type RunState,
  type TxState,
} from './generation'
import { currentStoryStore } from '../current-story/current-story'

function run(id: string, kind = 'synthetic'): RunState {
  return {
    runId: id,
    kind,
    gateBehavior: 'hard-gate',
    interruptible: null,
    beforeTurn: false,
    actionId: `act_${id}`,
    storyId: 's1',
    branchId: 'b1',
    abortController: new AbortController(),
    currentPhase: '',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  }
}

// An interruptible pass on b1, as the orchestrator reserves it.
function pass(id: string, over: Partial<RunState> = {}): RunState {
  return { ...run(id, PERIODIC_CLASSIFIER_KIND), interruptible: 'pass', ...over }
}

function tx(runs: RunState[], over: Partial<TxState> = {}): TxState {
  return {
    runs: new Map(runs.map((r) => [r.runId, r])),
    reversalInProgress: false,
    pendingTurns: new Set(),
    deferred: new Map(),
    pendingClose: new Map(),
    pendingRerun: new Map(),
    heldBranches: new Map(),
    ...over,
  }
}

const deferredOn = (branchId: string) => generationStore.getTxState().deferred.get(branchId)

// A close on b1, as the orchestrator reserves it.
function closeRun(id: string, over: Partial<RunState> = {}): RunState {
  return pass(id, { kind: 'chapter-close', interruptible: 'close', ...over })
}

// A summary regeneration on b1, as the orchestrator reserves it: hard-gate, never interruptible.
function regenRun(id: string, over: Partial<RunState> = {}): RunState {
  return { ...run(id, CHAPTER_SUMMARY_REGEN_KIND), ...over }
}

// Records `slot` deferred on `branchId`, as an interrupted run leaves it.
function deferOn(branchId: string, slot: DeferredWorkKind): void {
  const id = `run_deferred_${slot}_${branchId}`
  generationStore.startRun(slot === 'close' ? closeRun(id, { branchId }) : pass(id, { branchId }))
  generationStore.abortRun(id, 'aborted')
}

function recordsOn(branchId: string) {
  const { pendingClose, deferred } = generationStore.getTxState()
  return { pick: pendingClose.get(branchId), deferred: deferred.get(branchId) }
}

function notificationsDuring(act: () => void): number {
  let calls = 0
  const off = generationStore.subscribe(() => {
    calls++
  })
  try {
    act()
  } finally {
    off()
  }
  return calls
}

describe('isUserEditBlocked', () => {
  it('blocks only when a hard-gate run is in flight', () => {
    const mk = (kind: string, gate: 'hard-gate' | 'no-gate') => ({
      ...run(kind),
      gateBehavior: gate,
    })
    expect(isUserEditBlocked(tx([]))).toBe(false)
    expect(isUserEditBlocked(tx([mk('bg', 'no-gate')]))).toBe(false)
    expect(isUserEditBlocked(tx([mk('bg', 'no-gate'), mk('fg', 'hard-gate')]))).toBe(true)
    expect(isUserEditBlocked(tx([], { reversalInProgress: true }))).toBe(true)
  })

  // generation-pipeline.md → Gate derivation as a selector: a reversal opened between a Send and
  // its run's registration would have the turn's queued user_action refused.
  it('blocks while a turn is pending, on any branch', () => {
    const blocked = (pendingTurns: TxState['pendingTurns']) =>
      isUserEditBlocked(tx([], { pendingTurns }))
    expect(blocked(new Set([{ branchId: 'b2' }]))).toBe(true)
    expect(blocked(new Set())).toBe(false)
  })
})

describe('isHeadReversalBlocked', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  const refresh = (): RunState => run('run_refresh', 'suggestion-refresh')

  it('lets a head reversal through when only an interruptible run on the branch holds the gate', () => {
    expect(isHeadReversalBlocked(tx([]), 'b1')).toBe(false)
    expect(isHeadReversalBlocked(tx([pass('run_pass')]), 'b1')).toBe(false)
    // The plain gate stays closed for everything else.
    expect(isUserEditBlocked(tx([pass('run_pass')]))).toBe(true)
  })

  it('blocks while a refresh runs beside the pass', () => {
    expect(isHeadReversalBlocked(tx([pass('run_pass'), refresh()]), 'b1')).toBe(true)
  })

  it('blocks while a turn is pending or a reversal runs', () => {
    expect(
      isHeadReversalBlocked(
        tx([pass('run_pass')], { pendingTurns: new Set([{ branchId: 'b1' }]) }),
        'b1',
      ),
    ).toBe(true)
    expect(isHeadReversalBlocked(tx([pass('run_pass')], { reversalInProgress: true }), 'b1')).toBe(
      true,
    )
    // A turn pending on another branch blocks too: the gate it is about to raise is app-wide.
    expect(
      isHeadReversalBlocked(
        tx([pass('run_pass')], { pendingTurns: new Set([{ branchId: 'b2' }]) }),
        'b1',
      ),
    ).toBe(true)
  })

  it('blocks when the interruptible run is on another branch', () => {
    expect(isHeadReversalBlocked(tx([pass('run_pass', { branchId: 'b2' })]), 'b1')).toBe(true)
  })

  it('blocks on a hard-gate run that is not interruptible', () => {
    expect(isHeadReversalBlocked(tx([run('run_turn', 'per-turn')]), 'b1')).toBe(true)
    const background: RunState = { ...run('run_bg'), gateBehavior: 'no-gate' }
    expect(isHeadReversalBlocked(tx([background]), 'b1')).toBe(false)
  })

  it('reads the live state through the store namespace', () => {
    generationStore.startRun(pass('run_pass'))
    expect(generationStore.isHeadReversalBlocked('b1')).toBe(false)
    expect(generationStore.isHeadReversalBlocked('b2')).toBe(true)
    generationStore.startRun(refresh())
    expect(generationStore.isHeadReversalBlocked('b1')).toBe(true)
  })
})

describe('isStoryBusy', () => {
  it('is busy with a run on the story, a turn pending on its branch, or a reversal', () => {
    expect(isStoryBusy(tx([]), 's1', 'b1')).toBe(false)
    expect(isStoryBusy(tx([run('run_turn', 'per-turn')]), 's1', 'b1')).toBe(true)
    expect(isStoryBusy(tx([{ ...run('run_other'), storyId: 's2' }]), 's1', 'b1')).toBe(false)
    expect(isStoryBusy(tx([{ ...run('run_b2'), branchId: 'b2' }]), 's1', 'b1')).toBe(true)
    expect(isStoryBusy(tx([], { pendingTurns: new Set([{ branchId: 'b1' }]) }), 's1', 'b1')).toBe(
      true,
    )
    expect(isStoryBusy(tx([], { pendingTurns: new Set([{ branchId: 'b2' }]) }), 's1', 'b1')).toBe(
      false,
    )
    expect(isStoryBusy(tx([], { reversalInProgress: true }), 's1', 'b1')).toBe(true)
  })
  // generation-pipeline.md → Gate derivation as a selector: a re-run's start holds its own mark.
  it("skips the holder's own mark, but never another mark on the branch, a run or a reversal", () => {
    const mark = { branchId: 'b1' }
    const pending = { pendingTurns: new Set([mark]) }
    const own = { ownMark: mark }
    expect(isStoryBusy(tx([], pending), 's1', 'b1')).toBe(true)
    expect(isStoryBusy(tx([], pending), 's1', 'b1', own)).toBe(false)
    expect(
      isStoryBusy(tx([], { pendingTurns: new Set([mark, { branchId: 'b1' }]) }), 's1', 'b1', own),
    ).toBe(true)
    expect(isStoryBusy(tx([run('run_turn', 'per-turn')], pending), 's1', 'b1', own)).toBe(true)
    expect(isStoryBusy(tx([], { ...pending, reversalInProgress: true }), 's1', 'b1', own)).toBe(
      true,
    )
  })
})

describe('deferred work', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('records an aborted pass on its branch in the same update that removes the run', () => {
    generationStore.startRun(pass('run_pass'))
    const seen: { registered: boolean; deferred: unknown }[] = []
    const off = generationStore.subscribe(() => {
      const state = generationStore.getTxState()
      seen.push({ registered: state.runs.has('run_pass'), deferred: state.deferred.get('b1') })
    })
    let recorded: DeferredWorkKind | null
    try {
      recorded = generationStore.abortRun('run_pass', 'aborted')
    } finally {
      off()
    }
    expect(recorded).toBe('pass')
    expect(seen).toEqual([{ registered: false, deferred: { pass: true } }])
  })

  it('returns null when the work was already deferred, and keeps the record', () => {
    generationStore.startRun(pass('run_first'))
    generationStore.abortRun('run_first', 'aborted')
    generationStore.startRun(pass('run_send', { beforeTurn: true }))
    expect(generationStore.abortRun('run_send', 'aborted')).toBeNull()
    expect(deferredOn('b1')).toEqual({ pass: true })
  })

  it('clears the record when a pass commits, with or without a successor', () => {
    generationStore.startRun(pass('run_first'))
    generationStore.abortRun('run_first', 'aborted')
    generationStore.startRun(pass('run_send'))
    generationStore.finishRun('run_send')
    expect(generationStore.getTxState().deferred.has('b1')).toBe(false)

    generationStore.startRun(pass('run_again'))
    generationStore.abortRun('run_again', 'aborted')
    generationStore.startRun(pass('run_chained'))
    generationStore.finishRun('run_chained', run('run_next'))
    expect(generationStore.getTxState().deferred.has('b1')).toBe(false)
  })

  // classifier.md → Failure policy: Send reruns a failed deferred pass; only a commit clears it.
  it('leaves the record when a pass fails, and records nothing new', () => {
    generationStore.startRun(pass('run_first'))
    generationStore.abortRun('run_first', 'aborted')
    generationStore.startRun(pass('run_send', { beforeTurn: true }))
    expect(generationStore.abortRun('run_send', 'failed')).toBeNull()
    expect(deferredOn('b1')).toEqual({ pass: true })

    generationStore.startRun(pass('run_fresh', { branchId: 'b2' }))
    expect(generationStore.abortRun('run_fresh', 'failed')).toBeNull()
    expect(generationStore.getTxState().deferred.has('b2')).toBe(false)
  })

  it("leaves a failed close's record, and the pass beside it", () => {
    const close = { kind: 'chapter-close', interruptible: 'close' } as const
    generationStore.startRun(pass('run_pass'))
    generationStore.abortRun('run_pass', 'aborted')
    generationStore.startRun(pass('run_close', close))
    generationStore.abortRun('run_close', 'aborted')
    generationStore.startRun(pass('run_close_send', close))
    expect(generationStore.abortRun('run_close_send', 'failed')).toBeNull()
    expect(deferredOn('b1')).toEqual({ pass: true, close: true })
  })

  it('leaves the record alone for an unwound reservation (a marker-insert failure)', () => {
    generationStore.startRun(pass('run_first'))
    generationStore.abortRun('run_first', 'aborted')
    generationStore.startRun(pass('run_unwound'))
    expect(generationStore.abortRun('run_unwound', 'unwound')).toBeNull()
    expect(generationStore.getTxState().runs.has('run_unwound')).toBe(false)
    expect(deferredOn('b1')).toEqual({ pass: true })

    generationStore.startRun(pass('run_clean', { branchId: 'b2' }))
    generationStore.abortRun('run_clean', 'unwound')
    expect(generationStore.getTxState().deferred.has('b2')).toBe(false)
  })

  it('keeps a pass and a close side by side and clears each on its own', () => {
    generationStore.startRun(pass('run_pass'))
    generationStore.abortRun('run_pass', 'aborted')
    generationStore.startRun(pass('run_close', { kind: 'chapter-close', interruptible: 'close' }))
    expect(generationStore.abortRun('run_close', 'aborted')).toBe('close')
    expect(deferredOn('b1')).toEqual({ pass: true, close: true })

    generationStore.startRun(pass('run_send'))
    generationStore.finishRun('run_send')
    expect(deferredOn('b1')).toEqual({ close: true })
  })

  it('keys the record by the run branch', () => {
    generationStore.startRun(pass('run_b1'))
    generationStore.abortRun('run_b1', 'aborted')
    generationStore.startRun(pass('run_b2', { branchId: 'b2' }))
    generationStore.abortRun('run_b2', 'aborted')
    generationStore.startRun(pass('run_b2_send', { branchId: 'b2' }))
    generationStore.finishRun('run_b2_send')
    expect(deferredOn('b1')).toEqual({ pass: true })
    expect(generationStore.getTxState().deferred.has('b2')).toBe(false)
  })

  it('records and clears the slot the run carries, whatever its kind', () => {
    const other = { kind: 'some-interruptible', interruptible: 'close' } as const
    generationStore.startRun(pass('run_other', other))
    expect(generationStore.abortRun('run_other', 'aborted')).toBe('close')
    expect(deferredOn('b1')).toEqual({ close: true })

    generationStore.startRun(pass('run_other_again', other))
    generationStore.finishRun('run_other_again')
    expect(generationStore.getTxState().deferred.has('b1')).toBe(false)
  })

  it('records nothing for a pass-kind run that is not interruptible', () => {
    generationStore.startRun(pass('run_plain', { interruptible: null }))
    expect(generationStore.abortRun('run_plain', 'aborted')).toBeNull()
    expect(generationStore.getTxState().deferred.size).toBe(0)
  })

  it('records nothing for an unknown run id', () => {
    expect(generationStore.abortRun('run_missing', 'aborted')).toBeNull()
    expect(generationStore.getTxState().deferred.size).toBe(0)
  })

  it('__reset empties the record', () => {
    generationStore.startRun(pass('run_pass'))
    generationStore.abortRun('run_pass', 'aborted')
    generationStore.__reset()
    expect(generationStore.getTxState().deferred.size).toBe(0)
  })
})

describe('pendingClose', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  const pendingOn = (branchId: string) => generationStore.getTxState().pendingClose.get(branchId)

  it('starts empty, and __reset empties it', () => {
    expect(generationStore.getTxState().pendingClose.size).toBe(0)
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.__reset()
    expect(generationStore.getTxState().pendingClose.size).toBe(0)
  })

  it('writes a record per branch, replacing any, and clears one', () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.setPendingClose('b2', { endEntryId: 'e4' })
    generationStore.setPendingClose('b1', { endEntryId: 'e12' })
    expect(pendingOn('b1')).toEqual({ endEntryId: 'e12' })
    expect(pendingOn('b2')).toEqual({ endEntryId: 'e4' })

    generationStore.clearPendingClose('b1')
    expect(generationStore.getTxState().pendingClose.has('b1')).toBe(false)
    expect(pendingOn('b2')).toEqual({ endEntryId: 'e4' })
  })

  it('leaves the state as it was when clearing a branch with no record', () => {
    generationStore.setPendingClose('b2', { endEntryId: 'e3' })
    const before = generationStore.getTxState()
    generationStore.clearPendingClose('b1')
    expect(generationStore.getTxState()).toBe(before)
  })

  it("drops the branch's record when a close commits, in the update that removes the run", () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.startRun(closeRun('run_close'))
    const seen: { registered: boolean; pending: boolean }[] = []
    const off = generationStore.subscribe(() => {
      const state = generationStore.getTxState()
      seen.push({ registered: state.runs.has('run_close'), pending: state.pendingClose.has('b1') })
    })
    try {
      generationStore.finishRun('run_close')
    } finally {
      off()
    }
    expect(seen).toEqual([{ registered: false, pending: false }])
  })

  // generation-pipeline.md → Multi-run txState: a failed or cancelled close stays owed.
  it.each(['aborted', 'failed', 'unwound'] as const)(
    "keeps the record through a close's %s end",
    (outcome) => {
      generationStore.setPendingClose('b1', { endEntryId: 'e9' })
      generationStore.startRun(closeRun('run_close'))
      generationStore.abortRun('run_close', outcome)
      expect(pendingOn('b1')).toEqual({ endEntryId: 'e9' })
    },
  )

  it('keeps the record when a pass or a turn commits', () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.startRun(pass('run_pass'))
    generationStore.finishRun('run_pass')
    generationStore.startRun(run('run_turn', 'per-turn'))
    generationStore.finishRun('run_turn')
    expect(pendingOn('b1')).toEqual({ endEntryId: 'e9' })
  })

  // The successor is the close the record is owed to: only its own commit drops the record.
  it('keeps the record when a pass commits into a chained close', () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.startRun(pass('run_pass'))
    generationStore.finishRun('run_pass', closeRun('run_close'))
    expect(pendingOn('b1')).toEqual({ endEntryId: 'e9' })
    expect(generationStore.getTxState().runs.has('run_close')).toBe(true)
  })

  it("drops only the finishing close's branch on a successor swap", () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.setPendingClose('b2', { endEntryId: 'e4' })
    generationStore.startRun(closeRun('run_close'))
    generationStore.finishRun('run_close', run('run_next'))
    expect(generationStore.getTxState().pendingClose.has('b1')).toBe(false)
    expect(pendingOn('b2')).toEqual({ endEntryId: 'e4' })
    expect(generationStore.getTxState().runs.has('run_next')).toBe(true)
  })
})

describe("a close's records", () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('clears the pick and the deferral when a close commits', () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    deferOn('b1', 'close')
    generationStore.startRun(closeRun('run_close'))
    generationStore.finishRun('run_close')
    expect(recordsOn('b1')).toEqual({ pick: undefined, deferred: undefined })
  })

  it('records deferred.close and keeps the pick when a close is cancelled', () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.startRun(closeRun('run_close'))
    expect(generationStore.abortRun('run_close', 'aborted')).toBe('close')
    expect(recordsOn('b1')).toEqual({ pick: { endEntryId: 'e9' }, deferred: { close: true } })
  })

  it.each(['failed', 'unwound'] as const)('changes neither when a close ends %s', (outcome) => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    deferOn('b1', 'close')
    generationStore.startRun(closeRun('run_close'))
    expect(generationStore.abortRun('run_close', outcome)).toBeNull()
    expect(recordsOn('b1')).toEqual({ pick: { endEntryId: 'e9' }, deferred: { close: true } })

    generationStore.startRun(closeRun('run_fresh', { branchId: 'b2' }))
    generationStore.abortRun('run_fresh', outcome)
    expect(recordsOn('b2')).toEqual({ pick: undefined, deferred: undefined })
  })
})

// A close's re-run on b1, as the orchestrator reserves one under pendingRerun.
function rerunRun(id: string, over: Partial<RunState> = {}): RunState {
  return closeRun(id, { interruptible: 'rerun', ...over })
}

const rerunOn = (branchId: string) => generationStore.getTxState().pendingRerun.get(branchId)

// generation-pipeline.md → Multi-run txState: held for the chain's life, cleared as it ends.
describe('pendingRerun', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('starts empty, writes a record per branch, clears one, and __reset empties it', () => {
    expect(generationStore.getTxState().pendingRerun.size).toBe(0)
    generationStore.setPendingRerun('b1', { chapterId: 'chap_1' })
    generationStore.setPendingRerun('b2', { chapterId: 'chap_7' })
    expect(rerunOn('b1')).toEqual({ chapterId: 'chap_1' })

    generationStore.clearPendingRerun('b1')
    expect(generationStore.getTxState().pendingRerun.has('b1')).toBe(false)
    expect(rerunOn('b2')).toEqual({ chapterId: 'chap_7' })

    generationStore.__reset()
    expect(generationStore.getTxState().pendingRerun.size).toBe(0)
  })

  it('leaves the state as it was when clearing a branch with no record, and settles nothing', () => {
    generationStore.setPendingRerun('b2', { chapterId: 'chap_7' })
    const before = generationStore.getTxState()
    generationStore.clearPendingRerun('b1')
    expect(generationStore.getTxState()).toBe(before)
    expect(generationStore.getSettleCount()).toBe(0)
  })

  // The close it replaces stands, so a re-run's end leaves nothing owed.
  it.each(['aborted', 'failed', 'unwound'] as const)(
    "records no deferral for a re-run ending %s, and leaves the branch's records",
    (outcome) => {
      deferOn('b1', 'pass')
      generationStore.setPendingClose('b1', { endEntryId: 'e9' })
      generationStore.startRun(rerunRun('run_rerun'))
      expect(generationStore.abortRun('run_rerun', outcome)).toBeNull()
      expect(recordsOn('b1')).toEqual({ pick: { endEntryId: 'e9' }, deferred: { pass: true } })
    },
  )

  it('clears no deferral and keeps the pick when a re-run commits', () => {
    deferOn('b1', 'close')
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    generationStore.startRun(rerunRun('run_rerun'))
    generationStore.finishRun('run_rerun')
    expect(recordsOn('b1')).toEqual({ pick: { endEntryId: 'e9' }, deferred: { close: true } })
  })

  it.each<[string, (runId: string) => unknown]>([
    ['commits', (runId) => generationStore.finishRun(runId)],
    ['is aborted', (runId) => generationStore.abortRun(runId, 'aborted')],
    ['fails', (runId) => generationStore.abortRun(runId, 'failed')],
  ])("clears the branch's record when the re-run %s, in the update that removes it", (_l, end) => {
    generationStore.setPendingRerun('b1', { chapterId: 'chap_1' })
    generationStore.startRun(rerunRun('run_rerun'))
    const seen: { registered: boolean; held: boolean }[] = []
    const off = generationStore.subscribe(() => {
      const state = generationStore.getTxState()
      seen.push({ registered: state.runs.has('run_rerun'), held: state.pendingRerun.has('b1') })
    })
    try {
      end('run_rerun')
    } finally {
      off()
    }
    expect(seen).toEqual([{ registered: false, held: false }])
  })

  it('clears the record when a catch-up pass ends the chain, the pass deferring as any pass', () => {
    generationStore.setPendingRerun('b1', { chapterId: 'chap_1' })
    generationStore.startRun(pass('run_pass'))
    expect(generationStore.abortRun('run_pass', 'aborted')).toBe('pass')
    expect(rerunOn('b1')).toBeUndefined()
    expect(deferredOn('b1')).toEqual({ pass: true })
  })

  it('keeps the record while the catch-up pass hands the chain to the re-run', () => {
    generationStore.setPendingRerun('b1', { chapterId: 'chap_1' })
    generationStore.startRun(pass('run_pass'))
    generationStore.finishRun('run_pass', rerunRun('run_rerun'))
    expect(rerunOn('b1')).toEqual({ chapterId: 'chap_1' })
  })

  it("leaves the record when a run outside the chain ends: another branch's, or a refresh", () => {
    generationStore.setPendingRerun('b1', { chapterId: 'chap_1' })
    generationStore.startRun(rerunRun('run_b2', { branchId: 'b2' }))
    generationStore.finishRun('run_b2')
    generationStore.startRun(run('run_refresh', 'suggestion-refresh'))
    generationStore.abortRun('run_refresh', 'aborted')
    expect(rerunOn('b1')).toEqual({ chapterId: 'chap_1' })
  })

  it('leaves the record when a run that is never deferred commits', () => {
    generationStore.setPendingRerun('b1', { chapterId: 'chap_1' })
    generationStore.startRun(run('run_turn', 'per-turn'))
    expect(generationStore.getTxState().runs.get('run_turn')?.interruptible).toBeNull()
    generationStore.finishRun('run_turn')
    expect(rerunOn('b1')).toEqual({ chapterId: 'chap_1' })
  })
})

function openStoryOn(branchId: string): void {
  currentStoryStore.set({
    storyId: 's1',
    branchId,
    definition: storyDefinitionSchema.parse({
      mode: 'creative',
      narration: 'third',
      genre: { label: 'Fantasy', promptBody: '' },
      tone: { label: 'Wry', promptBody: '' },
      setting: '',
      calendarSystemId: 'gregorian',
      worldTimeOrigin: { year: 0 },
    }),
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

// generation-pipeline.md → Recovery-failure policy: a re-run's abort that couldn't take itself back
// holds its branch until a restart, whose boot recovery finishes the reversal.
describe('a branch held until restart', () => {
  beforeEach(() => {
    generationStore.__reset()
    currentStoryStore.__reset()
  })

  function holdB1(): void {
    generationStore.startRun(rerunRun('run_rerun'))
    generationStore.abortRun('run_rerun', 'failed', { unreversed: true })
  }

  it("holds a re-run's branch when its abort couldn't take itself back, in the update that removes the run", () => {
    generationStore.startRun(rerunRun('run_rerun'))
    const seen: { registered: boolean; held: boolean }[] = []
    const off = generationStore.subscribe(() => {
      const state = generationStore.getTxState()
      seen.push({ registered: state.runs.has('run_rerun'), held: state.heldBranches.has('b1') })
    })
    try {
      generationStore.abortRun('run_rerun', 'failed', { unreversed: true })
    } finally {
      off()
    }
    expect(seen).toEqual([{ registered: false, held: true }])
    expect(generationStore.getTxState().heldBranches.get('b1')).toEqual({ storyId: 's1' })
  })

  it.each<[string, RunState, { unreversed: true } | undefined]>([
    ['a pass whose reversal failed', pass('run_x'), { unreversed: true }],
    ['a close whose reversal failed', closeRun('run_x'), { unreversed: true }],
    ['a re-run whose reversal committed', rerunRun('run_x'), undefined],
  ])('holds nothing for %s', (_label, ended, opts) => {
    generationStore.startRun(ended)
    generationStore.abortRun('run_x', 'failed', opts)
    expect(generationStore.getTxState().heldBranches.size).toBe(0)
  })

  it('closes the edit gate and head reversals on its branch alone, and never makes the story busy', () => {
    const held = tx([], { heldBranches: new Map([['b1', { storyId: 's1' }]]) })
    expect(isUserEditBlocked(held, 'b1')).toBe(true)
    expect(isUserEditBlocked(held, 'b2')).toBe(false)
    expect(isHeadReversalBlocked(held, 'b1')).toBe(true)
    expect(isHeadReversalBlocked(held, 'b2')).toBe(false)
    // Leaving the story waits until it isn't busy, which a hold must never stop.
    expect(isStoryBusy(held, 's1', 'b1')).toBe(false)
  })

  it("reads the open story's branch through the store namespace", () => {
    holdB1()
    expect(generationStore.isUserEditBlocked()).toBe(false)
    openStoryOn('b2')
    expect(generationStore.isUserEditBlocked()).toBe(false)
    openStoryOn('b1')
    expect(generationStore.isUserEditBlocked()).toBe(true)
    expect(generationStore.isHeadReversalBlocked('b1')).toBe(true)
  })

  it('outlasts the runs that end after it, and a reset (the restart) drops it', () => {
    holdB1()
    generationStore.startRun(pass('run_b2', { branchId: 'b2' }))
    generationStore.finishRun('run_b2')
    generationStore.startRun(pass('run_b2_again', { branchId: 'b2' }))
    generationStore.abortRun('run_b2_again', 'aborted')
    expect(generationStore.getTxState().heldBranches.has('b1')).toBe(true)

    generationStore.__reset()
    expect(generationStore.getTxState().heldBranches.size).toBe(0)
  })
})

describe('clearDeferredClose', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('clears the close and keeps a deferred pass beside it', () => {
    deferOn('b1', 'pass')
    deferOn('b1', 'close')
    generationStore.clearDeferredClose('b1')
    expect(deferredOn('b1')).toEqual({ pass: true })
  })

  it('deletes a record it empties, leaving the pick and other branches alone', () => {
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    deferOn('b1', 'close')
    deferOn('b2', 'close')
    generationStore.clearDeferredClose('b1')
    expect(generationStore.getTxState().deferred.has('b1')).toBe(false)
    expect(recordsOn('b1').pick).toEqual({ endEntryId: 'e9' })
    expect(deferredOn('b2')).toEqual({ close: true })
  })

  it('leaves the state as it was with no close deferred on the branch', () => {
    deferOn('b1', 'pass')
    const before = generationStore.getTxState()
    expect(
      notificationsDuring(() => {
        generationStore.clearDeferredClose('b1')
        generationStore.clearDeferredClose('b2')
      }),
    ).toBe(0)
    expect(generationStore.getTxState()).toBe(before)
  })
})

describe('dropBranchRecords', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  // Holds `branchId` the one way production does: a re-run whose abort's reversal didn't commit.
  function holdOn(branchId: string): void {
    const runId = `run_held_${branchId}`
    generationStore.startRun(rerunRun(runId, { branchId }))
    generationStore.abortRun(runId, 'aborted', { unreversed: true })
  }

  // The hold goes first: a pass's or a close's end clears its branch's re-run record.
  function seedAllFour(branchId: string): void {
    holdOn(branchId)
    deferOn(branchId, 'pass')
    deferOn(branchId, 'close')
    generationStore.setPendingClose(branchId, { endEntryId: `e_${branchId}` })
    generationStore.setPendingRerun(branchId, { chapterId: `chap_${branchId}` })
  }

  function allRecordsOn(branchId: string) {
    const { deferred, pendingClose, pendingRerun, heldBranches } = generationStore.getTxState()
    return {
      deferred: deferred.get(branchId),
      pick: pendingClose.get(branchId),
      rerun: pendingRerun.get(branchId),
      held: heldBranches.get(branchId),
    }
  }

  const NONE = { deferred: undefined, pick: undefined, rerun: undefined, held: undefined }

  const allFour = (branchId: string) => ({
    deferred: { pass: true, close: true },
    pick: { endEntryId: `e_${branchId}` },
    rerun: { chapterId: `chap_${branchId}` },
    held: { storyId: 's1' },
  })

  it("drops the branch's four records in one update", () => {
    seedAllFour('b1')
    expect(allRecordsOn('b1')).toEqual(allFour('b1'))
    const seen: ReturnType<typeof allRecordsOn>[] = []
    const off = generationStore.subscribe(() => {
      seen.push(allRecordsOn('b1'))
    })
    try {
      generationStore.dropBranchRecords('b1')
    } finally {
      off()
    }
    expect(seen).toEqual([NONE])
  })

  it("leaves another branch's four records", () => {
    seedAllFour('b1')
    seedAllFour('b2')
    generationStore.dropBranchRecords('b1')
    expect(allRecordsOn('b1')).toEqual(NONE)
    expect(allRecordsOn('b2')).toEqual(allFour('b2'))
  })

  it.each<[string, (branchId: string) => void]>([
    ['deferral', (branchId) => deferOn(branchId, 'pass')],
    ['close pick', (branchId) => generationStore.setPendingClose(branchId, { endEntryId: 'e9' })],
    ['re-run', (branchId) => generationStore.setPendingRerun(branchId, { chapterId: 'chap_1' })],
    ['hold', (branchId) => holdOn(branchId)],
  ])('drops a branch holding only its %s, notifying once', (_label, seed) => {
    seed('b1')
    const held = Object.values(allRecordsOn('b1')).filter((record) => record !== undefined)
    expect(held).toHaveLength(1)
    expect(notificationsDuring(() => generationStore.dropBranchRecords('b1'))).toBe(1)
    expect(allRecordsOn('b1')).toEqual(NONE)
  })

  it('leaves the state as it was for a branch with none of the four', () => {
    seedAllFour('b2')
    const before = generationStore.getTxState()
    expect(notificationsDuring(() => generationStore.dropBranchRecords('b1'))).toBe(0)
    expect(generationStore.getTxState()).toBe(before)
  })
})

describe('setCloseProgress', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  const identity: CloseProgress = { task: 'identity', part: 1, index: 3, total: 7 }

  it('publishes a new copy of the run carrying the progress', () => {
    generationStore.startRun(closeRun('run_close'))
    const before = generationStore.getTxState().runs.get('run_close')!
    expect(notificationsDuring(() => generationStore.setCloseProgress('run_close', identity))).toBe(
      1,
    )
    const after = generationStore.getTxState().runs.get('run_close')!
    expect(after).not.toBe(before)
    expect(after.closeProgress).toEqual(identity)
    expect(after.abortController).toBe(before.abortController)
  })

  it('replaces the progress as the next task starts', () => {
    generationStore.startRun(closeRun('run_close'))
    generationStore.setCloseProgress('run_close', identity)
    generationStore.setCloseProgress('run_close', { task: 'threads', part: 1, index: 4, total: 7 })
    expect(generationStore.getTxState().runs.get('run_close')!.closeProgress).toEqual({
      task: 'threads',
      part: 1,
      index: 4,
      total: 7,
    })
  })

  it('keeps another run', () => {
    const other = run('run_other')
    generationStore.startRun(other)
    generationStore.startRun(closeRun('run_close'))
    generationStore.setCloseProgress('run_close', identity)
    expect(generationStore.getTxState().runs.get('run_other')).toBe(other)
  })

  it('ignores an unknown run', () => {
    generationStore.startRun(closeRun('run_close'))
    const before = generationStore.getTxState()
    expect(
      notificationsDuring(() => generationStore.setCloseProgress('run_missing', identity)),
    ).toBe(0)
    expect(generationStore.getTxState()).toBe(before)
  })
})

describe('setMetadataProgress', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  const firstPart: MetadataProgress = { part: 1, total: 3, stage: 'part' }

  it('publishes a new copy of the run carrying the progress', () => {
    generationStore.startRun(run('run_regen', 'chapter-summary-regen'))
    const before = generationStore.getTxState().runs.get('run_regen')!
    expect(
      notificationsDuring(() => generationStore.setMetadataProgress('run_regen', firstPart)),
    ).toBe(1)
    const after = generationStore.getTxState().runs.get('run_regen')!
    expect(after).not.toBe(before)
    expect(after.metadataProgress).toEqual({ part: 1, total: 3, stage: 'part' })
    expect(after.abortController).toBe(before.abortController)
  })

  it('replaces the progress as the merge starts', () => {
    generationStore.startRun(run('run_regen', 'chapter-summary-regen'))
    generationStore.setMetadataProgress('run_regen', firstPart)
    generationStore.setMetadataProgress('run_regen', { part: 3, total: 3, stage: 'merge' })
    expect(generationStore.getTxState().runs.get('run_regen')!.metadataProgress).toEqual({
      part: 3,
      total: 3,
      stage: 'merge',
    })
  })

  it('keeps another run', () => {
    const other = run('run_other')
    generationStore.startRun(other)
    generationStore.startRun(run('run_regen', 'chapter-summary-regen'))
    generationStore.setMetadataProgress('run_regen', firstPart)
    expect(generationStore.getTxState().runs.get('run_other')).toBe(other)
  })

  it('ignores an unknown run', () => {
    generationStore.startRun(run('run_regen', 'chapter-summary-regen'))
    const before = generationStore.getTxState()
    expect(
      notificationsDuring(() => generationStore.setMetadataProgress('run_missing', firstPart)),
    ).toBe(0)
    expect(generationStore.getTxState()).toBe(before)
  })
})

describe('pending turns', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  const pending = () => [...generationStore.getTxState().pendingTurns].map((t) => t.branchId)

  function holdTurn(branchId: string) {
    let endEarly!: () => void
    let settleBody!: (outcome: 'resolve' | 'reject') => void
    const bracket = generationStore.bracketPendingTurn(branchId, (end) => {
      endEarly = end
      return new Promise<void>((resolve, reject) => {
        settleBody = (outcome) => (outcome === 'resolve' ? resolve() : reject(new Error('boom')))
      })
    })
    return {
      endEarly: () => endEarly(),
      settle: (outcome: 'resolve' | 'reject' = 'resolve') => {
        settleBody(outcome)
        return bracket
      },
    }
  }

  it('holds a turn until its early end, once, beside another on the same branch', async () => {
    const first = holdTurn('b1')
    const second = holdTurn('b1')
    expect(pending()).toEqual(['b1', 'b1'])
    expect(generationStore.isUserEditBlocked()).toBe(true)
    first.endEarly()
    first.endEarly()
    expect(pending()).toEqual(['b1'])
    await first.settle()
    expect(pending()).toEqual(['b1'])
    second.endEarly()
    expect(pending()).toEqual([])
    expect(generationStore.isUserEditBlocked()).toBe(false)
    await second.settle()
  })

  it('ends the mark when the body settles without an early end, thrown or not', async () => {
    const resolved = holdTurn('b1')
    const thrown = holdTurn('b2')
    await resolved.settle('resolve')
    expect(pending()).toEqual(['b2'])
    await expect(thrown.settle('reject')).rejects.toThrow('boom')
    expect(pending()).toEqual([])
  })

  it('notifies subscribers when a turn ends, so a waiter wakes on a refused Send', async () => {
    const turn = holdTurn('b1')
    let calls = 0
    const unsubscribe = generationStore.subscribe(() => calls++)
    turn.endEarly()
    expect(calls).toBe(1)
    // The body leaving wakes a cancelStoryRuns waiting on it; the late mark end adds nothing.
    await turn.settle()
    expect(calls).toBe(2)
    unsubscribe()
  })

  it('ignores a late end after a reset, leaving a newer turn marked', async () => {
    const stale = holdTurn('b1')
    generationStore.__reset()
    holdTurn('b1')
    stale.endEarly()
    await stale.settle()
    expect(pending()).toEqual(['b1'])
  })

  it('keeps pending turns through run and reversal transitions', () => {
    holdTurn('b1')
    generationStore.startRun(run('run_1'))
    generationStore.finishRun('run_1')
    generationStore.setReversalInProgress(true)
    expect(pending()).toEqual(['b1'])
  })

  it('hands the body its own mark, which only its end releases, beside another on the branch', async () => {
    const other = holdTurn('b1')
    const marks = () => generationStore.getTxState().pendingTurns
    await generationStore.bracketPendingTurn('b1', async (_endEarly, own) => {
      expect(marks().has(own.mark)).toBe(true)
      expect(isStoryBusy(generationStore.getTxState(), 's1', 'b1', { ownMark: own.mark })).toBe(
        true,
      )
      other.endEarly()
      expect(isStoryBusy(generationStore.getTxState(), 's1', 'b1', { ownMark: own.mark })).toBe(
        false,
      )
      own.end()
      expect(marks().size).toBe(0)
    })
    await other.settle()
  })

  it('reads a turn body as active on its branch until the body settles, past its mark', async () => {
    const turn = holdTurn('b1')
    expect(generationStore.isTurnBodyActive('b1')).toBe(true)
    expect(generationStore.isTurnBodyActive('b2')).toBe(false)

    turn.endEarly()
    expect(pending()).toEqual([])
    expect(generationStore.isTurnBodyActive('b1')).toBe(true)

    await turn.settle()
    expect(generationStore.isTurnBodyActive('b1')).toBe(false)
  })
})

describe('generation store', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('startRun adds, abortRun removes', () => {
    generationStore.startRun(run('run_1'))
    expect(generationStore.getTxState().runs.has('run_1')).toBe(true)
    generationStore.abortRun('run_1', 'aborted')
    expect(generationStore.getTxState().runs.has('run_1')).toBe(false)
  })

  it('finishRun(predecessor, successor) is atomic — no empty intermediate state', () => {
    generationStore.startRun(run('run_pred', 'per-turn'))
    generationStore.finishRun('run_pred', run('run_succ', 'chapter-close'))
    const runs = generationStore.getTxState().runs // synchronous read immediately after
    expect(runs.has('run_pred')).toBe(false)
    expect(runs.has('run_succ')).toBe(true)
    expect(runs.size).toBe(1)
  })
})

describe('settleCount', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('does not bump on startRun', () => {
    generationStore.startRun(run('run_1'))
    expect(generationStore.getSettleCount()).toBe(0)
  })

  it('bumps by one on finishRun', () => {
    generationStore.startRun(run('run_1'))
    generationStore.finishRun('run_1')
    expect(generationStore.getSettleCount()).toBe(1)
  })

  it('bumps by one on finishRun with a successor', () => {
    generationStore.startRun(run('run_1'))
    generationStore.finishRun('run_1', run('run_2'))
    expect(generationStore.getSettleCount()).toBe(1)
  })

  it('bumps by one on abortRun, whatever the outcome', () => {
    generationStore.startRun(run('run_1'))
    generationStore.abortRun('run_1', 'unwound')
    expect(generationStore.getSettleCount()).toBe(1)
    generationStore.startRun(pass('run_2'))
    generationStore.abortRun('run_2', 'aborted')
    expect(generationStore.getSettleCount()).toBe(2)
  })

  it('bumps by one when reversalInProgress settles true -> false', () => {
    generationStore.setReversalInProgress(true)
    expect(generationStore.getSettleCount()).toBe(0)
    generationStore.setReversalInProgress(false)
    expect(generationStore.getSettleCount()).toBe(1)
  })

  it('does not bump on false -> false or false -> true', () => {
    generationStore.setReversalInProgress(false)
    expect(generationStore.getSettleCount()).toBe(0)
    generationStore.setReversalInProgress(true)
    expect(generationStore.getSettleCount()).toBe(0)
  })

  it('does not bump on a record or progress write', () => {
    generationStore.startRun(closeRun('run_close'))
    deferOn('b1', 'close')
    generationStore.setPendingClose('b1', { endEntryId: 'e9' })
    const before = generationStore.getSettleCount()
    generationStore.setCloseProgress('run_close', {
      task: 'happenings',
      part: 0,
      index: 1,
      total: 7,
    })
    generationStore.setMetadataProgress('run_close', { part: 1, total: 3, stage: 'part' })
    generationStore.clearDeferredClose('b1')
    generationStore.dropBranchRecords('b1')
    expect(generationStore.getSettleCount()).toBe(before)
  })

  it('__reset returns settleCount to 0', () => {
    generationStore.startRun(run('run_1'))
    generationStore.finishRun('run_1')
    expect(generationStore.getSettleCount()).toBe(1)
    generationStore.__reset()
    expect(generationStore.getSettleCount()).toBe(0)
  })
})

// Default abort ends the run as the orchestrator does: leaves txState, then resolves its terminal.
// It ends 'failed', which records no deferral, so only a helper's own record would show.
function liveRun(over: Partial<RunState> & { runId: string }, onAbort?: (r: RunState) => void) {
  let resolveTerminal!: () => void
  const terminal = new Promise<void>((resolve) => {
    resolveTerminal = resolve
  })
  const r: RunState = { ...run(over.runId), ...over, terminal, resolveTerminal }
  r.abortController.signal.addEventListener('abort', () => {
    if (onAbort) return onAbort(r)
    generationStore.abortRun(r.runId, 'failed')
    r.resolveTerminal()
  })
  return r
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('interruptMemoryRuns', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('aborts every interruptible run on the branch and resolves once each has ended', async () => {
    const passRun = liveRun(pass('run_pass'), () => {})
    const closeRun = liveRun(
      pass('run_close', { kind: 'chapter-close', interruptible: 'close' }),
      () => {},
    )
    const refresh = liveRun({ runId: 'run_refresh', kind: 'suggestion-refresh' })
    const elsewhere = liveRun(pass('run_b2', { branchId: 'b2' }))
    for (const r of [passRun, closeRun, refresh, elsewhere]) generationStore.startRun(r)

    let done = false
    const interrupted = interruptMemoryRuns('b1').then(() => {
      done = true
    })
    expect(passRun.abortController.signal.aborted).toBe(true)
    expect(closeRun.abortController.signal.aborted).toBe(true)
    expect(refresh.abortController.signal.aborted).toBe(false)
    expect(elsewhere.abortController.signal.aborted).toBe(false)

    passRun.resolveTerminal()
    await flush()
    expect(done).toBe(false)
    closeRun.resolveTerminal()
    await interrupted
    expect(done).toBe(true)
  })

  it('records no deferral itself', async () => {
    generationStore.startRun(liveRun(pass('run_pass')))
    await interruptMemoryRuns('b1')
    expect(generationStore.getTxState().runs.size).toBe(0)
    expect(generationStore.getTxState().deferred.size).toBe(0)
  })

  it('resolves at once when no interruptible run is on the branch', async () => {
    await expect(interruptMemoryRuns('b1')).resolves.toBeUndefined()
  })
})

describe('cancelStoryRuns', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('aborts every run on the story, whatever its kind, and leaves other stories alone', async () => {
    const turn = liveRun({ runId: 'run_turn', kind: 'per-turn' })
    const memory = liveRun(pass('run_pass', { branchId: 'b2' }))
    const other = liveRun({ runId: 'run_other', storyId: 's2' })
    for (const r of [turn, memory, other]) generationStore.startRun(r)

    await cancelStoryRuns('s1', 'b1')
    expect(turn.abortController.signal.aborted).toBe(true)
    expect(memory.abortController.signal.aborted).toBe(true)
    expect(other.abortController.signal.aborted).toBe(false)
    expect([...generationStore.getTxState().runs.keys()]).toEqual(['run_other'])
    expect(generationStore.getTxState().deferred.size).toBe(0)
  })

  it('catches a run registered while it waited, as a turn that commits and chains a pass', async () => {
    const chained = liveRun(pass('run_chained'))
    // Past its last abort check, the turn commits anyway and swaps its successor in.
    const turn = liveRun({ runId: 'run_turn', kind: 'per-turn' }, (r) => {
      generationStore.finishRun(r.runId, chained)
      r.resolveTerminal()
    })
    generationStore.startRun(turn)

    await cancelStoryRuns('s1', 'b1')
    expect(chained.abortController.signal.aborted).toBe(true)
    expect(generationStore.getTxState().runs.size).toBe(0)
  })

  // A Send admitted on the branch but not yet reserved holds only its pending mark; its run
  // registers after the mark, as the branch queue's onReserved ends it.
  it('waits for a pending turn, aborts the run it reserves, then resolves', async () => {
    let reserve!: () => void
    const reserved = new Promise<void>((resolve) => {
      reserve = resolve
    })
    const turnRun = liveRun({ runId: 'run_turn', kind: 'per-turn' })
    const turn = generationStore.bracketPendingTurn('b1', async (endMark) => {
      await reserved
      generationStore.startRun(turnRun)
      endMark()
      await turnRun.terminal
    })

    let done = false
    const cancelled = cancelStoryRuns('s1', 'b1').then(() => {
      done = true
    })
    await flush()
    expect(done).toBe(false)

    reserve()
    await cancelled
    expect(turnRun.abortController.signal.aborted).toBe(true)
    expect(generationStore.getTxState().runs.size).toBe(0)
    await turn
  })

  it('resolves once a pending turn ends without reserving a run', async () => {
    let refuse!: () => void
    const refused = new Promise<void>((resolve) => {
      refuse = resolve
    })
    const turn = generationStore.bracketPendingTurn('b1', () => refused)

    let done = false
    const cancelled = cancelStoryRuns('s1', 'b1').then(() => {
      done = true
    })
    await flush()
    expect(done).toBe(false)

    refuse()
    await turn
    await cancelled
    expect(done).toBe(true)
  })

  it('waits for a reversal to finish', async () => {
    generationStore.setReversalInProgress(true)

    let done = false
    const cancelled = cancelStoryRuns('s1', 'b1').then(() => {
      done = true
    })
    await flush()
    expect(done).toBe(false)

    generationStore.setReversalInProgress(false)
    await cancelled
    expect(done).toBe(true)
  })

  // A failed regenerate's follow-up sweep raises the flag after its run left the store and its
  // mark ended; only the turn body still spans the gap.
  it('waits for the whole turn body, past a sweep raised after its run ended', async () => {
    const order: string[] = []
    const turnRun = liveRun({ runId: 'run_turn', kind: 'per-turn' })
    const turn = generationStore.bracketPendingTurn('b1', async (endMark) => {
      generationStore.startRun(turnRun)
      endMark()
      await turnRun.terminal
      for (let hop = 0; hop < 5; hop++) await Promise.resolve()
      generationStore.setReversalInProgress(true)
      order.push('sweep start')
      await flush()
      generationStore.setReversalInProgress(false)
      order.push('sweep end')
    })

    await cancelStoryRuns('s1', 'b1')
    order.push('cancel resolved')
    expect(order).toEqual(['sweep start', 'sweep end', 'cancel resolved'])
    await turn
  })

  it('is not held by a turn body on another branch', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const elsewhere = generationStore.bracketPendingTurn('b2', async (endMark) => {
      endMark()
      await held
    })

    let done = false
    void cancelStoryRuns('s1', 'b1').then(() => {
      done = true
    })
    await flush()
    expect(done).toBe(true)

    release()
    await elsewhere
  })

  // The terminal is a thenable that removes the run itself after a few reads, so a regression
  // (a microtask spin that starves timers) fails the count instead of hanging the worker.
  it('waits for a store change when an aborted run is still registered', async () => {
    let reads = 0
    const stuck = liveRun(
      { runId: 'run_stuck', kind: 'per-turn' },
      (r) => void setTimeout(() => generationStore.abortRun(r.runId, 'aborted'), 0),
    )
    stuck.terminal = {
      then: (resolve: () => void) => {
        if (++reads > 50) generationStore.abortRun(stuck.runId, 'aborted')
        resolve()
      },
    } as unknown as Promise<void>
    generationStore.startRun(stuck)

    await cancelStoryRuns('s1', 'b1')
    expect(generationStore.getTxState().runs.size).toBe(0)
    expect(reads).toBeLessThanOrEqual(2)
  })

  it('resolves at once when nothing on the story is busy', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    generationStore.startRun(liveRun({ runId: 'run_other', storyId: 's2' }))
    const elsewhere = generationStore.bracketPendingTurn('b2', () => held)

    let done = false
    void cancelStoryRuns('s1', 'b1').then(() => {
      done = true
    })
    // Nothing changes in the store meanwhile, so a wait for a change would never wake.
    await flush()
    expect(done).toBe(true)

    release()
    await elsewhere
  })
})

describe('awaitRunTerminal', () => {
  function runFor(kind: string, branchId = 'branch_1'): RunState {
    let resolveTerminal!: () => void
    const terminal = new Promise<void>((r) => {
      resolveTerminal = r
    })
    return {
      ...run(`run_${kind}_${branchId}`, kind),
      actionId: 'act_1',
      storyId: 'story_1',
      branchId,
      terminal,
      resolveTerminal,
    }
  }

  it('resolves immediately when no run of the kind is in flight', async () => {
    await expect(
      awaitRunTerminal('periodic-classifier', 'branch_1', 'cancel'),
    ).resolves.toBeUndefined()
  })

  it('aborts then awaits the terminal on cancel', async () => {
    const run = runFor('periodic-classifier')
    generationStore.startRun(run)
    const waited = awaitRunTerminal('periodic-classifier', 'branch_1', 'cancel')
    expect(run.abortController.signal.aborted).toBe(true)
    run.resolveTerminal()
    await expect(waited).resolves.toBeUndefined()
  })

  // Kind-only matching let a reversal on one branch abort the other branch's run
  // and then sweep while it was still writing.
  it('ignores a run of the same kind on another branch', async () => {
    const other = runFor('periodic-classifier', 'branch_other')
    generationStore.startRun(other)
    await expect(
      awaitRunTerminal('periodic-classifier', 'branch_1', 'cancel'),
    ).resolves.toBeUndefined()
    expect(other.abortController.signal.aborted).toBe(false)
  })

  it('cancels only the run on the requested branch', async () => {
    const mine = runFor('periodic-classifier', 'branch_1')
    const other = runFor('periodic-classifier', 'branch_other')
    generationStore.startRun(mine)
    generationStore.startRun(other)
    const waited = awaitRunTerminal('periodic-classifier', 'branch_1', 'cancel')
    expect(mine.abortController.signal.aborted).toBe(true)
    expect(other.abortController.signal.aborted).toBe(false)
    mine.resolveTerminal()
    await expect(waited).resolves.toBeUndefined()
  })

  it('does not abort on finish', async () => {
    const run = runFor('periodic-classifier')
    generationStore.startRun(run)
    const waited = awaitRunTerminal('periodic-classifier', 'branch_1', 'finish')
    expect(run.abortController.signal.aborted).toBe(false)
    run.resolveTerminal()
    await waited
  })
})

describe('selectMemoryRun', () => {
  it('returns the interruptible run on the branch, as stored', () => {
    const refresh = run('run_refresh', 'suggestion-refresh')
    const memory = pass('run_pass')
    const state = tx([refresh, memory])
    expect(selectMemoryRun(state, { branchId: 'b1' })).toBe(memory)
    // The stored reference, so it is stable under Object.is as a useGeneration selector.
    expect(selectMemoryRun(state, { branchId: 'b1' })).toBe(
      selectMemoryRun(state, { branchId: 'b1' }),
    )
  })

  it('ignores a run that is not interruptible and a pass on another branch', () => {
    const state = tx([run('run_turn', 'per-turn'), pass('run_elsewhere', { branchId: 'b2' })])
    expect(selectMemoryRun(state, { branchId: 'b1' })).toBeUndefined()
  })

  it("finds a pass on any branch of the story, and none of another story's", () => {
    const elsewhere = pass('run_elsewhere', { branchId: 'b2' })
    expect(selectMemoryRun(tx([elsewhere]), { storyId: 's1' })).toBe(elsewhere)
    expect(
      selectMemoryRun(tx([pass('run_other', { storyId: 's2', branchId: 'b9' })]), {
        storyId: 's1',
      }),
    ).toBeUndefined()
  })
})

describe('selectBannerRun', () => {
  it('returns a lone regeneration as stored, which selectMemoryRun passes over', () => {
    const regen = regenRun('run_regen')
    const state = tx([regen])
    // The stored reference, so it is stable under Object.is as a useGeneration selector.
    expect(selectBannerRun(state, { branchId: 'b1' })).toBe(regen)
    expect(selectMemoryRun(state, { branchId: 'b1' })).toBeUndefined()
  })

  it('finds a regeneration by its own branch or its story, and by no other', () => {
    const state = tx([regenRun('run_elsewhere', { branchId: 'b2' })])
    expect(selectBannerRun(state, { branchId: 'b1' })).toBeUndefined()
    expect(selectBannerRun(state, { branchId: 'b2' })?.runId).toBe('run_elsewhere')
    expect(selectBannerRun(state, { storyId: 's1' })?.runId).toBe('run_elsewhere')
    expect(selectBannerRun(state, { storyId: 's2' })).toBeUndefined()
  })

  it('gives the banner to a pass or a close, as selectMemoryRun does', () => {
    const memory = pass('run_pass')
    expect(selectBannerRun(tx([regenRun('run_regen'), memory]), { branchId: 'b1' })).toBe(memory)
    const closing = closeRun('run_close')
    expect(selectBannerRun(tx([closing]), { branchId: 'b1' })).toBe(closing)
  })

  it('names no turn and no suggestion refresh', () => {
    const state = tx([run('run_turn', 'per-turn'), run('run_refresh', 'suggestion-refresh')])
    expect(selectBannerRun(state, { branchId: 'b1' })).toBeUndefined()
  })
})

describe('isStoryGenerating', () => {
  beforeEach(() => {
    generationStore.__reset()
  })

  it('reads a run on the story, by its id or by one of its branches', () => {
    expect(generationStore.isStoryGenerating('s1', ['b1'])).toBe(false)
    generationStore.startRun(run('run_turn', 'per-turn'))
    expect(generationStore.isStoryGenerating('s1', ['b9'])).toBe(true)
    expect(generationStore.isStoryGenerating('s2', ['b2'])).toBe(false)
    generationStore.finishRun('run_turn')
    // RunState.storyId is nullable: such a run still counts on its branch.
    generationStore.startRun({ ...run('run_unowned'), storyId: null, branchId: 'b2' })
    expect(generationStore.isStoryGenerating('s2', ['b2'])).toBe(true)
    expect(generationStore.isStoryGenerating('s1', ['b1'])).toBe(false)
  })

  it('reads a pending turn on one of its branches, and its body past the mark', async () => {
    let endEarly!: () => void
    let settle!: () => void
    const bracket = generationStore.bracketPendingTurn('b2', (end) => {
      endEarly = end
      return new Promise<void>((resolve) => {
        settle = resolve
      })
    })
    expect(generationStore.isStoryGenerating('s1', ['b1', 'b2'])).toBe(true)
    expect(generationStore.isStoryGenerating('s1', ['b1'])).toBe(false)

    endEarly()
    expect(generationStore.isStoryGenerating('s1', ['b1', 'b2'])).toBe(true)

    settle()
    await bracket
    expect(generationStore.isStoryGenerating('s1', ['b1', 'b2'])).toBe(false)
  })

  it('ignores a reversal, which isAnyStoryBranchBusy counts', () => {
    generationStore.setReversalInProgress(true)
    expect(generationStore.isStoryGenerating('s1', ['b1'])).toBe(false)
    expect(generationStore.isAnyStoryBranchBusy('s1', ['b1'])).toBe(true)
  })
})
