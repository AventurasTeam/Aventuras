import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { Entity } from '@/lib/db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  logger,
  makeLogger,
} from '@/lib/diagnostics'

import {
  cosine,
  decideNewItem,
  decideReconcile,
  reconcileNewEntity,
  scoreDescriptions,
  TAU_HIGH,
  TAU_LOW,
  type EmbedBreaker,
  type EmbedDescriptions,
  type ScoredNamesake,
} from './reconcile'

// The decision reads id / kind / name / description / status / keywords, and the
// partner order reads the flag / createdAt.
const row = (over: Partial<Entity> = {}): Entity =>
  ({
    id: 'char_1',
    branchId: 'branch_1',
    kind: 'character',
    name: 'Eldrin',
    description: 'A tavern keeper with ink-stained hands.',
    status: 'active',
    keywords: [],
    nameCollisionFlag: 0,
    createdAt: 1,
    ...over,
  }) as unknown as Entity

const namesake = (
  id: string,
  match: ScoredNamesake['match'],
  similarity: number | null,
  inScene = false,
  { flagged = false, ...over }: Partial<Entity> & { flagged?: boolean } = {},
): ScoredNamesake => ({ entity: row({ id, ...over }), match, similarity, inScene, flagged })

const flagOf = (partnerId: string, reason: string) => ({
  kind: 'create',
  flag: { partnerId, reason },
})

// classifier.md -> Disambiguation -> Decision: the first row that applies wins.
describe('decideReconcile', () => {
  describe('row 1: absorb into the best exact namesake', () => {
    it('promotes a staged exact namesake at or above TAU_HIGH', () => {
      expect(
        decideReconcile([namesake('char_a', 'exact', TAU_HIGH, false, { status: 'staged' })]),
      ).toEqual({
        kind: 'promote',
        entityId: 'char_a',
        similarity: TAU_HIGH,
      })
    })

    it('treats an active or retired exact namesake as a known mention', () => {
      expect(decideReconcile([namesake('char_a', 'exact', 0.9)])).toEqual({
        kind: 'known',
        entityId: 'char_a',
        similarity: 0.9,
      })
      expect(
        decideReconcile([namesake('char_r', 'exact', 0.9, false, { status: 'retired' })]),
      ).toEqual({
        kind: 'known',
        entityId: 'char_r',
        similarity: 0.9,
      })
    })

    it('absorbs an in-scene exact namesake in the ambiguous band, TAU_LOW included', () => {
      expect(decideReconcile([namesake('char_a', 'exact', 0.6, true)])).toMatchObject({
        kind: 'known',
        entityId: 'char_a',
      })
      expect(decideReconcile([namesake('char_a', 'exact', TAU_LOW, true)])).toMatchObject({
        kind: 'known',
        entityId: 'char_a',
      })
    })

    it('absorbs the highest-scoring qualifying row, not the first or the in-scene one', () => {
      expect(
        decideReconcile([
          namesake('char_scene', 'exact', 0.6, true),
          namesake('char_high', 'exact', 0.8),
        ]),
      ).toMatchObject({ kind: 'known', entityId: 'char_high' })
    })

    it('breaks a score tie between absorbable rows by the partner order', () => {
      expect(
        decideReconcile([
          namesake('char_out', 'exact', 0.9),
          namesake('char_in', 'exact', 0.9, true),
        ]),
      ).toMatchObject({ kind: 'known', entityId: 'char_in' })
    })

    it('never absorbs a partial namesake, however alike: it flags alike from TAU_HIGH', () => {
      expect(decideReconcile([namesake('char_a', 'partial', 0.95, true)])).toEqual(
        flagOf('char_a', 'alike'),
      )
      expect(decideReconcile([namesake('char_a', 'partial', TAU_HIGH)])).toEqual(
        flagOf('char_a', 'alike'),
      )
    })
  })

  describe('row 2: any exact namesake flags', () => {
    it('flags an exact namesake in the ambiguous band outside the scene', () => {
      expect(decideReconcile([namesake('char_a', 'exact', 0.6)])).toEqual(
        flagOf('char_a', 'ambiguous'),
      )
    })

    it('flags a low-scoring exact namesake as distinct, even in the scene', () => {
      expect(decideReconcile([namesake('char_a', 'exact', 0.2)])).toEqual(
        flagOf('char_a', 'distinct'),
      )
      expect(decideReconcile([namesake('char_a', 'exact', 0.49, true)])).toEqual(
        flagOf('char_a', 'distinct'),
      )
    })

    it('flags an unscored exact namesake as no-signal', () => {
      expect(decideReconcile([namesake('char_a', 'exact', null)])).toEqual(
        flagOf('char_a', 'no-signal'),
      )
    })

    // The exact row decides that a flag is set; the partner is still the first qualifier.
    it('pairs the flag with a scored partial qualifier ahead of an unscored exact row', () => {
      expect(
        decideReconcile([
          namesake('char_exact', 'exact', null),
          namesake('char_part', 'partial', 0.6),
        ]),
      ).toEqual(flagOf('char_part', 'ambiguous'))
    })
  })

  describe('row 3: a partial namesake with a second signal flags', () => {
    it('flags at or above TAU_LOW', () => {
      expect(decideReconcile([namesake('char_a', 'partial', TAU_LOW)])).toEqual(
        flagOf('char_a', 'ambiguous'),
      )
    })

    it('flags a low-scoring partial namesake in the scene as in-scene', () => {
      expect(decideReconcile([namesake('char_a', 'partial', 0.1, true)])).toEqual(
        flagOf('char_a', 'in-scene'),
      )
    })

    it('flags an unscored partial namesake as no-signal', () => {
      expect(decideReconcile([namesake('char_a', 'partial', null)])).toEqual(
        flagOf('char_a', 'no-signal'),
      )
    })
  })

  describe('row 4: otherwise create unflagged', () => {
    it('creates plain for a low-scoring partial namesake outside the scene', () => {
      expect(decideReconcile([namesake('char_a', 'partial', 0.49)])).toEqual({
        kind: 'create',
        flag: null,
      })
    })

    it('creates plain with no namesakes', () => {
      expect(decideReconcile([])).toEqual({ kind: 'create', flag: null })
    })
  })

  // classifier.md -> Partner and reason. Each case ties every earlier key, puts the expected
  // partner second, and differs in exactly one key.
  describe('partner order', () => {
    it('ranks by score, highest first', () => {
      expect(
        decideReconcile([namesake('char_lo', 'partial', 0.6), namesake('char_hi', 'partial', 0.7)]),
      ).toEqual(flagOf('char_hi', 'ambiguous'))
    })

    it('ranks the unscored last', () => {
      expect(
        decideReconcile([
          namesake('char_none', 'partial', null),
          namesake('char_lo', 'partial', 0.55),
        ]),
      ).toEqual(flagOf('char_lo', 'ambiguous'))
    })

    it('then ranks the in-scene first', () => {
      expect(
        decideReconcile([
          namesake('char_out', 'partial', 0.6),
          namesake('char_in', 'partial', 0.6, true),
        ]),
      ).toEqual(flagOf('char_in', 'ambiguous'))
    })

    it('then ranks exact before partial', () => {
      expect(
        decideReconcile([
          namesake('char_part', 'partial', 0.6),
          namesake('char_exact', 'exact', 0.6),
        ]),
      ).toEqual(flagOf('char_exact', 'ambiguous'))
    })

    it('then ranks an unflagged row before a flagged one', () => {
      expect(
        decideReconcile([
          namesake('char_flagged', 'exact', 0.3, false, { flagged: true }),
          namesake('char_plain', 'exact', 0.3),
        ]),
      ).toEqual(flagOf('char_plain', 'distinct'))
    })

    it('then ranks the older row first', () => {
      expect(
        decideReconcile([
          namesake('char_new', 'exact', 0.3, false, { createdAt: 5 }),
          namesake('char_old', 'exact', 0.3, false, { createdAt: 2 }),
        ]),
      ).toEqual(flagOf('char_old', 'distinct'))
    })

    it('then ranks by id', () => {
      expect(
        decideReconcile([namesake('char_b', 'exact', null), namesake('char_a', 'exact', null)]),
      ).toEqual(flagOf('char_a', 'no-signal'))
    })

    // Two adjacent keys disagree: the earlier key decides.
    it('ranks the in-scene ahead of the exact', () => {
      expect(
        decideReconcile([
          namesake('char_exact', 'exact', 0.6),
          namesake('char_scene', 'partial', 0.6, true),
        ]),
      ).toEqual(flagOf('char_scene', 'ambiguous'))
    })

    it('ranks the exact ahead of the unflagged', () => {
      expect(
        decideReconcile([
          namesake('char_part', 'partial', 0.6),
          namesake('char_exact', 'exact', 0.6, false, { flagged: true }),
        ]),
      ).toEqual(flagOf('char_exact', 'ambiguous'))
    })

    it('ranks the unflagged ahead of the older', () => {
      expect(
        decideReconcile([
          namesake('char_old', 'exact', 0.3, false, { flagged: true, createdAt: 1 }),
          namesake('char_new', 'exact', 0.3, false, { createdAt: 5 }),
        ]),
      ).toEqual(flagOf('char_new', 'distinct'))
    })
  })
})

// Candidate is texts[0]; every other text scores the similarity scripted for it.
function embedder(similarityOf: Record<string, number>) {
  return vi.fn<EmbedDescriptions>(async (texts) => ({
    vectors: texts.map((text, i) => {
      if (i === 0) return new Float32Array([1, 0])
      const s = similarityOf[text]
      if (s === undefined) throw new Error(`no similarity scripted for ${JSON.stringify(text)}`)
      return new Float32Array([s, Math.sqrt(1 - s ** 2)])
    }),
    dim: 2,
  }))
}

const KEEPER = 'A tavern keeper with ink-stained hands.'
// Matching outside a run: nothing aborts it.
const signal = new AbortController().signal
const candidate = (
  over: Partial<{ name: string; description: string; keywords: string[] }> = {},
) => ({
  name: 'Eldrin',
  description: 'The keeper, ink on his hands.',
  keywords: [],
  ...over,
})

describe('reconcileNewEntity', () => {
  // classifier.md → Disambiguation: a reveal the reply also wrote up as a newcomer.
  it.each([
    ['takes a candidate named as the reply renames a row for that row', 'active', 'known'],
    ['promotes a staged row the reply renames to the candidate’s name', 'staged', 'promote'],
  ] as const)('%s, with no embed call', async (_label, status, kind) => {
    const embed = embedder({})
    const decision = await reconcileNewEntity(candidate({ name: ' ILSE marrow' }), {
      kind: 'character',
      entities: [row({ id: 'char_grey', name: 'Woman in grey', status })],
      renames: [{ ref: 'char_grey', name: 'Ilse Marrow' }],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    expect(decision).toEqual({ kind, entityId: 'char_grey', similarity: null })
    expect(embed).not.toHaveBeenCalled()
  })

  it.each([
    ['a row of another kind', 'fact_grey', 'Ilse Marrow', 'Ilse Marrow'],
    ['a row the reply gives only a fuller name', 'char_grey', 'Ilse Marrow', 'Ilse'],
    ['an id no row holds', 'char_gone', 'Ilse Marrow', 'Ilse Marrow'],
  ])('creates the candidate when the rename names %s', async (_label, ref, renamed, name) => {
    const decision = await reconcileNewEntity(candidate({ name }), {
      kind: 'character',
      entities: [
        row({ id: 'char_grey', name: 'Woman in grey' }),
        row({ id: 'fact_grey', kind: 'faction', name: 'The Greys' }),
      ],
      renames: [{ ref, name: renamed }],
      embedDescriptions: embedder({}),
      log: logger,
      signal,
      scene: null,
    })
    expect(decision).toEqual({ kind: 'create', flag: null })
  })

  it('creates plain with no embed call when no character is a namesake', async () => {
    const embed = embedder({})
    const decision = await reconcileNewEntity(candidate({ name: 'John' }), {
      kind: 'character',
      entities: [row({ name: 'Johnson' }), row({ id: 'loc_1', kind: 'location', name: 'John' })],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    expect(decision).toEqual({ kind: 'create', flag: null })
    expect(embed).not.toHaveBeenCalled()
  })

  it('matches an exact namesake across case, spacing and NFC spellings', async () => {
    const spaced = await reconcileNewEntity(candidate({ name: '  ELDRIN ' }), {
      kind: 'character',
      entities: [row({ name: 'Eldrin' })],
      embedDescriptions: embedder({ [KEEPER]: 0.9 }),
      log: logger,
      signal,
      scene: null,
    })
    expect(spaced).toEqual({ kind: 'known', entityId: 'char_1', similarity: 0.9 })
    const decomposed = await reconcileNewEntity(candidate({ name: 'Zoë' }), {
      kind: 'character',
      entities: [row({ name: 'Zoë' })],
      embedDescriptions: embedder({ [KEEPER]: 0.9 }),
      log: logger,
      signal,
      scene: null,
    })
    expect(decomposed).toEqual({ kind: 'known', entityId: 'char_1', similarity: 0.9 })
  })

  it('treats a contained name as a partial namesake, which never absorbs', async () => {
    const decision = await reconcileNewEntity(candidate(), {
      kind: 'character',
      entities: [row({ name: 'Eldrin Vane' })],
      embedDescriptions: embedder({ [KEEPER]: 0.9 }),
      log: logger,
      signal,
      scene: null,
    })
    expect(decision).toEqual(flagOf('char_1', 'alike'))
  })

  it("treats a hit on either side's keywords as a partial namesake", async () => {
    const innkeeper = await reconcileNewEntity(
      candidate({ name: 'Marta', keywords: ['the innkeeper'] }),
      {
        kind: 'character',
        entities: [row({ name: 'The Innkeeper' })],
        embedDescriptions: embedder({ [KEEPER]: 0.6 }),
        log: logger,
        signal,
        scene: null,
      },
    )
    expect(innkeeper).toEqual(flagOf('char_1', 'ambiguous'))
    const wolf = await reconcileNewEntity(candidate({ name: 'the Grey Wolf' }), {
      kind: 'character',
      entities: [row({ name: 'Aric', keywords: ['The Grey Wolf'] })],
      embedDescriptions: embedder({ [KEEPER]: 0.6 }),
      log: logger,
      signal,
      scene: null,
    })
    expect(wolf).toEqual(flagOf('char_1', 'ambiguous'))
  })

  it('embeds the candidate with every namesake in one call and scores each', async () => {
    const embed = embedder({ 'A blacksmith.': 0, [KEEPER]: 1 })
    const decision = await reconcileNewEntity(candidate(), {
      kind: 'character',
      entities: [
        row({ id: 'char_decoy', description: 'A blacksmith.' }),
        row({ id: 'char_real', description: KEEPER }),
      ],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    expect(decision).toMatchObject({ kind: 'known', entityId: 'char_real' })
    expect(embed).toHaveBeenCalledTimes(1)
    expect(embed).toHaveBeenCalledWith(
      ['The keeper, ink on his hands.', 'A blacksmith.', KEEPER],
      expect.any(AbortSignal),
    )
  })

  it('leaves a namesake with a blank description unscored, and out of the call', async () => {
    const embed = embedder({ [KEEPER]: 0.2 })
    const decision = await reconcileNewEntity(candidate(), {
      kind: 'character',
      entities: [
        row({ id: 'char_blank', description: '   ', createdAt: 0 }),
        row({ id: 'char_null', description: null, createdAt: 0 }),
        row({ id: 'char_kept', description: KEEPER, createdAt: 9 }),
      ],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    expect(embed).toHaveBeenCalledWith(
      ['The keeper, ink on his hands.', KEEPER],
      expect.any(AbortSignal),
    )
    // The one scored row ranks ahead of the older unscored ones.
    expect(decision).toEqual(flagOf('char_kept', 'distinct'))
  })

  // classifier.md → Partner and reason: "unflagged" reads a live flag (world.md → Surfacing).
  it.each([
    ['its partner is gone', 'char_gone', 'char_old'],
    ['its partner is no longer a namesake', 'char_mira', 'char_old'],
    ['its flag is live', 'char_new', 'char_new'],
  ])('picks the older row unless its flag is live: %s', async (_, partnerId, expected) => {
    const flagged = {
      nameCollisionFlag: 1,
      nameCollisionPartnerId: partnerId,
      nameCollisionReason: 'distinct',
    } as const
    const decision = await reconcileNewEntity(candidate({ name: 'Kael', description: '' }), {
      kind: 'character',
      entities: [
        row({ id: 'char_new', name: 'Kael', createdAt: 5 }),
        row({ id: 'char_old', name: 'Kael', createdAt: 1, ...flagged }),
        row({ id: 'char_mira', name: 'Mira', createdAt: 0 }),
      ],
      embedDescriptions: embedder({}),
      log: logger,
      signal,
      scene: null,
    })
    expect(decision).toEqual(flagOf(expected, 'no-signal'))
  })

  it('makes no call when no namesake has a description', async () => {
    const embed = embedder({})
    const decision = await reconcileNewEntity(candidate(), {
      kind: 'character',
      entities: [row({ description: null })],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    expect(embed).not.toHaveBeenCalled()
    expect(decision).toEqual(flagOf('char_1', 'no-signal'))
  })

  // classifier.md → Disambiguation on new-character mentions, Signals: blank candidate = unscored.
  it('scores nothing for a blank candidate description, flagging exact and partial no-signal', async () => {
    const embed = embedder({ [KEEPER]: 0.99 })
    const exact = await reconcileNewEntity(candidate({ description: '  ' }), {
      kind: 'character',
      entities: [row({ id: 'char_part', name: 'Eldrin Vane' }), row({ id: 'char_exact' })],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    const partial = await reconcileNewEntity(candidate({ description: '' }), {
      kind: 'character',
      entities: [row({ id: 'char_part', name: 'Eldrin Vane' })],
      embedDescriptions: embed,
      log: logger,
      signal,
      scene: null,
    })
    expect(embed).not.toHaveBeenCalled()
    expect(exact).toEqual(flagOf('char_exact', 'no-signal'))
    expect(partial).toEqual(flagOf('char_part', 'no-signal'))
  })

  describe('an unusable embed reply leaves every namesake unscored', () => {
    const decide = (embedDescriptions: EmbedDescriptions) =>
      reconcileNewEntity(candidate(), {
        kind: 'character',
        entities: [row()],
        embedDescriptions,
        log: logger,
        signal,
        scene: null,
      })

    it('when the call throws', async () => {
      expect(
        await decide(async () => {
          throw new Error('embedder offline')
        }),
      ).toEqual(flagOf('char_1', 'no-signal'))
    })

    it('when it returns fewer vectors than texts', async () => {
      expect(await decide(async () => ({ vectors: [new Float32Array([1, 0])], dim: 2 }))).toEqual(
        flagOf('char_1', 'no-signal'),
      )
    })

    it('when the vectors disagree on length', async () => {
      expect(
        await decide(async () => ({
          vectors: [new Float32Array([1, 0, 0]), new Float32Array([1, 0])],
          dim: 3,
        })),
      ).toEqual(flagOf('char_1', 'no-signal'))
    })

    it('when the candidate vector is zero', async () => {
      expect(
        await decide(async () => ({
          vectors: [new Float32Array([0, 0]), new Float32Array([1, 0])],
          dim: 2,
        })),
      ).toEqual(flagOf('char_1', 'no-signal'))
    })

    it('when the vectors are empty', async () => {
      expect(
        await decide(async () => ({
          vectors: [new Float32Array([]), new Float32Array([])],
          dim: 0,
        })),
      ).toEqual(flagOf('char_1', 'no-signal'))
    })
  })

  // cosine would read a zero vector as 0 and a NaN as NaN, a score nothing earned.
  describe.each([
    ['a zero vector', [0, 0]],
    ['a NaN component', [Number.NaN, 1]],
  ])('a namesake embedded as %s is unscored', (_, components) => {
    const decide = (name: string) =>
      reconcileNewEntity(candidate(), {
        kind: 'character',
        entities: [row({ name })],
        embedDescriptions: async () => ({
          vectors: [new Float32Array([1, 0]), new Float32Array(components)],
          dim: 2,
        }),
        log: logger,
        signal,
        scene: null,
      })

    it('flagging an exact namesake no-signal', async () => {
      expect(await decide('Eldrin')).toEqual(flagOf('char_1', 'no-signal'))
    })

    it('flagging a partial namesake outside the scene no-signal', async () => {
      expect(await decide('Eldrin Vane')).toEqual(flagOf('char_1', 'no-signal'))
    })
  })

  describe('scene presence', () => {
    const decide = (scene: ReadonlySet<string> | null) =>
      reconcileNewEntity(candidate(), {
        kind: 'character',
        entities: [row({ status: 'staged' })],
        embedDescriptions: embedder({ [KEEPER]: 0.6 }),
        log: logger,
        signal,
        scene,
      })

    it('absorbs an ambiguous exact namesake in the scene', async () => {
      expect(await decide(new Set(['char_1']))).toEqual({
        kind: 'promote',
        entityId: 'char_1',
        similarity: 0.6,
      })
    })

    it('flags it when the scene holds others, or the handle fell back', async () => {
      expect(await decide(new Set(['char_other']))).toEqual(flagOf('char_1', 'ambiguous'))
      expect(await decide(null)).toEqual(flagOf('char_1', 'ambiguous'))
    })
  })
})

describe('cosine', () => {
  it('is 1 for identical unit vectors and 0 for orthogonal ones', () => {
    expect(cosine(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1)
    expect(cosine(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0)
  })
})

describe('thresholds', () => {
  it('pins the canon starting ranges', () => {
    expect([TAU_LOW, TAU_HIGH]).toEqual([0.5, 0.75])
  })
})

// The exported form of the scorer reconcileNewEntity uses; the cases above cover its guards.
describe('scoreDescriptions', () => {
  it('scores each description index-aligned, leaving a blank one unscored and out of the call', async () => {
    const embed = embedder({ [KEEPER]: 0.8 })
    expect(
      await scoreDescriptions('The keeper.', [null, KEEPER, '  '], embed, logger, signal),
    ).toEqual([null, 0.8, null])
    expect(embed).toHaveBeenCalledWith(['The keeper.', KEEPER], expect.any(AbortSignal))
  })

  it('makes no call for a blank candidate', async () => {
    const embed = embedder({ [KEEPER]: 0.8 })
    expect(await scoreDescriptions('  ', [KEEPER], embed, logger, signal)).toEqual([null])
    expect(embed).not.toHaveBeenCalled()
  })
})

const offline: EmbedDescriptions = async () => {
  throw new Error('embedder offline')
}
const warned = () =>
  getDiagnosticsSnapshot()
    .logEntries.filter((e) => e.kind === 'classifier.description_embed_failed')
    .map((e) => ({ level: e.level, actionId: e.actionId, fields: e.fields }))

// observability.md → Logger contract: an embedder outage turns matching off silently, so it warns.
describe('a description embed that throws', () => {
  beforeEach(() => {
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
  })
  afterEach(() => {
    __resetDiagnosticsGate()
  })

  it("warns through the caller's logger with the thrown message, leaving every score null", async () => {
    expect(
      await scoreDescriptions(
        'The keeper.',
        [KEEPER, 'A courier.'],
        offline,
        makeLogger('act_turn'),
        signal,
      ),
    ).toEqual([null, null])
    expect(warned()).toEqual([
      { level: 'warn', actionId: 'act_turn', fields: { error: 'embedder offline' } },
    ])
  })

  // observability.md → Record shape: inside a run the warn carries the run's actionId.
  it("warns through the reconciling run's logger", async () => {
    const decision = await reconcileNewEntity(candidate(), {
      kind: 'character',
      entities: [row()],
      embedDescriptions: offline,
      log: makeLogger('act_pass'),
      scene: null,
      signal,
    })
    expect(decision).toEqual(flagOf('char_1', 'no-signal'))
    expect(warned()).toEqual([
      { level: 'warn', actionId: 'act_pass', fields: { error: 'embedder offline' } },
    ])
  })

  // A cancel is no embedder fault: the embed ends with it and nothing warns.
  it("ends an embed when the caller's signal aborts, unscored and unwarned", async () => {
    const controller = new AbortController()
    const embed = vi.fn<EmbedDescriptions>(
      (_texts, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          controller.abort()
        }),
    )
    const decision = await reconcileNewEntity(candidate(), {
      kind: 'character',
      entities: [row()],
      embedDescriptions: embed,
      log: makeLogger('act_pass'),
      scene: null,
      signal: controller.signal,
    })
    expect(embed).toHaveBeenCalledOnce()
    const [, given] = embed.mock.calls[0]
    expect(given.aborted).toBe(true)
    expect(decision).toEqual(flagOf('char_1', 'no-signal'))
    expect(warned()).toEqual([])
  })
})

// classifier.md → Disambiguation on new-character mentions, Similarity.
describe('the bound on a description embed', () => {
  beforeEach(() => {
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    __resetDiagnosticsGate()
  })

  // Never reads its signal, and settles only when a test fails the call by hand.
  function deafEmbedder() {
    const calls: { signal: AbortSignal; fail: (error: Error) => void }[] = []
    const embed: EmbedDescriptions = (_texts, given) =>
      new Promise((_resolve, reject) => {
        calls.push({ signal: given, fail: reject })
      })
    return { embed, calls }
  }

  const answersAfter =
    (ms: number): EmbedDescriptions =>
    (texts) =>
      new Promise((resolve) => {
        setTimeout(
          () => resolve({ vectors: texts.map(() => new Float32Array([1, 0])), dim: 2 }),
          ms,
        )
      })

  // The returned mock is called with the scores once they are in.
  function score(
    embed: EmbedDescriptions,
    opts: { runSignal?: AbortSignal; breaker?: EmbedBreaker } = {},
  ) {
    const settled = vi.fn()
    void scoreDescriptions(
      'The keeper.',
      [KEEPER, 'A courier.'],
      embed,
      makeLogger('act_pass'),
      opts.runSignal ?? signal,
      { breaker: opts.breaker },
    ).then(settled)
    return settled
  }

  it('ends the wait at 30 seconds, unscored and warned, on an embedder that ignores its signal', async () => {
    const { embed, calls } = deafEmbedder()
    const settled = score(embed)

    await vi.advanceTimersByTimeAsync(29_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(settled).toHaveBeenCalledExactlyOnceWith([null, null])
    expect(calls[0].signal.aborted).toBe(true)
    expect(warned()).toEqual([
      {
        level: 'warn',
        actionId: 'act_pass',
        fields: { error: 'description embed timed out after 30000ms' },
      },
    ])
  })

  function watchUnhandled() {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    onTestFinished(() => {
      process.off('unhandledRejection', unhandled)
    })
    return unhandled
  }

  // Node reports an unhandled rejection before the next setImmediate, which isn't faked.
  const nextImmediate = () => new Promise((resolve) => setImmediate(resolve))

  it('leaves no unhandled rejection when the abandoned call fails later', async () => {
    const unhandled = watchUnhandled()
    const { embed, calls } = deafEmbedder()
    const settled = score(embed)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(settled).toHaveBeenCalledOnce()

    calls[0].fail(new Error('socket closed'))
    await nextImmediate()

    expect(unhandled).not.toHaveBeenCalled()
    expect(warned()).toHaveLength(1)
  })

  it('ends the wait at a cancel, unscored and unwarned, and aborts the signal it gave', async () => {
    const controller = new AbortController()
    const { embed, calls } = deafEmbedder()
    const settled = score(embed, { runSignal: controller.signal })

    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls[0].signal.aborted).toBe(false)
    controller.abort()
    await vi.advanceTimersByTimeAsync(0)

    expect(settled).toHaveBeenCalledExactlyOnceWith([null, null])
    expect(calls[0].signal.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    expect(warned()).toEqual([])
  })

  it('ends at once, unscored and unwarned, when the run is already cancelled', async () => {
    const { embed } = deafEmbedder()
    const settled = score(embed, { runSignal: AbortSignal.abort() })

    await vi.advanceTimersByTimeAsync(0)

    expect(settled).toHaveBeenCalledExactlyOnceWith([null, null])
    expect(vi.getTimerCount()).toBe(0)
    expect(warned()).toEqual([])
  })

  // The local embedder rejects a call made under an aborted signal.
  it('leaves no unhandled rejection when a call under a cancelled run fails later', async () => {
    const unhandled = watchUnhandled()
    const { embed, calls } = deafEmbedder()
    const settled = score(embed, { runSignal: AbortSignal.abort() })
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toHaveBeenCalledOnce()

    calls[0].fail(new Error('socket closed'))
    await nextImmediate()

    expect(unhandled).not.toHaveBeenCalled()
    expect(warned()).toEqual([])
  })

  it('scores an answer that comes at 29 seconds, and disposes the bound', async () => {
    const settled = score(answersAfter(29_000))

    await vi.advanceTimersByTimeAsync(29_000)

    expect(settled).toHaveBeenCalledExactlyOnceWith([1, 1])
    expect(vi.getTimerCount()).toBe(0)
    expect(warned()).toEqual([])
  })

  it("warns with a failing call's own message, and disposes the bound", async () => {
    const settled = score(offline)

    await vi.advanceTimersByTimeAsync(0)

    expect(settled).toHaveBeenCalledExactlyOnceWith([null, null])
    expect(vi.getTimerCount()).toBe(0)
    expect(warned()).toEqual([
      { level: 'warn', actionId: 'act_pass', fields: { error: 'embedder offline' } },
    ])
  })

  describe('with a breaker', () => {
    it('trips it when the bound expires', async () => {
      const breaker: EmbedBreaker = { tripped: false }
      const settled = score(deafEmbedder().embed, { breaker })

      await vi.advanceTimersByTimeAsync(29_999)
      expect(breaker.tripped).toBe(false)
      await vi.advanceTimersByTimeAsync(1)

      expect(settled).toHaveBeenCalledOnce()
      expect(breaker.tripped).toBe(true)
    })

    it('leaves it alone on a cancel', async () => {
      const controller = new AbortController()
      const breaker: EmbedBreaker = { tripped: false }
      const settled = score(deafEmbedder().embed, { runSignal: controller.signal, breaker })

      await vi.advanceTimersByTimeAsync(10_000)
      controller.abort()
      await vi.advanceTimersByTimeAsync(0)

      expect(settled).toHaveBeenCalledOnce()
      expect(breaker.tripped).toBe(false)
    })

    it.each([
      ['a call that throws', offline],
      ['a call that answers at 29 seconds', answersAfter(29_000)],
    ])('leaves it alone on %s', async (_label, embed) => {
      const breaker: EmbedBreaker = { tripped: false }
      const settled = score(embed, { breaker })

      await vi.advanceTimersByTimeAsync(29_000)

      expect(settled).toHaveBeenCalledOnce()
      expect(breaker.tripped).toBe(false)
    })

    it('makes no call and logs nothing once it is tripped', async () => {
      const embed = embedder({ [KEEPER]: 0.9 })

      expect(
        await scoreDescriptions('The keeper.', [KEEPER], embed, makeLogger('act_pass'), signal, {
          breaker: { tripped: true },
        }),
      ).toEqual([null])

      expect(embed).not.toHaveBeenCalled()
      expect(warned()).toEqual([])
    })

    it('still flags an exact namesake once it is tripped, as no-signal', async () => {
      const embed = embedder({ [KEEPER]: 0.9 })

      const decision = await reconcileNewEntity(candidate(), {
        kind: 'character',
        entities: [row()],
        embedDescriptions: embed,
        embedBreaker: { tripped: true },
        log: makeLogger('act_pass'),
        signal,
        scene: null,
      })

      expect(embed).not.toHaveBeenCalled()
      expect(decision).toEqual(flagOf('char_1', 'no-signal'))
    })
  })
})

// piggyback.md → Matching before creating: an item is never reused, only flagged.
describe('decideNewItem', () => {
  const scored = (id: string, similarity: number | null, over: Partial<Entity> = {}) => ({
    entity: row({ id, kind: 'item', name: 'rusted key', ...over }),
    similarity,
  })

  it('flags alike from 0.75, and ambiguous from 0.5 up to it', () => {
    expect(decideNewItem([scored('item_a', 0.75)])).toEqual({
      partnerId: 'item_a',
      reason: 'alike',
    })
    expect(decideNewItem([scored('item_a', 0.74)])).toEqual({
      partnerId: 'item_a',
      reason: 'ambiguous',
    })
    expect(decideNewItem([scored('item_a', 0.5)])).toEqual({
      partnerId: 'item_a',
      reason: 'ambiguous',
    })
  })

  it('creates plain below 0.5, and with no namesake', () => {
    expect(decideNewItem([scored('item_a', 0.49)])).toBeNull()
    expect(decideNewItem([])).toBeNull()
  })

  it('never flags on an unscored namesake', () => {
    expect(decideNewItem([scored('item_a', null)])).toBeNull()
    expect(
      decideNewItem([
        scored('item_old', null, { createdAt: 0 }),
        scored('item_b', 0.6, { createdAt: 9 }),
      ]),
    ).toEqual({ partnerId: 'item_b', reason: 'ambiguous' })
  })

  it('pairs with the most similar namesake, not the first', () => {
    expect(decideNewItem([scored('item_a', 0.6), scored('item_b', 0.9)])).toEqual({
      partnerId: 'item_b',
      reason: 'alike',
    })
  })

  it('breaks a similarity tie by the older row, then the id', () => {
    expect(
      decideNewItem([
        scored('item_new', 0.6, { createdAt: 9 }),
        scored('item_old', 0.6, { createdAt: 2 }),
      ]),
    ).toEqual({ partnerId: 'item_old', reason: 'ambiguous' })
    expect(decideNewItem([scored('item_b', 0.6), scored('item_a', 0.6)])).toEqual({
      partnerId: 'item_a',
      reason: 'ambiguous',
    })
  })
})

// classifier.md → Factions → Matching: Layer B without the scene signal.
describe('reconcileNewEntity — a faction', () => {
  const faction = (over: Partial<Entity> = {}) =>
    row({ id: 'fact_1', kind: 'faction', name: 'The Iron Circle', description: KEEPER, ...over })
  const decide = (namesakes: Entity[], similarity: number | null, name = 'The Iron Circle') =>
    reconcileNewEntity(candidate({ name, description: similarity === null ? '' : 'Smiths.' }), {
      kind: 'faction',
      entities: namesakes,
      embedDescriptions: embedder(similarity === null ? {} : { [KEEPER]: similarity }),
      log: logger,
      signal,
      scene: null,
    })

  it('reconciles against factions only', async () => {
    const decision = await decide([row({ name: 'The Iron Circle', description: KEEPER })], 0.9)
    expect(decision).toEqual({ kind: 'create', flag: null })
  })

  it('absorbs an exact namesake at or above τ_high, promoting a staged one', async () => {
    expect(await decide([faction()], TAU_HIGH)).toEqual({
      kind: 'known',
      entityId: 'fact_1',
      similarity: TAU_HIGH,
    })
    expect(await decide([faction({ status: 'staged' })], 0.9)).toMatchObject({
      kind: 'promote',
      entityId: 'fact_1',
    })
  })

  it('flags an exact namesake in the ambiguous band, which nothing breaks', async () => {
    expect(await decide([faction()], 0.6)).toEqual(flagOf('fact_1', 'ambiguous'))
  })

  it('flags any other exact namesake', async () => {
    expect(await decide([faction()], 0.2)).toEqual(flagOf('fact_1', 'distinct'))
    expect(await decide([faction()], null)).toEqual(flagOf('fact_1', 'no-signal'))
  })

  it('flags a partial namesake at or above τ_low, or with no score', async () => {
    expect(await decide([faction()], 0.9, 'Circle')).toEqual(flagOf('fact_1', 'alike'))
    expect(await decide([faction()], 0.6, 'Circle')).toEqual(flagOf('fact_1', 'ambiguous'))
    expect(await decide([faction()], null, 'Circle')).toEqual(flagOf('fact_1', 'no-signal'))
  })

  it('creates unflagged beside a partial namesake below τ_low', async () => {
    expect(await decide([faction()], 0.2, 'Circle')).toEqual({ kind: 'create', flag: null })
  })
})
