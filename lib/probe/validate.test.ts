import { describe, expect, it } from 'vitest'

import {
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

import { captureInput, failureCapture } from './__tests__/fixtures'
import { compressPayload } from './compress'
import { buildCapturePayload } from './payload'
import { decodeCaptures } from './read'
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

  const poolRow = (kind: CandidateKind, edit: object = {}): object => ({
    ...buildCapturePayload(captureInput()).pools.lore[0],
    target_kind: kind,
    ...edit,
  })

  const pooling = (kind: CandidateKind, rows: readonly object[]): Record<string, unknown> => {
    const payload = succeeded()
    return { ...payload, pools: { ...(payload.pools as object), [TYPE_OF_KIND[kind]]: rows } }
  }

  const withFunnels = (
    edit: (funnels: Record<string, unknown>) => Record<string, unknown>,
  ): Record<string, unknown> => {
    const payload = succeeded()
    return { ...payload, funnels: edit({ ...(payload.funnels as Record<string, unknown>) }) }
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

  // The list path: a refused payload stays listed, and deletable, as corrupt.
  const listed = (payload: Record<string, unknown>) => {
    const bytes = compressPayload(payload as unknown as ProbeCapturePayload)
    return decodeCaptures([['pc_1', 'br_a', 1000, 'light', null, 100, bytes]])
  }

  it.each([
    ['a succeeded pass', succeeded],
    ['a failed pass', failed],
  ])('accepts %s with a well-formed floor row', (_label, build) => {
    const payload = build()

    expect(() => assertCaptureShape(payload)).not.toThrow()
    expect(listed(payload).ok).toHaveLength(1)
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
    expect(listed(payload).ok).toHaveLength(1)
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
      () => {
        const { failure_stage: _, ...rest } = failed()
        return rest
      },
      /failure_stage must be one of/,
    ],
    [
      'a payload with no failure_reason key',
      () => {
        const { failure_reason: _, ...rest } = failed()
        return rest
      },
      /failure_reason must be one of/,
    ],
    [
      'a payload with no failure_detail key',
      () => {
        const { failure_detail: _, ...rest } = failed()
        return rest
      },
      /failure_detail must be a string or null, got undefined/,
    ],
    [
      'a payload with no structural_floor key',
      () => {
        const { structural_floor: _, ...rest } = succeeded()
        return rest
      },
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
      () => {
        const { target_kind: _, ...row } = FLOOR_ROW
        return { ...succeeded(), structural_floor: [row] }
      },
      /structural_floor\[0\]\.target_kind must be a string/,
    ],
    [
      'a floor row with no target_id',
      () => {
        const { target_id: _, ...row } = FLOOR_ROW
        return { ...succeeded(), structural_floor: [row] }
      },
      /structural_floor\[0\]\.target_id must be a string/,
    ],
    [
      'a floor row with no display_name',
      () => {
        const { display_name: _, ...row } = FLOOR_ROW
        return { ...succeeded(), structural_floor: [row] }
      },
      /structural_floor\[0\]\.display_name must be a string/,
    ],
    [
      'a floor row with no source',
      () => {
        const { source: _, ...row } = FLOOR_ROW
        return { ...succeeded(), structural_floor: [row] }
      },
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
      () => {
        const { funnels: _, ...rest } = succeeded()
        return rest
      },
      /funnels must be an object, got undefined/,
    ],
    ...RETRIEVAL_TYPES.map((type): [string, () => Record<string, unknown>, RegExp] => [
      `funnels with no ${type}`,
      () =>
        withFunnels((funnels) => {
          delete funnels[type]
          return funnels
        }),
      new RegExp(`funnels\\.${type} must be an object, got undefined`),
    ]),
    [
      'a null injection',
      () => injecting([null]),
      /keyword_injections\[0\] must be an object, got null/,
    ],
    [
      'an injection with no target_kind',
      () => {
        const { target_kind: _, ...row } = INJECTION
        return injecting([row])
      },
      /keyword_injections\[0\]\.target_kind must be one of entity, lore, got undefined/,
    ],
    [
      'an injection of a kind keyword matching never seats',
      () => injecting([{ ...INJECTION, target_kind: 'thread' }]),
      /keyword_injections\[0\]\.target_kind must be one of entity, lore, got "thread"/,
    ],
    [
      'an injection with no seated flag',
      () => {
        const { seated: _, ...row } = INJECTION
        return injecting([row])
      },
      /keyword_injections\[0\]\.seated must be a boolean, got undefined/,
    ],
    [
      'an injection with no tokens_estimated',
      () => {
        const { tokens_estimated: _, ...row } = INJECTION
        return injecting([row])
      },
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
  ])('refuses %s, into the corrupt lane', (_label, build, message) => {
    const payload = build()

    expect(() => assertCaptureShape(payload)).toThrow(CaptureShapeError)
    expect(() => assertCaptureShape(payload)).toThrow(message)
    const { ok, corrupt } = listed(payload)
    expect(ok).toEqual([])
    expect(corrupt).toHaveLength(1)
    expect(corrupt[0].error).toBeInstanceOf(CaptureShapeError)
    expect(corrupt[0].error.message).toMatch(message)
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
      (p) => {
        const { entities: _, ...pools } = p.pools as Record<string, unknown>
        return { ...p, pools }
      },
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
  ])(
    'refuses a payload whose params carry %s, into the corrupt lane',
    (_label, params, message) => {
      const payload = { ...built, params }

      expect(() => assertCaptureShape(payload)).toThrow(CaptureShapeError)
      expect(() => assertCaptureShape(payload)).toThrow(message)
      const bytes = compressPayload(payload as unknown as ProbeCapturePayload)
      const { ok, corrupt } = decodeCaptures([['pc_1', 'br_a', 1000, 'light', null, 100, bytes]])
      expect(ok).toHaveLength(0)
      expect(corrupt.map((c) => c.id)).toEqual(['pc_1'])
      expect(corrupt[0].error.message).toContain(message)
    },
  )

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
