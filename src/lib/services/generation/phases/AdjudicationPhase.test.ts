import { describe, it, expect, vi } from 'vitest'
import { ActivityRecorder } from '#lib/services/activity/index.ts'
import type { Character, StoryEntry } from '#lib/types/index.ts'
import {
  buildRuleset,
  coreModule,
  createRules,
  writeRulesMetadata,
  type CheckRecord,
} from '#lib/services/rules/index.ts'
import type { AdjudicationRequest } from '#lib/services/ai/index.ts'
import { AdjudicationPhase, type AdjudicationInput } from './AdjudicationPhase'
import type { GenerationEvent } from '../types'

async function drain<R>(gen: AsyncGenerator<GenerationEvent, R>) {
  const events: GenerationEvent[] = []
  for (;;) {
    const next = await gen.next()
    if (next.done) return { events, result: next.value }
    events.push(next.value)
  }
}

const ruleset = buildRuleset([coreModule], ['core'])
const sheet = writeRulesMetadata({}, createRules(ruleset, 'sheet'))
const hero = { id: 'hero', name: 'Mira', relationship: 'self', status: 'active', metadata: sheet }
const guard = { id: 'guard', name: 'Guard', relationship: 'foe', status: 'active', metadata: null }
// A d20 face of 12 every time.
const rng = () => 11 / 20 + 0.001

const action = (metadata: StoryEntry['metadata'] = {}): StoryEntry =>
  ({ id: 'a1', type: 'user_action', content: 'I sneak past the guard', metadata }) as StoryEntry

const stealthCheck = {
  needsCheck: true,
  reason: 'Guards watch',
  kind: 'check',
  skill: 'stealth',
  dc: 15,
}

function setup(
  answer: { adjudication: unknown; failure?: string } = { adjudication: stealthCheck },
) {
  const adjudicateAction = vi.fn(async (_request: AdjudicationRequest) => answer)
  const saveActionCheck = vi.fn(async () => {})
  const activity = new ActivityRecorder()
  activity.setReporting('tree')
  activity.startTurn('entry')
  const phase = new AdjudicationPhase({ adjudicateAction, saveActionCheck, activity })
  return { phase, adjudicateAction, saveActionCheck, activity }
}

function input(overrides: Partial<AdjudicationInput> = {}): AdjudicationInput {
  return {
    storyId: 's1',
    storyMode: 'adventure',
    ruleset,
    actionEntry: action(),
    actionType: 'do',
    characters: [hero, guard] as unknown as Character[],
    recentEntries: [],
    mode: 'auto',
    rng,
    ...overrides,
  }
}

describe('AdjudicationPhase', () => {
  it('asks the adjudicator, rolls, and stores the check on the action', async () => {
    const { phase, adjudicateAction, saveActionCheck } = setup()
    const { result } = await drain(phase.execute(input()))

    expect(adjudicateAction).toHaveBeenCalledOnce()
    expect(adjudicateAction.mock.calls[0][0]).toMatchObject({
      userAction: 'I sneak past the guard',
      mustRoll: false,
      scene: [{ name: 'Guard', actor: null }],
    })
    expect(result.record).toMatchObject({
      label: 'Stealth (DEX) check',
      total: 14,
      outcome: 'failure',
    })
    expect(saveActionCheck).toHaveBeenCalledWith('a1', result.record, false)
  })

  it('reuses a stored check without asking or rolling', async () => {
    const stored = { v: 1, kind: 'check', label: 'Stored', outcome: 'success' } as CheckRecord
    const { phase, adjudicateAction, saveActionCheck } = setup()
    const { result } = await drain(phase.execute(input({ actionEntry: action({ check: stored }) })))
    expect(result).toEqual({ record: stored, skippedReason: 'reused' })
    expect(adjudicateAction).not.toHaveBeenCalled()
    expect(saveActionCheck).not.toHaveBeenCalled()
  })

  it('remembers a refused roll, and keeps to it on a replay', async () => {
    const { phase, adjudicateAction, saveActionCheck } = setup()
    const first = await drain(phase.execute(input({ mode: 'skip' })))
    expect(first.result.skippedReason).toBe('declined')
    expect(saveActionCheck).toHaveBeenCalledWith('a1', null, true)

    const replay = await drain(
      phase.execute(input({ actionEntry: action({ checkDeclined: true }) })),
    )
    expect(replay.result.skippedReason).toBe('declined')
    expect(adjudicateAction).not.toHaveBeenCalled()
  })

  it('does not run for a story without rules, creative writing, or a thought', async () => {
    const { phase, adjudicateAction } = setup()
    expect((await drain(phase.execute(input({ ruleset: null })))).result.skippedReason).toBe(
      'disabled',
    )
    expect(
      (await drain(phase.execute(input({ storyMode: 'creative-writing' })))).result.skippedReason,
    ).toBe('disabled')
    expect((await drain(phase.execute(input({ actionType: 'think' })))).result.skippedReason).toBe(
      'not_needed',
    )
    expect(adjudicateAction).not.toHaveBeenCalled()
  })

  it('rolls for a thought when the player insists', async () => {
    const { phase, adjudicateAction } = setup()
    await drain(phase.execute(input({ actionType: 'think', mode: 'roll' })))
    expect(adjudicateAction.mock.calls[0][0]).toMatchObject({ mustRoll: true })
  })

  it('skips without a sheet for the protagonist', async () => {
    const { phase, adjudicateAction } = setup()
    const noSheet = [{ ...hero, metadata: null }] as unknown as Character[]
    const { result } = await drain(phase.execute(input({ characters: noSheet })))
    expect(result.skippedReason).toBe('no_sheet')
    expect(adjudicateAction).not.toHaveBeenCalled()
  })

  it('settles a tagged choice without asking, and asks when the tag does not resolve', async () => {
    const { phase, adjudicateAction } = setup()
    const tagged = await drain(phase.execute(input({ hint: { skill: 'athletics', dc: 10 } })))
    expect(tagged.result.record).toMatchObject({
      label: 'Athletics (STR) check',
      outcome: 'success',
    })
    expect(adjudicateAction).not.toHaveBeenCalled()

    await drain(phase.execute(input({ hint: { skill: 'juggling', dc: 10 } })))
    expect(adjudicateAction).toHaveBeenCalledOnce()
  })

  it('treats a failed or unusable answer as no roll, and stores nothing', async () => {
    for (const answer of [
      { adjudication: null, failure: 'provider down' },
      { adjudication: { needsCheck: true, reason: 'r', kind: 'teleport' } },
    ]) {
      const { phase, saveActionCheck, activity } = setup(answer)
      const { result } = await drain(phase.execute(input()))
      expect(result).toEqual({ record: null, skippedReason: 'failed' })
      expect(saveActionCheck).not.toHaveBeenCalled()
      expect(
        activity.activeTurn!.steps.some((s) => s.label === 'Roll' && s.status === 'failed'),
      ).toBe(true)
    }
  })

  it('records no roll when the adjudicator calls for none', async () => {
    const { phase, saveActionCheck } = setup({
      adjudication: { needsCheck: false, reason: 'easy' },
    })
    const { result } = await drain(phase.execute(input()))
    expect(result).toEqual({ record: null, skippedReason: 'no_check' })
    expect(saveActionCheck).not.toHaveBeenCalled()
  })

  it('reports an abort as an abort', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const adjudicateAction = vi.fn(async () => {
      throw abort
    })
    const phase = new AdjudicationPhase({ adjudicateAction })
    const { events } = await drain(phase.execute(input()))
    expect(events.at(-1)).toEqual({ type: 'aborted', phase: 'adjudication' })
  })
})
