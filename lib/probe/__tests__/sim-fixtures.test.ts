import { describe, expect, it } from 'vitest'

import type { CaptureCandidate, ProbeCapturePayload, StorySettings } from '@/lib/db'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'
import { perType } from '@/lib/retrieval/__tests__/outcome'

import { allFixtures, fixtureNamed, oracleRank, passFixture } from './sim-fixtures'

const FIXTURES = await allFixtures()
const INJECT_VARIANTS = await Promise.all([
  passFixture('inject'),
  passFixture('inject', { cascade: true, cascadeMaxDepth: 2 }),
  passFixture('inject', { cascade: true, cascadeMaxDepth: 1 }),
])
const ENTITY_ONLY = await passFixture('inject', {
  cascade: true,
  cascadeMaxDepth: 2,
  entityOnly: true,
})
const TYPES = [...RETRIEVAL_TYPES]

function poolRow(payload: ProbeCapturePayload, type: RetrievalType, id: string): CaptureCandidate {
  const row = payload.pools[type].find((r) => r.target_id === id)
  if (row === undefined) throw new Error(`no ${type} row ${id}`)
  return row
}

const idsWhere = (
  payload: ProbeCapturePayload,
  type: RetrievalType,
  keep: (row: CaptureCandidate) => boolean,
): string[] => payload.pools[type].filter(keep).map((r) => r.target_id)

const injectionMarks = (payload: ProbeCapturePayload): string[] =>
  [
    ...new Set(
      payload.keyword_injections.map((i) => `${i.target_kind} ${i.seated ? 'seated' : 'cut'}`),
    ),
  ].sort()

// Less what a deep capture adds: each row's vector, and a cut row's text and cost.
const asLight = (payload: ProbeCapturePayload): ProbeCapturePayload => ({
  ...payload,
  capture_mode: 'light',
  pools: perType((type) =>
    payload.pools[type].map(({ vector: _, ...row }) =>
      row.mmr_rank === null ? { ...row, display_text: null, tokens_estimated: null } : row,
    ),
  ),
})

describe('allFixtures', () => {
  it('builds the fixtures the simulator tests name', () => {
    expect(FIXTURES.map((f) => f.name)).toEqual([
      'pass-boost',
      'pass-inject',
      'pre-filtered',
      'saturated',
      'two-trap',
      'unbypassed',
      'two-seats',
      'chapter-boost',
    ])
  })
})

describe.each(FIXTURES)('fixture $name', (fixture) => {
  it('captures one ranked bundle twice, the deep copy adding vectors and what cut rows cost', () => {
    expect(asLight(fixture.deep)).toEqual(fixture.light)
    for (const row of TYPES.flatMap((type) => fixture.deep.pools[type])) {
      expect(typeof row.display_text, row.target_id).toBe('string')
      expect(row.tokens_estimated, row.target_id).toBeGreaterThan(0)
    }
    for (const type of TYPES) {
      expect(
        fixture.deep.pools[type].every((r) => (r.vector?.length ?? 0) > 0),
        type,
      ).toBe(true)
      expect(
        fixture.light.pools[type].some((r) => r.vector !== undefined),
        type,
      ).toBe(false)
    }
  })

  // As production writes them: a slot with no text embeds nothing, so it scores no row.
  it('holds a null sim exactly where the query has no text', () => {
    const { queries, pools } = fixture.light
    const absent = queries.map((q) => q.text === '')
    for (const row of TYPES.flatMap((type) => pools[type]))
      expect(
        row.sims.map((sim) => sim === null),
        row.target_id,
      ).toEqual(absent)
  })

  it.each(TYPES)('captures %s on the budget it ranked it with', (type) => {
    expect(fixture.light.funnels[type].type_budget).toBe(fixture.inputs.budgets[type])
    expect(fixture.light.params.retrievalBudgets[type]).toBe(fixture.inputs.budgets[type])
  })

  it.each(TYPES)('the oracle with no edit reproduces the captured %s', (type) => {
    const ranked = oracleRank(fixture, type)
    const payload = fixture.light
    const traceOf = new Map(ranked.traces.map((t) => [t.id, t]))

    expect({
      pool_size: ranked.funnel.poolSize,
      pre_filtered_size: ranked.funnel.preFilteredSize,
      selected_count: ranked.funnel.selectedCount,
      tokens_used: ranked.funnel.tokensUsed,
      type_budget: ranked.funnel.typeBudget,
    }).toEqual(payload.funnels[type])
    expect(
      payload.pools[type].map((r) => {
        const t = traceOf.get(r.target_id)
        return [r.target_id, t?.finalScore, t?.mmrScore, t?.mmrRank, t?.dropReason]
      }),
    ).toEqual(
      payload.pools[type].map((r) => [
        r.target_id,
        r.final_score,
        r.mmr_score,
        r.mmr_rank,
        r.drop_reason,
      ]),
    )
  })
})

describe('pass-boost', () => {
  const fixture = fixtureNamed(FIXTURES, 'pass-boost')
  const payload = fixture.light

  it.each(TYPES)('seats a %s row and overflows another', (type) => {
    const reasons = payload.pools[type].map((r) => r.drop_reason)
    expect(reasons).toContain('not_dropped')
    expect(reasons).toContain('over_budget')
  })

  it('injects nothing, boosts a lore keyword and boosts the seated chapter happenings', () => {
    expect(payload.keyword_injections).toEqual([])
    expect(payload.pools.lore.some((r) => r.kw_boost_value > 0)).toBe(true)
    expect(payload.pools.happenings.some((r) => r.chapter_boost_applied)).toBe(true)
  })

  it.each(TYPES)('moves the %s selection with a budget of 0 and of 100,000', (type) => {
    expect(oracleRank(fixture, type, { budget: 0 }).selected).toHaveLength(0)
    expect(oracleRank(fixture, type, { budget: 100_000 }).selected.length).toBeGreaterThan(
      payload.funnels[type].selected_count,
    )
  })

  // Both weights stay above 0: zeroing action would move every score even with no summary query.
  it.each(TYPES)('moves a %s score when weight shifts from the action to the summary', (type) => {
    const { params } = fixture.inputs
    const shifted = oracleRank(fixture, type, {
      params: { ...params, weights: { ...params.weights, action: 0.1, summary: 0.4 } },
    })
    const captured = new Map(payload.pools[type].map((r) => [r.target_id, r.final_score]))
    const moves = shifted.traces.map((t) =>
      Math.abs(t.finalScore - (captured.get(t.id) ?? Number.NaN)),
    )

    // Equal slots still differ by rounding, so the move has to be a real one.
    expect(Math.max(...moves)).toBeGreaterThan(0.01)
  })
})

describe.each(INJECT_VARIANTS)('$name', (fixture) => {
  it('injects entity and lore rows, each kind seated and cut', () => {
    expect(injectionMarks(fixture.light)).toEqual([
      'entity cut',
      'entity seated',
      'lore cut',
      'lore seated',
    ])
  })
})

describe('pass-inject under a cascade', () => {
  const [cascadeOff, ...cascades] = INJECT_VARIANTS

  it.each(cascades)('$name injects what the cascade-off pass does', ({ light }) => {
    expect(light.params.keywordRetrieval.cascade).toBe(true)
    expect(light.keyword_injections).toEqual(cascadeOff.light.keyword_injections)
  })
})

describe('pass-inject-cascade-2-entity-only', () => {
  it('injects entity rows alone, seated and cut', () => {
    expect(ENTITY_ONLY.name).toBe('pass-inject-cascade-2-entity-only')
    expect(injectionMarks(ENTITY_ONLY.light)).toEqual(['entity cut', 'entity seated'])
  })
})

describe('pre-filtered', () => {
  const fixture = fixtureNamed(FIXTURES, 'pre-filtered')
  const tail = fixture.light.pools.happenings.filter((r) => r.drop_reason === 'pre_filtered')

  it('cuts a tail that stores no text or cost, one of whose rows carries a keyword hit', () => {
    expect(fixture.light.params.ranker.preFilterTopN).toBe(4)
    expect(fixture.light.funnels.happenings).toMatchObject({ pool_size: 8, pre_filtered_size: 4 })
    expect(tail).toHaveLength(4)
    expect(
      tail.every(
        (r) => r.mmr_rank === null && r.tokens_estimated === null && r.display_text === null,
      ),
    ).toBe(true)
    expect(tail.some((r) => r.kw_boost_value > 0)).toBe(true)
  })

  it('holds chapters and threads the cut never reaches', () => {
    const { chapters, threads } = fixture.light.pools
    expect(chapters.map((r) => [r.target_id, r.mmr_rank])).toEqual([
      ['ch_1', 0],
      ['ch_2', 1],
      ['ch_3', 2],
    ])
    expect(threads.map((r) => [r.target_id, r.mmr_rank])).toEqual([
      ['th_seal', 0],
      ['th_door', 1],
    ])
  })

  it('lifts both tail rows with a keyword hit into the kept set under a kwBoost of 0.6', () => {
    const kept = oracleRank(fixture, 'happenings', {
      params: { ...fixture.inputs.params, kwBoost: 0.6 },
    })
      .traces.filter((t) => t.mmrRank !== null)
      .map((t) => t.id)

    expect(tail.map((r) => r.target_id)).toEqual(expect.arrayContaining(['hp_4', 'hp_7']))
    expect(kept).toEqual(expect.arrayContaining(['hp_4', 'hp_7']))
  })
})

describe('saturated', () => {
  it('drops one row for its size and another for what was left', () => {
    const payload = fixtureNamed(FIXTURES, 'saturated').light
    expect([...new Set(payload.pools.happenings.map((r) => r.drop_reason))].sort()).toEqual([
      'candidate_too_large',
      'not_dropped',
      'over_budget',
    ])
  })
})

describe('two-trap', () => {
  const fixture = fixtureNamed(FIXTURES, 'two-trap')
  const payload = fixture.light
  const floor = payload.params.ranker.minScoreThreshold
  const bypassed = poolRow(payload, 'happenings', 'tw_bypassed')
  const rebound = poolRow(payload, 'happenings', 'tw_rebound')
  const byRank = [...payload.pools.happenings]
    .sort((a, b) => (a.mmr_rank ?? Infinity) - (b.mmr_rank ?? Infinity))
    .map((r) => r.target_id)

  it('ranks the rows in an order the pool does not hold them in', () => {
    expect(byRank).toEqual(['tw_bypassed', 'tw_rebound', 'tw_tail_a', 'tw_tail_b'])
    expect(payload.pools.happenings.map((r) => r.target_id)).not.toEqual(byRank)
  })

  it('seats the bypassed row it ranks first, below the floor', () => {
    expect(bypassed.bypass_triggered).toBe(true)
    expect(bypassed.mmr_score ?? Number.NaN).toBeLessThan(floor)
    expect(bypassed.drop_reason).toBe('not_dropped')
  })

  it('drops the next row although it scores above the floor and above the bypassed row', () => {
    expect(rebound.bypass_triggered).toBe(false)
    expect(rebound.mmr_score ?? Number.NaN).toBeGreaterThanOrEqual(floor)
    expect(rebound.mmr_score ?? Number.NaN).toBeGreaterThan(bypassed.mmr_score ?? Number.NaN)
    expect(rebound.drop_reason).toBe('below_threshold')
  })

  it('seats the rebound row under a threshold the bypassed row clears', () => {
    const lowered = oracleRank(fixture, 'happenings', {
      params: { ...fixture.inputs.params, minScoreThreshold: 0.04 },
    })
    expect(lowered.selected.map((r) => r.id)).toContain('tw_rebound')
  })
})

describe('unbypassed', () => {
  const { light } = fixtureNamed(FIXTURES, 'unbypassed')

  it('ranks over the three fixed queries and an emitted one', () => {
    expect(light.queries.map((q) => q.source)).toEqual([
      'user_action',
      'structural_digest',
      'piggyback_summary',
      'classifier_emitted',
    ])
  })

  it.each(['entities', 'lore'] as const)(
    'leaves four %s to the threshold, which drops the last',
    (type) => {
      const rows = light.pools[type]
      expect(rows.map((r) => r.bypass_triggered)).toEqual([false, false, false, false])
      expect(rows.map((r) => r.drop_reason)).toEqual([
        'not_dropped',
        'not_dropped',
        'not_dropped',
        'below_threshold',
      ])
    },
  )

  it('holds an aged entity, a pinned lore row and a keyword hit of each kind', () => {
    expect(idsWhere(light, 'entities', (r) => r.chapters_old > 0)).not.toEqual([])
    expect(idsWhere(light, 'lore', (r) => r.pin_signal > 0)).toEqual(['lo_gallery'])
    expect(idsWhere(light, 'entities', (r) => r.kw_boost_value > 0)).toEqual(['en_guild'])
    expect(idsWhere(light, 'lore', (r) => r.kw_boost_value > 0)).toEqual(['lo_seal'])
  })
})

describe('two-seats', () => {
  const { light } = fixtureNamed(FIXTURES, 'two-seats')
  const seats = light.keyword_injections

  it('seats two lore rows of different cost, within the share a pass may seat', () => {
    expect(seats.map((i) => [i.target_kind, i.target_id, i.seated])).toEqual([
      ['lore', 'lo_seat_toll', true],
      ['lore', 'lo_seat_ledger', true],
    ])
    const [toll, ledger] = seats.map((i) => i.tokens_estimated)
    expect(toll).toBeLessThan(ledger)
    const { retrievalBudgets, keywordRetrieval } = light.params
    expect(toll + ledger).toBeLessThanOrEqual(retrievalBudgets.lore * keywordRetrieval.budgetShare)
  })

  it('leaves room for the first ranked row and no token over', () => {
    expect(idsWhere(light, 'lore', (r) => r.selected)).toEqual(['lo_inventory'])
    expect(light.funnels.lore.tokens_used).toBe(light.funnels.lore.type_budget)
  })
})

describe('chapter-boost', () => {
  const fixture = fixtureNamed(FIXTURES, 'chapter-boost')
  const payload = fixture.light
  const chaptersUnder = (edit: Parameters<typeof oracleRank>[2]): string[] =>
    oracleRank(fixture, 'chapters', edit).selected.map((c) => c.id)

  it('seats two chapters and overflows the third', () => {
    expect(idsWhere(payload, 'chapters', (r) => r.selected)).toEqual(['ch_1', 'ch_2'])
    expect(poolRow(payload, 'chapters', 'ch_3').drop_reason).toBe('over_budget')
  })

  it('boosts the happenings inside the seated chapters and no other', () => {
    expect(idsWhere(payload, 'happenings', (r) => r.chapter_boost_applied)).toEqual([
      'hb_1',
      'hb_2',
    ])
  })

  it('moves the chapter set under a threshold of 0.5 or one more token, and keeps it at 0.35', () => {
    const { params, budgets } = fixture.inputs

    expect(chaptersUnder({ params: { ...params, minScoreThreshold: 0.5 } })).toEqual(['ch_1'])
    expect(chaptersUnder({ budget: budgets.chapters + 1 })).toEqual(['ch_1', 'ch_2', 'ch_3'])
    expect(chaptersUnder({ params: { ...params, minScoreThreshold: 0.35 } })).toEqual([
      'ch_1',
      'ch_2',
    ])
  })
})

// The simulator reads the captured cascade, so a fixture captured under the fixtures' boost
// default would silently turn every cascade case into a no-cascade one.
describe('the keyword setting each fixture captured', () => {
  const boost: StorySettings['keywordRetrieval'] = {
    mode: 'boost',
    budgetShare: 0.5,
    scanEntries: 1,
    cascade: false,
    cascadeMaxDepth: 2,
  }
  const inject: StorySettings['keywordRetrieval'] = { ...boost, mode: 'inject' }

  it.each([
    { fixture: fixtureNamed(FIXTURES, 'pass-boost'), expected: boost },
    { fixture: INJECT_VARIANTS[0], expected: inject },
    { fixture: INJECT_VARIANTS[1], expected: { ...inject, cascade: true } },
    { fixture: INJECT_VARIANTS[2], expected: { ...inject, cascade: true, cascadeMaxDepth: 1 } },
    { fixture: ENTITY_ONLY, expected: { ...inject, cascade: true } },
    { fixture: fixtureNamed(FIXTURES, 'pre-filtered'), expected: boost },
    { fixture: fixtureNamed(FIXTURES, 'saturated'), expected: boost },
    { fixture: fixtureNamed(FIXTURES, 'two-trap'), expected: boost },
    { fixture: fixtureNamed(FIXTURES, 'unbypassed'), expected: boost },
    { fixture: fixtureNamed(FIXTURES, 'two-seats'), expected: inject },
    { fixture: fixtureNamed(FIXTURES, 'chapter-boost'), expected: boost },
  ])('$fixture.name captured the setting it ran under, in both modes', ({ fixture, expected }) => {
    expect(fixture.light.params.keywordRetrieval).toEqual(expected)
    expect(fixture.deep.params.keywordRetrieval).toEqual(expected)
  })

  it('names inject on every fixture that holds keyword injections', () => {
    const injecting = FIXTURES.filter((f) => f.light.keyword_injections.length > 0)

    expect(injecting.length).toBeGreaterThan(0)
    for (const fixture of injecting) {
      expect(fixture.light.params.keywordRetrieval.mode, fixture.name).toBe('inject')
      expect(fixture.deep.params.keywordRetrieval.mode, fixture.name).toBe('inject')
    }
  })
})
