import { describe, expect, it } from 'vitest'
import { RETAINED_TURNS } from '#lib/services/activity/index.ts'
import {
  addContextRecord,
  completeContextRecord,
  dropContextRecord,
  type ContextRecord,
  type ContextRetrieval,
} from './contextRecords'

const retrieval: ContextRetrieval = {
  snapshot: { lorebook: [{ id: 'l1', tier: 1, type: 'item', name: 'Salt Gate' }], worldState: [] },
  texts: { worldState: 'world', lorebook: 'lore', memory: 'memory' },
}

function recordsFor(count: number): ContextRecord[] {
  let records: ContextRecord[] = []
  for (let i = 1; i <= count; i++) records = addContextRecord(records, `n${i}`, { status: 'none' })
  return records
}

describe('context records', () => {
  it('starts pending, with the style review status', () => {
    expect(addContextRecord([], 'n1', { status: 'off' })).toEqual([
      { narrationId: 'n1', styleReviewUsed: { status: 'off' }, retrieval: null },
    ])
  })

  it('completes only its own record', () => {
    const [first, second] = completeContextRecord(recordsFor(2), 'n2', retrieval)
    expect(first.retrieval).toBeNull()
    expect(second.retrieval).toEqual(retrieval)
  })

  it('drops the oldest beyond the bound and the new record', () => {
    const records = recordsFor(RETAINED_TURNS + 2)
    expect(records).toHaveLength(RETAINED_TURNS + 1)
    expect(records[0].narrationId).toBe('n2')
    expect(records.at(-1)?.narrationId).toBe(`n${RETAINED_TURNS + 2}`)
  })

  it('loses no kept record to a turn that is abandoned', () => {
    const kept = recordsFor(RETAINED_TURNS)
    const started = addContextRecord(kept, 'abandoned', { status: 'none' })
    expect(dropContextRecord(started, 'abandoned')).toEqual(kept)
  })

  it('drops one record', () => {
    expect(dropContextRecord(recordsFor(3), 'n2').map((r) => r.narrationId)).toEqual(['n1', 'n3'])
  })

  it('changes nothing for an unknown narration', () => {
    const records = recordsFor(2)
    expect(completeContextRecord(records, 'other', retrieval)).toEqual(records)
    expect(dropContextRecord(records, 'other')).toEqual(records)
  })
})
