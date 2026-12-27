import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'

import { keywordMatchLines } from './keyword-matches'
import { CAPTURES } from '../fixtures/captures'

const UNSORTED: ProbeCapturePayload['keyword_injections'] = [
  {
    target_kind: 'entity',
    target_id: 'en_gate',
    display_name: 'The Raven Gate',
    terms: ['raven', 'gate'],
    tokens_estimated: 130,
    seated: true,
    priority: 30,
  },
  {
    target_kind: 'lore',
    target_id: 'lo_accord',
    display_name: 'The Flood Accord',
    terms: ['accord'],
    tokens_estimated: 900,
    seated: false,
    priority: 5,
  },
  {
    target_kind: 'entity',
    target_id: 'en_hall',
    display_name: 'The flooded hall',
    terms: ['hall'],
    tokens_estimated: 210,
    seated: false,
    priority: 10,
  },
  {
    target_kind: 'entity',
    target_id: 'en_crypt',
    display_name: 'The crypt',
    terms: ['crypt'],
    tokens_estimated: 340,
    seated: false,
    priority: 90,
  },
]

describe('keywordMatchLines', () => {
  it("gives a type's matches in the stored order, never by priority", () => {
    const payload: ProbeCapturePayload = { ...CAPTURES.light(), keyword_injections: UNSORTED }
    expect(keywordMatchLines(payload, 'entities')).toEqual([
      {
        key: '0:en_gate',
        name: 'The Raven Gate',
        seated: true,
        tokens: 130,
        priority: 30,
        terms: ['raven', 'gate'],
      },
      {
        key: '1:en_hall',
        name: 'The flooded hall',
        seated: false,
        tokens: 210,
        priority: 10,
        terms: ['hall'],
      },
      {
        key: '2:en_crypt',
        name: 'The crypt',
        seated: false,
        tokens: 340,
        priority: 90,
        terms: ['crypt'],
      },
    ])
    expect(keywordMatchLines(payload, 'lore').map((line) => line.name)).toEqual([
      'The Flood Accord',
    ])
  })

  it('gives a cut match whether or not a pool holds it', () => {
    const lines = keywordMatchLines(CAPTURES.keyword(), 'entities')
    expect(lines.map(({ key, seated }) => [key, seated])).toEqual([
      ['0:en_kw_seated', true],
      ['1:en_kw_cut_pooled', false],
      ['2:en_kw_cut_unpooled', false],
    ])
  })

  it('gives none for a type keywords never seat', () => {
    for (const type of ['happenings', 'threads', 'chapters'] as const) {
      expect(keywordMatchLines(CAPTURES.keyword(), type)).toEqual([])
    }
  })

  it('gives none for a capture under boost', () => {
    const payload = CAPTURES.scored()
    expect(payload.params.keywordRetrieval.mode).toBe('boost')
    expect(keywordMatchLines(payload, 'entities')).toEqual([])
    expect(keywordMatchLines(payload, 'lore')).toEqual([])
  })

  it('gives the one seated match of a light capture', () => {
    const payload = CAPTURES.light()
    const lines = [...keywordMatchLines(payload, 'entities'), ...keywordMatchLines(payload, 'lore')]
    expect(lines.map((line) => line.seated)).toEqual([true])
  })
})
