import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import { decodeCapture, decodeCaptureColumns } from '@/lib/probe'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'

import { lightCapturePayload, lightCaptureRow } from './light-capture'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('lightCapturePayload', () => {
  it('gives back whole through the decoder, with nothing logged about it', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})

    const capture = decodeCapture(lightCaptureRow())

    expect(capture.payload).toEqual(lightCapturePayload())
    expect(capture).toMatchObject({ captureMode: 'light', failureReason: null })
    expect(warn).not.toHaveBeenCalled()
    expect(debug).not.toHaveBeenCalled()
  })

  it('is built once', () => {
    expect(lightCapturePayload()).toBe(lightCapturePayload())
  })

  it.each(RETRIEVAL_TYPES)('seats one of the %s it ranked and drops the other', (type) => {
    const pool = lightCapturePayload().pools[type]
    expect(pool.map((row) => row.drop_reason)).toEqual(['below_threshold', 'not_dropped'])
    expect(pool.map((row) => row.mmr_rank)).toEqual([1, 0])
    for (const row of pool) expect(row.display_text).toContain(row.display_name)
  })

  it('holds three live queries, a seated keyword match and a floor', () => {
    const { queries, keyword_injections, structural_floor } = lightCapturePayload()
    expect(queries.map((query) => query.source)).toEqual([
      'user_action',
      'structural_digest',
      'piggyback_summary',
    ])
    for (const query of queries) {
      expect(query.text).not.toBe('')
      expect(query.token_count).toBeGreaterThan(0)
    }
    expect(keyword_injections).toMatchObject([
      {
        target_kind: 'lore',
        target_id: 'lo_match',
        terms: ['locksmith'],
        priority: 60,
        seated: true,
      },
    ])
    expect(structural_floor.map((row) => [row.source, row.display_name])).toEqual([
      ['scene_entity', 'Aria'],
      ['scene_entity', 'Kael'],
      ['current_location', 'The study'],
      ['scene_faction', 'House Eldrin'],
      ['held_item', 'Brass key'],
      ['held_item', 'Sealed letter'],
      ['loose_item', 'Oil lamp'],
      ['active_thread', 'The locked letter'],
      ['always', 'The archivist'],
      ['always', 'The flood accord'],
      ['always', 'The long debt'],
    ])
  })
})

describe('lightCaptureRow', () => {
  it("puts what it is given in the one-capture query's columns, and in the payload", () => {
    const row = lightCaptureRow({
      id: 'pc_9',
      branchId: 'br_fork',
      capturedAt: 4242,
      actionId: 'act_9',
      targetEntryId: 'entry_9',
    })

    const columns = decodeCaptureColumns(row)
    expect(columns).toMatchObject({
      id: 'pc_9',
      branchId: 'br_fork',
      capturedAt: 4242,
      captureMode: 'light',
      failureReason: null,
      actionId: 'act_9',
      targetEntryId: 'entry_9',
    })
    expect(columns.storedSize).toBeGreaterThan(0)
    expect(columns.summary).toMatchObject({
      state: 'readable',
      summary: {
        chapter_number: 4,
        entry_number: 46,
        action_excerpt: 'Aria opens the locked drawer and asks Kael what he promised Linde.',
        // Lore's second seat is the keyword match.
        seated: { entities: 1, lore: 2, happenings: 1, threads: 1, chapters: 1 },
        tokens_budgeted: 5500,
        skipped_for_budget: 0,
      },
    })
    expect(decodeCapture(row).payload).toMatchObject({
      branch_id: 'br_fork',
      captured_at: 4242,
      action_id: 'act_9',
      target_entry_id: 'entry_9',
    })
  })

  it('takes a damaged summary over a sound payload', () => {
    const row = lightCaptureRow({ summary: 'x' })
    expect(decodeCaptureColumns(row).summary).toMatchObject({ state: 'damaged' })
    expect(decodeCapture(row).payload.entry_number).toBe(46)
  })

  it('takes no payload, as a row that lost one', () => {
    const row = lightCaptureRow({ payload: null })
    expect(decodeCaptureColumns(row).storedSize).toBe(0)
    expect(() => decodeCapture(row)).toThrow()
  })
})
