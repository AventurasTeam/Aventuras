import { describe, expect, it } from 'vitest'

import {
  buildFixtureCapture,
  captureRowOf,
} from '@/components/diagnostics/probe/fixtures/build-capture'
import { CAPTURES } from '@/components/diagnostics/probe/fixtures/captures'
import {
  CAPTURE_FAILURE_STAGES,
  type CaptureKeywordInjection,
  type ProbeCapturePayload,
  type StructuralFloorRow,
} from '@/lib/db'
import {
  RANKER_DEFAULTS,
  RETRIEVAL_TYPES,
  TYPE_OF_KIND,
  type CandidateKind,
  type RankerParams,
} from '@/lib/retrieval'
import { retrievalPartial } from '@/lib/retrieval/__tests__/outcome'

import {
  captureInput,
  failureCapture,
  packedRow,
  successCapture,
  without,
} from './__tests__/fixtures'
import { compressPayload } from './compress'
import { buildCapturePayload } from './payload'
import { decodeCapture } from './read'
import {
  assertCaptureShape,
  assertRankerParams,
  CaptureShapeError,
  RankerParamsError,
} from './validate'

function captureError(fn: () => void): RankerParamsError {
  try {
    fn()
  } catch (error) {
    if (error instanceof RankerParamsError) return error
    throw error
  }
  throw new Error('expected fn to throw a RankerParamsError')
}

describe('assertRankerParams', () => {
  it('accepts the shipped defaults', () => {
    expect(() => assertRankerParams(RANKER_DEFAULTS)).not.toThrow()
  })

  it.each([
    ['lambdaDiv at 0 selects nothing silently', { lambdaDiv: 0 }],
    ['lambdaDiv above 1 inverts the diversity term', { lambdaDiv: 1.5 }],
    ['a negative tauRevive bypasses the decay model entirely', { tauRevive: -0.1 }],
    ['a negative kwBoost penalizes a keyword match', { kwBoost: -1 }],
    ['preFilterTopN at 0 keeps no candidates', { preFilterTopN: 0 }],
    [
      'a negative minScoreThreshold lets every candidate clear the floor',
      { minScoreThreshold: -0.1 },
    ],
    ['chapterBoost below 1 demotes a match instead of lifting it', { chapterBoost: 0.5 }],
    ['a fractional preFilterTopN silently truncates through slice', { preFilterTopN: 2.5 }],
  ])('rejects %s', (_label, patch) => {
    expect(() => assertRankerParams({ ...RANKER_DEFAULTS, ...patch })).toThrow(/ranker param/i)
  })

  // Neither comparison in inRange treats these as out-of-bounds: undefined
  // fails every `<`/`>` check, and Infinity clears every field whose upper
  // bound is itself Infinity. isFinite is the only clause that rejects them.
  it('rejects a missing tauRevive, which relational comparisons alone let through', () => {
    expect(() =>
      assertRankerParams({ ...RANKER_DEFAULTS, tauRevive: undefined } as unknown as RankerParams),
    ).toThrow(/ranker param/i)
  })

  it('rejects an infinite kwBoost, whose [0, Infinity] range has no finite upper bound to trip', () => {
    expect(() => assertRankerParams({ ...RANKER_DEFAULTS, kwBoost: Infinity })).toThrow(
      /ranker param/i,
    )
  })

  // A decoded capture reaches these through an unchecked cast, so a whole
  // record — or params itself — can genuinely be absent, not just a key
  // within one. Left unguarded these throw a raw TypeError instead of
  // RankerParamsError, which a caller catching the latter never sees.
  it('rejects an entirely missing lambda record, not a raw TypeError', () => {
    const error = captureError(() =>
      assertRankerParams({ ...RANKER_DEFAULTS, lambda: undefined } as unknown as RankerParams),
    )
    expect(error.field).toBe('lambda')
  })

  it('rejects an entirely missing weights record, not a raw TypeError', () => {
    const error = captureError(() =>
      assertRankerParams({ ...RANKER_DEFAULTS, weights: undefined } as unknown as RankerParams),
    )
    expect(error.field).toBe('weights')
  })

  it('rejects entirely undefined params, not a raw TypeError', () => {
    const error = captureError(() => assertRankerParams(undefined as unknown as RankerParams))
    expect(error.field).toBe('params')
  })

  it('rejects a negative per-type pinBoost, which inverts the pin', () => {
    const error = captureError(() =>
      assertRankerParams({
        ...RANKER_DEFAULTS,
        pinBoost: { ...RANKER_DEFAULTS.pinBoost, lore: -0.5 },
      }),
    )
    expect(error.field).toBe('pinBoost.lore')
  })

  it('rejects a negative per-type lambda, which turns decay into growth', () => {
    const error = captureError(() =>
      assertRankerParams({
        ...RANKER_DEFAULTS,
        lambda: { ...RANKER_DEFAULTS.lambda, happenings: -0.07 },
      }),
    )
    expect(error.field).toBe('lambda.happenings')
  })

  it('rejects a negative per-query weight, which can drive sim_blend negative', () => {
    const error = captureError(() =>
      assertRankerParams({
        ...RANKER_DEFAULTS,
        weights: { ...RANKER_DEFAULTS.weights, summary: -0.1 },
      }),
    )
    expect(error.field).toBe('weights.summary')
  })

  it('rejects a negative typeOverhead, which undercounts a candidate token cost', () => {
    const error = captureError(() =>
      assertRankerParams({
        ...RANKER_DEFAULTS,
        typeOverhead: { ...RANKER_DEFAULTS.typeOverhead, lore: -1 },
      }),
    )
    expect(error.field).toBe('typeOverhead.lore')
  })

  it('rejects a lambda record missing a type, which the ranker would read as NaN', () => {
    const { chapters, ...rest } = RANKER_DEFAULTS.lambda
    const error = captureError(() =>
      assertRankerParams({ ...RANKER_DEFAULTS, lambda: rest as unknown as RankerParams['lambda'] }),
    )
    expect(error.field).toBe('lambda.chapters')
  })

  it('rejects a pinBoost record missing a type', () => {
    const { entities, ...rest } = RANKER_DEFAULTS.pinBoost
    const error = captureError(() =>
      assertRankerParams({
        ...RANKER_DEFAULTS,
        pinBoost: rest as unknown as RankerParams['pinBoost'],
      }),
    )
    expect(error.field).toBe('pinBoost.entities')
  })

  it('rejects a typeOverhead record missing a type', () => {
    const { threads, ...rest } = RANKER_DEFAULTS.typeOverhead
    const error = captureError(() =>
      assertRankerParams({
        ...RANKER_DEFAULTS,
        typeOverhead: rest as unknown as RankerParams['typeOverhead'],
      }),
    )
    expect(error.field).toBe('typeOverhead.threads')
  })
})

describe('assertCaptureShape', () => {
  const FLOOR_ROW: StructuralFloorRow = {
    target_kind: 'entity',
    target_id: 'e_mira',
    display_name: 'Mira',
    source: 'scene_entity',
    tokens: 14,
  }

  const INJECTION: CaptureKeywordInjection = {
    target_kind: 'lore',
    target_id: 'lo_ledger',
    display_name: 'The tide ledger',
    terms: ['ledger'],
    tokens_estimated: 21,
    seated: true,
    priority: 0,
  }

  const succeeded = (): Record<string, unknown> => ({
    ...buildCapturePayload(captureInput()),
    structural_floor: [FLOOR_ROW],
  })

  const injecting = (rows: readonly unknown[]): Record<string, unknown> => ({
    ...succeeded(),
    keyword_injections: rows,
  })

  const KINDS = Object.keys(TYPE_OF_KIND) as CandidateKind[]

  // What each kind carries beside its scores, so a pool's row is one the writer could have built.
  const IDENTITY: Readonly<Record<CandidateKind, object>> = {
    entity: { entity_kind: 'character', status: 'active' },
    lore: {},
    happening: { common_knowledge: false },
    thread: { status: 'active' },
    chapter: { chapter_number: 3 },
  }

  const poolRow = (kind: CandidateKind, edit: object = {}): object => ({
    ...buildCapturePayload(captureInput()).pools.lore[0],
    target_kind: kind,
    ...IDENTITY[kind],
    ...edit,
  })

  const pooling = (kind: CandidateKind, rows: readonly unknown[]): Record<string, unknown> => {
    const payload = succeeded()
    return { ...payload, pools: { ...(payload.pools as object), [TYPE_OF_KIND[kind]]: rows } }
  }

  const withBudgets = (retrievalBudgets: unknown): Record<string, unknown> => {
    const payload = succeeded()
    return { ...payload, params: { ...(payload.params as object), retrievalBudgets } }
  }

  const failed = (): Record<string, unknown> => ({
    ...buildCapturePayload(
      captureInput({
        outcome: failureCapture(
          { reason: 'unexpected', detail: 'SQLITE_BUSY: database is locked' },
          retrievalPartial({ stage: 'knn' }),
        ),
      }),
    ),
    structural_floor: [FLOOR_ROW],
  })

  /** The stored capture opened: the same guard, on what the unpack gives back. */
  const opened = (payload: Record<string, unknown>) => {
    const bytes = compressPayload(payload as unknown as ProbeCapturePayload)
    return decodeCapture(packedRow(bytes))
  }

  it.each([
    ['a succeeded pass', succeeded],
    ['a failed pass', failed],
  ])('accepts %s with a well-formed floor row', (_label, build) => {
    const payload = build()

    expect(() => assertCaptureShape(payload)).not.toThrow()
    expect(opened(payload).id).toBe('pc_1')
  })

  it.each<[string, () => Record<string, unknown>]>([
    [
      'a zero-token floor row',
      () => ({ ...succeeded(), structural_floor: [{ ...FLOOR_ROW, tokens: 0 }] }),
    ],
    ['an empty floor', () => ({ ...succeeded(), structural_floor: [] })],
    [
      'a seated lore match beside a cut entity one that cost nothing',
      () =>
        injecting([
          INJECTION,
          { ...INJECTION, target_kind: 'entity', seated: false, tokens_estimated: 0 },
        ]),
    ],
    ...KINDS.map((kind): [string, () => Record<string, unknown>] => [
      `the ${TYPE_OF_KIND[kind]} pool holding its own kind`,
      () => pooling(kind, [poolRow(kind)]),
    ]),
  ])('accepts %s', (_label, build) => {
    const payload = build()

    expect(() => assertCaptureShape(payload)).not.toThrow()
    expect(opened(payload).id).toBe('pc_1')
  })

  it.each<[string, () => Record<string, unknown>, RegExp]>([
    [
      'an unknown reason',
      () => ({ ...failed(), failure_reason: 'quota' }),
      /failure_reason must be one of/,
    ],
    [
      'an unknown stage',
      () => ({ ...failed(), failure_stage: 'ranking' }),
      /failure_stage must be one of/,
    ],
    [
      'a non-string detail',
      () => ({ ...failed(), failure_detail: 42 }),
      /failure_detail must be a string or null/,
    ],
    [
      'a reason set with a null stage',
      () => ({ ...failed(), failure_stage: null }),
      /all null or all set/,
    ],
    [
      'a detail set on a succeeded pass',
      () => ({ ...succeeded(), failure_detail: 'stray' }),
      /all null or all set/,
    ],
    [
      'a payload with no failure_stage key',
      () => without(failed(), 'failure_stage'),
      /failure_stage must be one of/,
    ],
    [
      'a payload with no failure_reason key',
      () => without(failed(), 'failure_reason'),
      /failure_reason must be one of/,
    ],
    [
      'a payload with no failure_detail key',
      () => without(failed(), 'failure_detail'),
      /failure_detail must be a string or null, got undefined/,
    ],
    [
      'a payload with no structural_floor key',
      () => without(succeeded(), 'structural_floor'),
      /structural_floor must be an array, got undefined/,
    ],
    [
      'a floor that is not an array',
      () => ({ ...succeeded(), structural_floor: {} }),
      /structural_floor must be an array/,
    ],
    [
      'a floor row that is not an object',
      () => ({ ...succeeded(), structural_floor: ['Mira'] }),
      /structural_floor\[0\] must be an object/,
    ],
    [
      'a floor row with no target_kind',
      () => ({ ...succeeded(), structural_floor: [without(FLOOR_ROW, 'target_kind')] }),
      /structural_floor\[0\]\.target_kind must be one of entity, lore, thread, got undefined/,
    ],
    [
      'a floor row with no target_id',
      () => ({ ...succeeded(), structural_floor: [without(FLOOR_ROW, 'target_id')] }),
      /structural_floor\[0\]\.target_id must be a string/,
    ],
    [
      'a floor row with no display_name',
      () => ({ ...succeeded(), structural_floor: [without(FLOOR_ROW, 'display_name')] }),
      /structural_floor\[0\]\.display_name must be a string/,
    ],
    [
      'a floor row with no source',
      () => ({ ...succeeded(), structural_floor: [without(FLOOR_ROW, 'source')] }),
      /structural_floor\[0\]\.source must be one of/,
    ],
    [
      'a floor row with an unknown source',
      () => ({ ...succeeded(), structural_floor: [{ ...FLOOR_ROW, source: 'pinned' }] }),
      /structural_floor\[0\]\.source must be one of/,
    ],
    [
      'a floor row with negative tokens',
      () => ({ ...succeeded(), structural_floor: [{ ...FLOOR_ROW, tokens: -1 }] }),
      /structural_floor\[0\]\.tokens must be a finite non-negative number/,
    ],
    [
      'a floor row with string tokens',
      () => ({ ...succeeded(), structural_floor: [{ ...FLOOR_ROW, tokens: '14' }] }),
      /structural_floor\[0\]\.tokens must be a finite non-negative number, got "14"/,
    ],
    [
      'a second floor row with an unknown source',
      () => ({
        ...succeeded(),
        structural_floor: [FLOOR_ROW, { ...FLOOR_ROW, source: 'pinned' }],
      }),
      /structural_floor\[1\]\.source must be one of/,
    ],
    ...KINDS.flatMap((kind): [string, () => Record<string, unknown>, RegExp][] => {
      const at = `pools\\.${TYPE_OF_KIND[kind]}\\[0\\]`
      const other = kind === 'lore' ? 'thread' : 'lore'
      return [
        [
          `the ${TYPE_OF_KIND[kind]} pool holding a ${other} row`,
          () => pooling(kind, [poolRow(other)]),
          new RegExp(`${at}\\.target_kind must be ${kind}, got "${other}"`),
        ],
        [
          `the ${TYPE_OF_KIND[kind]} pool holding a row with no target_id`,
          () => pooling(kind, [poolRow(kind, { target_id: undefined })]),
          new RegExp(`${at}\\.target_id must be a string, got undefined`),
        ],
        [
          `the ${TYPE_OF_KIND[kind]} pool holding a row with no display_name`,
          () => pooling(kind, [poolRow(kind, { display_name: undefined })]),
          new RegExp(`${at}\\.display_name must be a string, got undefined`),
        ],
      ]
    }),
    [
      'a null pool row',
      () => pooling('lore', [null]),
      /pools\.lore\[0\] must be an object, got null/,
    ],
    [
      'a pool row of an unknown kind',
      () => pooling('entity', [poolRow('entity', { target_kind: 'npc' })]),
      /pools\.entities\[0\]\.target_kind must be entity, got "npc"/,
    ],
    [
      'a pool row with no target_kind',
      () => pooling('entity', [poolRow('entity', { target_kind: undefined })]),
      /pools\.entities\[0\]\.target_kind must be entity, got undefined/,
    ],
    [
      'a second pool row whose target_id is null',
      () => pooling('chapter', [poolRow('chapter'), poolRow('chapter', { target_id: null })]),
      /pools\.chapters\[1\]\.target_id must be a string, got null/,
    ],
    [
      'params with no retrievalBudgets key',
      () => withBudgets(undefined),
      /params\.retrievalBudgets must be an object, got undefined/,
    ],
    [
      'null retrievalBudgets',
      () => withBudgets(null),
      /params\.retrievalBudgets must be an object, got null/,
    ],
    [
      'a payload with no funnels key',
      () => without(succeeded(), 'funnels'),
      /funnels must be an object, got undefined/,
    ],
    ...RETRIEVAL_TYPES.map((type): [string, () => Record<string, unknown>, RegExp] => [
      `funnels with no ${type}`,
      () => {
        const payload = succeeded()
        return { ...payload, funnels: without(payload.funnels as object, type) }
      },
      new RegExp(`funnels\\.${type} must be an object, got undefined`),
    ]),
    [
      'a null injection',
      () => injecting([null]),
      /keyword_injections\[0\] must be an object, got null/,
    ],
    [
      'an injection with no target_kind',
      () => injecting([without(INJECTION, 'target_kind')]),
      /keyword_injections\[0\]\.target_kind must be one of entity, lore, got undefined/,
    ],
    [
      'an injection of a kind keyword matching never seats',
      () => injecting([{ ...INJECTION, target_kind: 'thread' }]),
      /keyword_injections\[0\]\.target_kind must be one of entity, lore, got "thread"/,
    ],
    [
      'an injection with no seated flag',
      () => injecting([without(INJECTION, 'seated')]),
      /keyword_injections\[0\]\.seated must be a boolean, got undefined/,
    ],
    [
      'an injection with no tokens_estimated',
      () => injecting([without(INJECTION, 'tokens_estimated')]),
      /keyword_injections\[0\]\.tokens_estimated must be a finite non-negative number, got undefined/,
    ],
    [
      'an injection whose tokens_estimated is null',
      () => injecting([{ ...INJECTION, tokens_estimated: null }]),
      /keyword_injections\[0\]\.tokens_estimated must be a finite non-negative number, got null/,
    ],
    [
      'an injection with negative tokens_estimated',
      () => injecting([{ ...INJECTION, tokens_estimated: -5 }]),
      /keyword_injections\[0\]\.tokens_estimated must be a finite non-negative number, got -5/,
    ],
    ...(['target_id', 'display_name'] as const).flatMap((key) =>
      [true, false].map((seated): [string, () => Record<string, unknown>, RegExp] => [
        `a ${seated ? 'seated' : 'cut'} injection with no ${key}`,
        () => injecting([{ ...INJECTION, seated, [key]: undefined }]),
        new RegExp(`keyword_injections\\[0\\]\\.${key} must be a string, got undefined`),
      ]),
    ),
    [
      'an injection whose target_id is null',
      () => injecting([{ ...INJECTION, target_id: null }]),
      /keyword_injections\[0\]\.target_id must be a string, got null/,
    ],
    [
      'an injection whose display_name is a number',
      () => injecting([{ ...INJECTION, display_name: 7 }]),
      /keyword_injections\[0\]\.display_name must be a string, got number/,
    ],
    [
      'a second injection with no seated flag',
      () => injecting([INJECTION, { ...INJECTION, seated: undefined }]),
      /keyword_injections\[1\]\.seated must be a boolean/,
    ],
  ])('refuses %s, stored or not', (_label, build, message) => {
    const payload = build()

    expect(() => assertCaptureShape(payload)).toThrow(CaptureShapeError)
    expect(() => assertCaptureShape(payload)).toThrow(message)
    expect(() => opened(payload)).toThrow(CaptureShapeError)
    expect(() => opened(payload)).toThrow(message)
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'capture'],
  ])('refuses a whole payload of type %s', (type, payload) => {
    expect(() => assertCaptureShape(payload)).toThrow(CaptureShapeError)
    expect(() => assertCaptureShape(payload)).toThrow(`root must be an object, got ${type}`)
  })

  // The refusal table matches by pattern; this pins the value a refusal shows.
  it.each<[string, () => Record<string, unknown>, string]>([
    ['a failure_reason', () => ({ ...failed(), failure_reason: 'quota' }), 'got "quota"'],
    ['a failure_stage', () => ({ ...failed(), failure_stage: 42 }), 'got 42'],
    ['an object failure_reason', () => ({ ...failed(), failure_reason: {} }), 'got object'],
  ])('names the value it refused for %s', (_label, build, shownAs) => {
    expect(() => assertCaptureShape(build())).toThrow(shownAs)
  })

  // JSON flattens NaN and Infinity to null before a capture is stored, so these
  // only reach the guard in memory and cannot go through the list path.
  it.each<[string, number, RegExp]>([
    [
      'NaN',
      Number.NaN,
      /structural_floor\[0\]\.tokens must be a finite non-negative number, got NaN/,
    ],
    [
      'Infinity',
      Number.POSITIVE_INFINITY,
      /structural_floor\[0\]\.tokens must be a finite non-negative number, got Infinity/,
    ],
  ])('refuses %s tokens on the payload itself', (_label, tokens, message) => {
    expect(() =>
      assertCaptureShape({ ...succeeded(), structural_floor: [{ ...FLOOR_ROW, tokens }] }),
    ).toThrow(CaptureShapeError)
    expect(() =>
      assertCaptureShape({ ...succeeded(), structural_floor: [{ ...FLOOR_ROW, tokens }] }),
    ).toThrow(message)
  })

  // Guard order: queries, pools and candidates report first, then failure fields, then the floor.
  it.each<[string, (payload: Record<string, unknown>) => Record<string, unknown>, RegExp]>([
    [
      'a short query stack',
      (p) => ({ ...p, queries: [] }),
      /queries must carry at least the three fixed query slots/,
    ],
    [
      'a missing pool key',
      (p) => ({ ...p, pools: without(p.pools as object, 'entities') }),
      /pools\.entities must be an array/,
    ],
    [
      'a malformed pool candidate',
      (p) => {
        const pools = p.pools as Record<string, unknown[]>
        const [first, ...rest] = pools.lore as Record<string, unknown>[]
        return { ...p, pools: { ...pools, lore: [{ ...first, sims: [] }, ...rest] } }
      },
      /pools\.lore\[0\]\.sims must carry one value per query/,
    ],
    ['a bad failure_reason', (p) => p, /failure_reason must be one of/],
    ['a bad floor', (p) => ({ ...p, failure_reason: null }), /structural_floor must be an array/],
  ])('reports %s before anything checked after it', (_label, breakPayload, message) => {
    const payload = breakPayload({
      ...withBudgets(null),
      failure_reason: 'quota',
      structural_floor: 'none',
      funnels: null,
      keyword_injections: [null],
    })

    expect(() => assertCaptureShape(payload)).toThrow(message)
  })

  describe('what a screen reads', () => {
    /** A row of every kind, a floor row and a keyword match, so each field below has a place. */
    const whole = (): Record<string, unknown> => ({
      ...injecting([INJECTION]),
      pools: Object.fromEntries(KINDS.map((kind) => [TYPE_OF_KIND[kind], [poolRow(kind)]])),
    })

    /** `payload` with the value at `field` replaced; `undefined` drops its key, as JSON does. */
    function withField(
      payload: Record<string, unknown>,
      field: string,
      value: unknown,
    ): Record<string, unknown> {
      const copy = structuredClone(payload)
      const path = field.replaceAll(/\[(\d+)\]/g, '.$1').split('.')
      const key = path[path.length - 1]
      let at = copy
      for (const step of path.slice(0, -1)) at = at[step] as Record<string, unknown>
      if (value === undefined) delete at[key]
      else at[key] = value
      return copy
    }

    function shapeError(payload: unknown): CaptureShapeError {
      try {
        assertCaptureShape(payload)
      } catch (error) {
        if (error instanceof CaptureShapeError) return error
        throw error
      }
      throw new Error('expected a CaptureShapeError')
    }

    // Each field as the refusal has to name it, with a value of the wrong type or outside its set.
    const DAMAGED: readonly (readonly [field: string, wrong: unknown])[] = [
      ['capture_mode', 'medium'],
      ['scan_text', 7],
      ['prompt_buffer_tokens', -1],
      ['entry_number', '12'],
      ['chapter_number', null],
      ['action_excerpt', null],
      ['embedding_model_id', 7],
      ['tokenizer', 'o200k_base'],
      ['tokenizer.encoding', 7],
      ['tokenizer.version', null],
      ['params.fullChapterInBuffer', 'yes'],
      ['params.partialChapterBuffer', null],
      ['params.protectedBuffer', '200'],
      ['params.keywordRetrieval.mode', 'embed'],
      ['params.keywordRetrieval.budgetShare', null],
      ['params.keywordRetrieval.scanEntries', '1'],
      ['stale_counts', []],
      ['stale_counts.entities', -1],
      ['stale_counts.lore', null],
      ['stale_counts.happenings', '3'],
      ['stale_counts.threads', -1],
      ['stale_counts.chapters', null],
      ['queries[0].text', null],
      ['queries[2].text', 7],
      ['queries[0].token_count', -1],
      ['queries[0].source', 'prose_extract'],
      ['pools.lore[0].drop_reason', 'lost'],
      ['pools.lore[0].sim_blend', null],
      ['pools.lore[0].recency_factor', '1'],
      ['pools.lore[0].pin_signal', null],
      ['pools.lore[0].chapters_old', null],
      ['pools.lore[0].kw_boost_value', '0.1'],
      ['pools.lore[0].final_score', null],
      ['pools.lore[0].mmr_score', '0.3'],
      ['pools.lore[0].mmr_rank', 3.5],
      ['pools.lore[0].mmr_rank', -1],
      ['pools.lore[0].mmr_rank', '0'],
      ['pools.lore[0].selected', 1],
      ['pools.lore[0].bypass_triggered', null],
      ['pools.lore[0].chapter_boost_applied', 'no'],
      ['pools.lore[0].keyword_hit', 1],
      ['pools.lore[0].display_text', 7],
      ['pools.lore[0].tokens_estimated', -14],
      ['pools.entities[0].final_score', null],
      ['pools.happenings[0].final_score', null],
      ['pools.threads[0].final_score', null],
      ['pools.chapters[0].final_score', null],
      ['pools.entities[0].entity_kind', 'npc'],
      ['pools.entities[0].status', 'resolved'],
      ['pools.threads[0].status', 'staged'],
      ['pools.chapters[0].chapter_number', '3'],
      ['pools.happenings[0].common_knowledge', null],
      ['keyword_injections[0].terms', 'ledger'],
      ['keyword_injections[0].terms[0]', 7],
      ['keyword_injections[0].priority', null],
      ['structural_floor[0].target_kind', 'happening'],
      ...RETRIEVAL_TYPES.flatMap((type): (readonly [string, unknown])[] => [
        [`funnels.${type}.pool_size`, -1],
        [`funnels.${type}.pre_filtered_size`, null],
        [`funnels.${type}.selected_count`, '4'],
        [`funnels.${type}.tokens_used`, null],
        [`funnels.${type}.type_budget`, -5],
      ]),
    ]
    // An array's element has no key to be absent by.
    const KEYED = [...new Set(DAMAGED.map(([field]) => field))].filter((f) => !f.endsWith(']'))

    it('accepts a payload with one row of every kind, which the cases below damage', () => {
      expect(() => assertCaptureShape(whole())).not.toThrow()
    })

    it.each(KEYED)('refuses a payload with no %s, by that name', (field) => {
      expect(shapeError(withField(whole(), field, undefined)).field).toBe(field)
    })

    it.each(DAMAGED)('refuses %s holding %j, by its name', (field, wrong) => {
      expect(shapeError(withField(whole(), field, wrong)).field).toBe(field)
    })

    it.each([
      ['embedding_model_id'],
      ['pools.lore[0].mmr_score'],
      ['pools.lore[0].mmr_rank'],
      ['pools.lore[0].display_text'],
      ['pools.lore[0].tokens_estimated'],
    ])('accepts a null %s, which says something', (field) => {
      expect(() => assertCaptureShape(withField(whole(), field, null))).not.toThrow()
    })

    it.each(RETRIEVAL_TYPES)(
      'refuses a capture with no %s budget, and opens a null one',
      (type) => {
        const field = `params.retrievalBudgets.${type}`

        expect(shapeError(withField(whole(), field, undefined)).field).toBe(field)
        // An edit can repair a bad budget; it can't supply a key the simulator's merge never walks.
        expect(opened(withField(whole(), field, null)).id).toBe('pc_1')
      },
    )

    describe('a budget the pass ran under', () => {
      /** A healthy entities pool beside a lore one under `budget`, as the ranker writes both. */
      const written = (budget: number | null): ProbeCapturePayload =>
        buildFixtureCapture({
          budgets: { lore: budget as number },
          rows: {
            entities: [{ id: 'en_near', name: 'Vael', sims: [0.72, 0.68, 0.7] }],
            lore: [{ id: 'lo_near', name: 'The tide ledgers', sims: [0.72, 0.68, 0.7] }],
          },
        })
      // Packed and decoded: what storage leaves of a figure is what the guard reads.
      const opened = (budget: number | null): ProbeCapturePayload =>
        decodeCapture(captureRowOf(written(budget))).payload

      describe.each<[string, number | null, number | null, number | null, number | null]>([
        ['NaN', Number.NaN, null, null, null],
        ['null', null, null, 0, null],
        ['negative', -5, -5, 0, -5],
      ])('a %s lore budget', (_label, budget, param, used, typeBudget) => {
        const stored = (): Record<string, unknown> => ({ ...opened(budget) })

        it('opens with what the ranker wrote under it', () => {
          const payload = opened(budget)

          expect(payload.params.retrievalBudgets.lore).toBe(param)
          expect(payload.funnels.lore.tokens_used).toBe(used)
          expect(payload.funnels.lore.type_budget).toBe(typeBudget)
        })

        // Entities stand before lore in the walk and threads after it.
        it.each<[string, unknown]>([
          ['funnels.entities.type_budget', null],
          ['funnels.entities.type_budget', -5],
          ['funnels.entities.tokens_used', null],
          ['funnels.entities.tokens_used', -5],
          ['funnels.threads.type_budget', null],
          ['funnels.threads.tokens_used', -5],
        ])('still refuses %s holding %j', (field, wrong) => {
          expect(shapeError(withField(stored(), field, wrong)).field).toBe(field)
        })

        it.each<[string, unknown]>([
          ['funnels.lore.type_budget', '5'],
          ['funnels.lore.type_budget', {}],
          ['funnels.lore.type_budget', undefined],
          ['funnels.lore.tokens_used', '5'],
          ['funnels.lore.tokens_used', {}],
          ['funnels.lore.tokens_used', undefined],
          ['funnels.lore.pool_size', null],
          ['funnels.lore.pre_filtered_size', -1],
          ['funnels.lore.selected_count', null],
          ['params.retrievalBudgets.lore', undefined],
        ])('refuses %s holding %j all the same', (field, wrong) => {
          expect(shapeError(withField(stored(), field, wrong)).field).toBe(field)
        })
      })

      // 0 is a budget like any other: nothing under it excuses a figure.
      it.each(['funnels.lore.type_budget', 'funnels.lore.tokens_used'])(
        'holds %s to a figure under a budget of 0',
        (field) => {
          const payload = { ...opened(0) }

          expect(shapeError(withField(payload, field, null)).field).toBe(field)
          expect(shapeError(withField(payload, field, -5)).field).toBe(field)
        },
      )
    })

    describe('the query list', () => {
      const EMITTED = {
        text: 'Who keeps the tide ledger?',
        token_count: 6,
        source: 'classifier_emitted',
        redundancy: 0.2,
        redundancy_k: 10,
      }

      const asking = (emitted: readonly object[]): Record<string, unknown> => {
        const payload = whole()
        const queries = [...(payload.queries as object[]), ...emitted]
        const pools = Object.entries(payload.pools as Record<string, object[]>)
        return {
          ...payload,
          queries,
          pools: Object.fromEntries(
            pools.map(([type, rows]) => [
              type,
              rows.map((row) => ({ ...row, sims: queries.map(() => null) })),
            ]),
          ),
        }
      }

      it('accepts three emitted queries and refuses a fourth', () => {
        expect(() => assertCaptureShape(asking([EMITTED, EMITTED, EMITTED]))).not.toThrow()

        const error = shapeError(asking([EMITTED, EMITTED, EMITTED, EMITTED]))
        expect(error.field).toBe('queries')
        expect(error.message).toContain('must carry at most 3 emitted queries, got 4')
      })

      it('refuses the fixed three out of their order', () => {
        const [action, digest, summary] = whole().queries as object[]
        const error = shapeError({ ...whole(), queries: [action, summary, digest] })

        expect(error.field).toBe('queries[1].source')
        expect(error.message).toContain('must be structural_digest, got "piggyback_summary"')
      })

      it('refuses a fixed query after the third', () => {
        const error = shapeError(asking([EMITTED, { ...EMITTED, source: 'user_action' }]))

        expect(error.field).toBe('queries[4].source')
        expect(error.message).toContain('must be classifier_emitted, got "user_action"')
      })

      // Canon wants such a capture to open and its line to say what is wrong with it.
      it.each([
        ['a ratio over 1', { redundancy: 1.2 }],
        ['half a pair', { redundancy: null }],
        ['a k of 40', { redundancy_k: 40 }],
      ])('opens a capture whose redundancy holds %s', (_label, over) => {
        expect(opened(asking([{ ...EMITTED, ...over }])).id).toBe('pc_1')
      })
    })

    // The writer's own payloads: a check too strict for a real pass shows here.
    it.each<[string, () => ProbeCapturePayload]>([
      ['a light pass', () => CAPTURES.light()],
      ['a deep pass', () => CAPTURES.deep()],
      ['one with every kind of row', () => CAPTURES.scored()],
      ['a cascade with cut matches', () => CAPTURES.keyword()],
      ['a first turn with empty pools', () => CAPTURES.firstTurn()],
      ['a pool past the pre-filter', () => CAPTURES.preFilterTail()],
      ['a budget of 0', () => CAPTURES.zeroBudget()],
      // Bad pairs on Q1 and on every Q4: `redundancy` stays a number or null and no more.
      ['redundancy pairs that are no pair', () => CAPTURES.invalidRedundancy()],
      ['redundancy pairs whose count is wrong', () => CAPTURES.invalidCounts()],
      ['a failure after every type was ranked', () => CAPTURES.failedAfterRanking()],
      ...CAPTURE_FAILURE_STAGES.map((stage): [string, () => ProbeCapturePayload] => [
        `a pass failed at ${stage}`,
        () => CAPTURES.failedAt(stage),
      ]),
    ])('accepts what the writer builds for %s', (_label, build) => {
      expect(() => assertCaptureShape(build())).not.toThrow()
    })

    describe("a deep capture's vectors", () => {
      const VECTOR = 'pools.lore[0].vector'
      const deep = (): Record<string, unknown> => ({
        ...buildCapturePayload(captureInput({ outcome: successCapture(undefined, 'deep') })),
      })

      it.each<[string, unknown]>([
        ['no', undefined],
        ['a null', null],
        ['an empty', ''],
        ['a number-array', [1, 0]],
      ])('refuses a row with %s vector', (_label, vector) => {
        expect(shapeError(withField(deep(), VECTOR, vector)).field).toBe(VECTOR)
      })

      // A replay refuses it by the row's id; inspect reads no vector, so the capture stays readable.
      it("opens a capture whose vector isn't base64, decoding none", () => {
        expect(opened(withField(deep(), VECTOR, '!!!!')).id).toBe('pc_1')
      })

      it('asks a light capture for none', () => {
        expect(whole()).toMatchObject({ capture_mode: 'light' })
        expect(() => assertCaptureShape(whole())).not.toThrow()
      })
    })

    // A replay can lift any row of a deep pool into the ranking, and seats it at this cost.
    describe("a deep capture's text and cost", () => {
      const deep = (): Record<string, unknown> => ({
        ...buildCapturePayload(captureInput({ outcome: successCapture(undefined, 'deep') })),
      })

      it.each(['pools.lore[0].display_text', 'pools.lore[0].tokens_estimated'])(
        'refuses a null %s, which a light row can hold',
        (field) => {
          expect(shapeError(withField(deep(), field, null)).field).toBe(field)
        },
      )
    })
  })
})

describe('assertCaptureShape — the keyword settings', () => {
  const built = buildCapturePayload(captureInput())
  const { keywordRetrieval, ...paramsWithout } = built.params
  const withKeyword = (edit: object): object => ({
    ...paramsWithout,
    keywordRetrieval: { ...keywordRetrieval, ...edit },
  })
  const DEPTH = 'params.keywordRetrieval.cascadeMaxDepth must be an integer of at least 1'

  it.each<[string, object, string]>([
    [
      'no keywordRetrieval',
      paramsWithout,
      'params.keywordRetrieval must be an object, got undefined',
    ],
    [
      'a null keywordRetrieval',
      { ...paramsWithout, keywordRetrieval: null },
      'params.keywordRetrieval must be an object, got null',
    ],
    [
      'an array keywordRetrieval',
      { ...paramsWithout, keywordRetrieval: [] },
      'params.keywordRetrieval must be an object, got array',
    ],
    [
      'a bare mode as keywordRetrieval',
      { ...paramsWithout, keywordRetrieval: 'boost' },
      'params.keywordRetrieval must be an object, got string',
    ],
    [
      'no cascade',
      withKeyword({ cascade: undefined }),
      'params.keywordRetrieval.cascade must be a boolean, got undefined',
    ],
    [
      'a string cascade',
      withKeyword({ cascade: 'true' }),
      'params.keywordRetrieval.cascade must be a boolean, got string',
    ],
    ['no cascadeMaxDepth', withKeyword({ cascadeMaxDepth: undefined }), `${DEPTH}, got undefined`],
    ['a string cascadeMaxDepth', withKeyword({ cascadeMaxDepth: '2' }), `${DEPTH}, got "2"`],
    ['a fractional cascadeMaxDepth', withKeyword({ cascadeMaxDepth: 1.5 }), `${DEPTH}, got 1.5`],
    ['a zero cascadeMaxDepth', withKeyword({ cascadeMaxDepth: 0 }), `${DEPTH}, got 0`],
  ])('refuses a payload whose params carry %s, stored or not', (_label, params, message) => {
    const payload = { ...built, params }

    expect(() => assertCaptureShape(payload)).toThrow(CaptureShapeError)
    expect(() => assertCaptureShape(payload)).toThrow(message)
    const bytes = compressPayload(payload as unknown as ProbeCapturePayload)
    const row = packedRow(bytes)
    expect(() => decodeCapture(row)).toThrow(CaptureShapeError)
    expect(() => decodeCapture(row)).toThrow(message)
  })

  // The params record is proven first, or a null one would reach the read as a TypeError.
  it('reports a null params record as such', () => {
    const payload = { ...built, params: null }

    expect(() => assertCaptureShape(payload)).toThrow(CaptureShapeError)
    expect(() => assertCaptureShape(payload)).toThrow('params must be an object, got null')
  })

  it('accepts the payload buildCapturePayload writes', () => {
    expect(() => assertCaptureShape(buildCapturePayload(captureInput()))).not.toThrow()
  })

  it('accepts a cascade at the shallowest depth the settings allow', () => {
    const payload = { ...built, params: withKeyword({ cascade: true, cascadeMaxDepth: 1 }) }

    expect(() => assertCaptureShape(payload)).not.toThrow()
  })
})
