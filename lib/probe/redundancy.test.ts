import { describe, expect, it } from 'vitest'

import {
  classifyQueryRedundancy,
  REDUNDANCY_WARN_MIN_K,
  REDUNDANCY_WARN_THRESHOLD,
  type QueryRedundancyClass,
  type RedundancyInvalidReason,
} from '@/lib/probe'
import { REDUNDANCY_K } from '@/lib/retrieval'

type Query = Parameters<typeof classifyQueryRedundancy>[0]

const q4 = (redundancy: number | null, redundancy_k: number | null): Query => ({
  source: 'classifier_emitted',
  redundancy,
  redundancy_k,
})

const invalid = (
  reason: RedundancyInvalidReason,
  redundancy: number | null,
  redundancyK: number | null,
): QueryRedundancyClass => ({ kind: 'invalid', reason, redundancy, redundancyK })

const FIXED_SOURCES = ['user_action', 'structural_digest', 'piggyback_summary'] as const

describe('classifyQueryRedundancy', () => {
  it('reads the cut from lib/retrieval and the warn bounds canon pins', () => {
    expect([REDUNDANCY_K, REDUNDANCY_WARN_MIN_K, REDUNDANCY_WARN_THRESHOLD]).toEqual([10, 5, 0.6])
  })

  it.each<[string, Query, QueryRedundancyClass]>([
    ['0.6 at k 5 warns (3 of 5)', q4(0.6, 5), { kind: 'warn', ratio: 0.6, k: 5, matched: 3 }],
    [
      '0.6 at k 10 warns: the threshold is inclusive',
      q4(0.6, 10),
      { kind: 'warn', ratio: 0.6, k: 10, matched: 6 },
    ],
    ['1 at k 10 warns (all seated)', q4(1, 10), { kind: 'warn', ratio: 1, k: 10, matched: 10 }],
    [
      '1 at k 5 warns at the smallest warning cut',
      q4(1, 5),
      { kind: 'warn', ratio: 1, k: 5, matched: 5 },
    ],
    ['0.5 at k 10 is ok (5 of 10)', q4(0.5, 10), { kind: 'ok', ratio: 0.5, k: 10, matched: 5 }],
    ['0 at k 5 is ok (none seated)', q4(0, 5), { kind: 'ok', ratio: 0, k: 5, matched: 0 }],
    [
      '3/7 at k 7 is ok: a ratio stored as matched / k',
      q4(3 / 7, 7),
      { kind: 'ok', ratio: 3 / 7, k: 7, matched: 3 },
    ],
    [
      '0.1 + 0.2 at k 10 is ok: float noise inside the tolerance',
      q4(0.1 + 0.2, 10),
      { kind: 'ok', ratio: 0.1 + 0.2, k: 10, matched: 3 },
    ],
    [
      '0.5 - 5e-8 at k 10 is ok: noise just under the integer count',
      q4(0.5 - 5e-8, 10),
      { kind: 'ok', ratio: 0.5 - 5e-8, k: 10, matched: 5 },
    ],
    [
      '0.5 + 5e-8 at k 10 is ok: noise just over the integer count',
      q4(0.5 + 5e-8, 10),
      { kind: 'ok', ratio: 0.5 + 5e-8, k: 10, matched: 5 },
    ],
    [
      '0.75 at k 4 is a small corpus that would have warned (3 of 4)',
      q4(0.75, 4),
      { kind: 'small_corpus', wouldWarn: true, ratio: 0.75, k: 4, matched: 3 },
    ],
    [
      '0.5 at k 4 is a small corpus that would not have warned',
      q4(0.5, 4),
      { kind: 'small_corpus', wouldWarn: false, ratio: 0.5, k: 4, matched: 2 },
    ],
    [
      '0 at k 1 is a small corpus that would not have warned',
      q4(0, 1),
      { kind: 'small_corpus', wouldWarn: false, ratio: 0, k: 1, matched: 0 },
    ],
    [
      '1 at k 1 is a small corpus at the smallest cut',
      q4(1, 1),
      { kind: 'small_corpus', wouldWarn: true, ratio: 1, k: 1, matched: 1 },
    ],
    [
      '1e-6 at k 1: the count tolerance is inclusive',
      q4(1e-6, 1),
      { kind: 'small_corpus', wouldWarn: false, ratio: 1e-6, k: 1, matched: 0 },
    ],
    [
      '0.6 - 5e-8 at k 10 is ok: the threshold reads the raw ratio, not matched / k',
      q4(0.6 - 5e-8, 10),
      { kind: 'ok', ratio: 0.6 - 5e-8, k: 10, matched: 6 },
    ],
  ])('%s', (_label, query, expected) => {
    expect(classifyQueryRedundancy(query)).toEqual(expected)
  })

  it.each<[string, Query, QueryRedundancyClass]>([
    ['1 at k 11: k past REDUNDANCY_K', q4(1, 11), invalid('k_out_of_range', 1, 11)],
    [
      '0.55 at k 11: k is reported before the count',
      q4(0.55, 11),
      invalid('k_out_of_range', 0.55, 11),
    ],
    ['0.5 at k 0.5: k not an integer', q4(0.5, 0.5), invalid('k_out_of_range', 0.5, 0.5)],
    [
      '0.4 at k 2.5: k not an integer, count would fit',
      q4(0.4, 2.5),
      invalid('k_out_of_range', 0.4, 2.5),
    ],
    ['0 at k 0: k under 1', q4(0, 0), invalid('k_out_of_range', 0, 0)],
    ['0.5 at k NaN', q4(0.5, NaN), invalid('k_out_of_range', 0.5, NaN)],
    ['NaN at k 10', q4(NaN, 10), invalid('ratio_out_of_range', NaN, 10)],
    ['1.5 at k 10: ratio past 1', q4(1.5, 10), invalid('ratio_out_of_range', 1.5, 10)],
    [
      '1.55 at k 10: ratio is reported before the count',
      q4(1.55, 10),
      invalid('ratio_out_of_range', 1.55, 10),
    ],
    ['-0.1 at k 10: ratio under 0', q4(-0.1, 10), invalid('ratio_out_of_range', -0.1, 10)],
    ['Infinity at k 10', q4(Infinity, 10), invalid('ratio_out_of_range', Infinity, 10)],
    ['1.5 at k 11: both out of range', q4(1.5, 11), invalid('ratio_and_k_out_of_range', 1.5, 11)],
    ['NaN at k NaN', q4(NaN, NaN), invalid('ratio_and_k_out_of_range', NaN, NaN)],
    ['0.5 at k 3: 1.5 of 3 is no count', q4(0.5, 3), invalid('count_mismatch', 0.5, 3)],
    [
      '0.123 at k 10: 1.23 of 10 is no count, and the ratio is not rounded',
      q4(0.123, 10),
      invalid('count_mismatch', 0.123, 10),
    ],
    [
      '0.5 + 2e-7 at k 10: noise past the tolerance',
      q4(0.5 + 2e-7, 10),
      invalid('count_mismatch', 0.5 + 2e-7, 10),
    ],
    [
      '0.5 - 2e-7 at k 10: noise past the tolerance, below',
      q4(0.5 - 2e-7, 10),
      invalid('count_mismatch', 0.5 - 2e-7, 10),
    ],
    ['a ratio with no k', q4(0.5, null), invalid('incomplete_pair', 0.5, null)],
    ['a zero ratio with no k', q4(0, null), invalid('incomplete_pair', 0, null)],
    ['a k with no ratio', q4(null, 10), invalid('incomplete_pair', null, 10)],
    ['a zero k with no ratio', q4(null, 0), invalid('incomplete_pair', null, 0)],
  ])('%s is invalid, its raw values kept', (_label, query, expected) => {
    expect(classifyQueryRedundancy(query)).toEqual(expected)
  })

  it('reads a Q4 with both fields null as unmeasured', () => {
    expect(classifyQueryRedundancy(q4(null, null))).toEqual({
      kind: 'absent',
      reason: 'unmeasured',
    })
  })

  it.each(FIXED_SOURCES)('reads %s with both fields null as a fixed slot', (source) => {
    expect(classifyQueryRedundancy({ source, redundancy: null, redundancy_k: null })).toEqual({
      kind: 'absent',
      reason: 'fixed_slot',
    })
  })

  it.each(FIXED_SOURCES)('refuses any metric on %s, a fixed slot', (source) => {
    expect(classifyQueryRedundancy({ source, redundancy: 0.5, redundancy_k: 10 })).toEqual(
      invalid('fixed_slot_metric', 0.5, 10),
    )
    expect(classifyQueryRedundancy({ source, redundancy: null, redundancy_k: 10 })).toEqual(
      invalid('fixed_slot_metric', null, 10),
    )
    expect(classifyQueryRedundancy({ source, redundancy: 0, redundancy_k: null })).toEqual(
      invalid('fixed_slot_metric', 0, null),
    )
    expect(classifyQueryRedundancy({ source, redundancy: null, redundancy_k: 0 })).toEqual(
      invalid('fixed_slot_metric', null, 0),
    )
  })
})
