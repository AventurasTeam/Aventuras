import { describe, expect, it } from 'vitest'
import type { EntryMetadata, StoryEntry, StyleReview } from '#lib/types/index.ts'
import type { RetrievalSnapshot } from '#lib/services/ai/retrieval/retrievalSnapshot.ts'
import type { ContextRecord } from './contextRecords'
import {
  contextActions,
  currentNarrationId,
  hasResponseContext,
  inclusionChange,
  liveLorebookEntry,
  responseContext,
  retrievedContext,
  shownNarrationId,
  unlocksWithTurn,
  unmatchedEntry,
  type ContextSource,
} from './responseContext'

type PathEntry = Pick<StoryEntry, 'id' | 'type' | 'metadata'>

function snapshot(name: string): RetrievalSnapshot {
  return { lorebook: [{ id: 'l1', tier: 1, type: 'item', name }], worldState: [] }
}
const texts = { worldState: 'world', lorebook: 'lore', memory: null }

function narration(id: string, metadata: EntryMetadata | null = null): PathEntry {
  return { id, type: 'narration', metadata }
}
const action = (id: string): PathEntry => ({ id, type: 'user_action', metadata: null })

function source(parts: Partial<ContextSource>): ContextSource {
  return { entries: [], records: [], inProgressId: null, ...parts }
}
function record(narrationId: string, retrieval: ContextRecord['retrieval']): ContextRecord {
  return { narrationId, styleReviewUsed: { status: 'none' }, retrieval }
}

const earlier = narration('n1', { retrievalSnapshot: snapshot('Earlier') })

describe('what a narration was given', () => {
  it('is pending until retrieval finishes, without the earlier narration', () => {
    const entries = [earlier, action('a2')]
    const pending = { status: 'pending' }
    expect(retrievedContext('n2', source({ entries, inProgressId: 'n2' }))).toEqual(pending)
    expect(
      retrievedContext(
        'n2',
        source({ entries, inProgressId: 'n2', records: [record('n2', null)] }),
      ),
    ).toEqual(pending)
  })

  it('comes from the session record, with its texts', () => {
    const records = [record('n2', { snapshot: snapshot('Now'), texts })]
    expect(retrievedContext('n2', source({ entries: [earlier], records }))).toEqual({
      status: 'recorded',
      snapshot: snapshot('Now'),
      texts,
    })
  })

  it('is nothing for a turn that retrieved nothing, not the earlier rows', () => {
    const none = { worldState: null, lorebook: null, memory: null }
    const records = [record('n2', { snapshot: null, texts: none })]
    expect(
      retrievedContext('n2', source({ entries: [earlier, narration('n2')], records })),
    ).toEqual({ status: 'recorded', snapshot: null, texts: none })
    // The same turn after a restart.
    const saved = narration('n2', { styleReviewUsed: { status: 'none' } })
    expect(retrievedContext('n2', source({ entries: [earlier, saved] }))).toEqual({
      status: 'recorded',
      snapshot: null,
      texts: null,
    })
  })

  it('leaves out what a damaged file saved, and keeps the rest', () => {
    const row = snapshot('Kept').lorebook[0]
    const damaged = {
      retrievalSnapshot: { lorebook: [null, { ...row, reason: 5 }, row], worldState: null },
    } as unknown as EntryMetadata
    expect(retrievedContext('n1', source({ entries: [narration('n1', damaged)] }))).toEqual({
      status: 'recorded',
      snapshot: { lorebook: [row, row], worldState: [] },
      texts: null,
    })
  })

  it('comes from the metadata, under the recorded names and without texts', () => {
    const entries = [earlier, narration('n2', { retrievalSnapshot: snapshot('Later') })]
    expect(retrievedContext('n1', source({ entries }))).toEqual({
      status: 'recorded',
      snapshot: snapshot('Earlier'),
      texts: null,
    })
  })

  it('is unrecorded for an opening, or no narration', () => {
    const entries = [narration('opening', { model: 'm' }), narration('n1', earlier.metadata)]
    expect(retrievedContext('opening', source({ entries }))).toEqual({ status: 'unrecorded' })
    expect(retrievedContext(null, source({ entries }))).toEqual({ status: 'unrecorded' })
  })

  it('has its own review status while in progress', () => {
    const reviews: StyleReview[] = [
      {
        id: 'r1',
        storyId: 's1',
        entryId: 'n1',
        overallAssessment: '',
        reviewedEntryCount: 4,
        createdAt: 0,
        phrases: [],
        failure: null,
      },
    ]
    const entries = [narration('n1', { styleReviewUsed: { status: 'off' } }), action('a2')]
    const records: ContextRecord[] = [
      {
        narrationId: 'n2',
        styleReviewUsed: { status: 'applied', reviewId: 'r1' },
        retrieval: { snapshot: null, texts },
      },
    ]
    const context = responseContext('n2', source({ entries, records, inProgressId: 'n2' }), reviews)
    expect(context.review).toMatchObject({ status: 'applied', guidance: { id: 'r1' } })
  })
})

describe('whether a card offers its context', () => {
  it('needs a record, a snapshot or a review status', () => {
    expect(hasResponseContext(earlier, [])).toBe(true)
    expect(hasResponseContext(narration('n', { styleReviewUsed: { status: 'off' } }), [])).toBe(
      true,
    )
    expect(hasResponseContext(narration('n'), [record('n', null)])).toBe(true)
    expect(hasResponseContext(narration('n', { model: 'm' }), [record('other', null)])).toBe(false)
    expect(hasResponseContext(action('n'), [])).toBe(false)
  })
})

describe('which narration is shown', () => {
  const entries = [narration('n1'), action('a2'), narration('n2'), action('a3')]

  it('is the turn in progress, or else the latest narration', () => {
    expect(currentNarrationId({ entries, inProgressId: 'n3' })).toBe('n3')
    expect(currentNarrationId({ entries, inProgressId: null })).toBe('n2')
    expect(currentNarrationId({ entries: [], inProgressId: null })).toBeNull()
  })

  it('follows the current turn when opened without a target', () => {
    // Opened while the turn was still being prepared.
    expect(shownNarrationId(null, source({ entries }))).toBe('n2')
    expect(shownNarrationId(null, source({ entries, inProgressId: 'n3' }))).toBe('n3')
    expect(shownNarrationId(null, source({ entries: [...entries, narration('n3')] }))).toBe('n3')
  })

  it('keeps its target through the save, and leaves an abandoned one', () => {
    expect(shownNarrationId('n1', source({ entries }))).toBe('n1')
    expect(shownNarrationId('n3', source({ entries, inProgressId: 'n3' }))).toBe('n3')
    expect(shownNarrationId('n3', source({ entries: [...entries, narration('n3')] }))).toBe('n3')
    expect(shownNarrationId('n3', source({ entries }))).toBe('n2')
  })
})

describe('the controls that act on the current story', () => {
  const entries = [narration('n1'), action('a2'), narration('n2'), action('a3')]

  it('are disabled for the turn in progress', () => {
    expect(contextActions('n3', { entries, inProgressId: 'n3' }, true)).toBe('disabled')
  })

  it('are disabled for the latest narration while a turn is running', () => {
    expect(contextActions('n2', { entries, inProgressId: 'n3' }, true)).toBe('disabled')
    // Saved, but the world state update is still running.
    expect(contextActions('n2', { entries, inProgressId: null }, true)).toBe('disabled')
  })

  it('are enabled for the latest narration with no turn running', () => {
    expect(contextActions('n2', { entries, inProgressId: null }, false)).toBe('enabled')
    expect(contextActions(null, { entries: [], inProgressId: null }, false)).toBe('enabled')
  })

  it('are hidden for an older narration', () => {
    expect(contextActions('n1', { entries, inProgressId: null }, false)).toBe('hidden')
    expect(contextActions('n1', { entries, inProgressId: 'n3' }, true)).toBe('hidden')
  })
})

describe('whether the controls unlock on the shown narration', () => {
  const entries = [narration('n1'), action('a2')]

  it('holds for the turn itself, before and after its save', () => {
    expect(unlocksWithTurn('n2', { entries, inProgressId: 'n2' }, true)).toBe(true)
    const saved = [...entries, narration('n2')]
    expect(unlocksWithTurn('n2', { entries: saved, inProgressId: null }, true)).toBe(true)
  })

  it('does not hold for the narration before it', () => {
    expect(unlocksWithTurn('n1', { entries, inProgressId: 'n2' }, true)).toBe(false)
    // The turn is still being prepared, so nothing is generating yet.
    expect(unlocksWithTurn('n1', { entries, inProgressId: null }, false)).toBe(false)
  })
})

describe('the lorebook entry behind a recorded row', () => {
  it('is the entry itself, or the override that replaced it', () => {
    const own = { id: 'l1', overridesId: null }
    const override = { id: 'l9', overridesId: 'l2' }
    expect(liveLorebookEntry('l1', [own, override])).toBe(own)
    expect(liveLorebookEntry('l2', [own, override])).toBe(override)
    expect(liveLorebookEntry('gone', [own, override])).toBeUndefined()
  })
})

describe('a row no lorebook entry stands for', () => {
  it('is called gone only on a narration of this branch', () => {
    expect(unmatchedEntry('Mira', false)).toContain('no longer in the lorebook')
    expect(unmatchedEntry('Mira', true)).toContain("can't be matched in this branch")
    expect(unmatchedEntry('Mira', true)).not.toContain('no longer in the lorebook')
  })
})

describe('an entry included as always active', () => {
  it('has nothing to explain while it still is', () => {
    expect(inclusionChange('Mira', 'always')).toBeNull()
  })

  it('says which mode it was moved to', () => {
    expect(inclusionChange('Mira', 'keyword')).toContain('"Mira" is now set to Automatic')
    expect(inclusionChange('Mira', 'never')).toContain('"Mira" is now Disabled')
  })
})
