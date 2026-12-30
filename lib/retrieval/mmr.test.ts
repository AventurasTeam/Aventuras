import { describe, expect, it } from 'vitest'

import { mmrRank, type MmrInput } from './mmr'
import { VectorInvariantError } from './vector'

const v = (...xs: number[]): Float32Array => {
  const n = Math.hypot(...xs)
  return Float32Array.from(xs, (x) => x / n)
}

describe('mmrRank', () => {
  it('picks the highest-scoring candidate first (S is empty, no penalty)', () => {
    const out = mmrRank(
      [
        { id: 'low', score: 0.4, vector: v(1, 0) },
        { id: 'high', score: 0.9, vector: v(0, 1) },
      ],
      0.75,
    )
    expect(out[0].id).toBe('high')
  })

  it('demotes a near-duplicate of an already-selected candidate', () => {
    // 'dupe' out-scores 'other' on raw score but is collinear with 'first'.
    // λ_div 0.75: dupe = 0.75*0.8 - 0.25*1.0 = 0.35; other = 0.75*0.7 - 0.25*0 = 0.525.
    const out = mmrRank(
      [
        { id: 'first', score: 0.95, vector: v(1, 0) },
        { id: 'dupe', score: 0.8, vector: v(1, 0) },
        { id: 'other', score: 0.7, vector: v(0, 1) },
      ],
      0.75,
    )
    expect(out.map((c) => c.id)).toEqual(['first', 'other', 'dupe'])
    expect(out[2].mmrScore).toBeCloseTo(0.35, 6) // 0.75*0.8 − 0.25*1.0 (max sim vs S, not vs last pick)
  })

  it("preserves an anti-correlated candidate's diversity bonus", () => {
    const out = mmrRank(
      [
        { id: 'first', score: 0.9, vector: v(1, 0) },
        { id: 'anti', score: 0.4, vector: v(-1, 0) },
        { id: 'orthogonal', score: 0.7, vector: v(0, 1) },
      ],
      0.75,
    )

    expect(out.map((c) => c.id)).toEqual(['first', 'anti', 'orthogonal'])
    expect(out[1].mmrScore).toBeCloseTo(0.55, 6) // 0.75*0.4 − 0.25*-1.0
  })

  it('returns every candidate exactly once', () => {
    const out = mmrRank(
      [
        { id: 'a', score: 0.3, vector: v(1, 0) },
        { id: 'b', score: 0.2, vector: v(0, 1) },
        { id: 'c', score: 0.1, vector: v(1, 1) },
      ],
      0.75,
    )
    expect(out.map((c) => c.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('carries the mmr score of the round each candidate was picked in', () => {
    const out = mmrRank([{ id: 'only', score: 0.6, vector: v(1, 0) }], 0.75)
    expect(out[0].mmrScore).toBeCloseTo(0.45, 6) // 0.75 * 0.6 - 0.25 * 0
  })

  it('is empty for an empty pool', () => {
    expect(mmrRank([], 0.75)).toEqual([])
  })

  it('records a negative mmr score rather than flooring it at 0', () => {
    const out = mmrRank([{ id: 'neg', score: -0.5, vector: v(1, 0) }], 0.75)
    expect(out[0].mmrScore).toBeCloseTo(-0.375, 6) // 0.75*-0.5 - 0.25*0
  })

  it('tie-breaks by array position when raw scores are equal', () => {
    const out = mmrRank(
      [
        { id: 'a', score: 0.5, vector: v(1, 0) },
        { id: 'b', score: 0.5, vector: v(0, 1) },
      ],
      0.75,
    )
    expect(out[0].id).toBe('a')
  })
})

// The oracle: the definition as written, with the lengths proven again for each pair. It shares no
// code with vector.ts, so a change there can't move both sides.
function pairCosine(a: Float32Array, b: Float32Array): number {
  let sum = 0
  let aSq = 0
  let bSq = 0
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i]
    aSq += a[i] * a[i]
    bSq += b[i] * b[i]
  }
  if (!(Math.abs(aSq - 1) <= 1e-3) || !(Math.abs(bSq - 1) <= 1e-3)) throw new Error('not unit-norm')
  return Math.min(1, Math.max(-1, sum))
}

function mmrRankByPairs(candidates: readonly MmrInput[], lambdaDiv: number) {
  const remaining = [...candidates]
  const maxSim = new Map<string, number>()
  const out: { id: string; mmrScore: number }[] = []
  while (remaining.length > 0) {
    let bestIdx = 0
    let bestScore = -Infinity
    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i]
      const score = lambdaDiv * c.score - (1 - lambdaDiv) * (maxSim.get(c.id) ?? 0)
      if (score > bestScore) {
        bestScore = score
        bestIdx = i
      }
    }
    const [picked] = remaining.splice(bestIdx, 1)
    out.push({ id: picked.id, mmrScore: bestScore })
    for (const c of remaining) {
      const similarity = pairCosine(c.vector, picked.vector)
      const prior = maxSim.get(c.id)
      maxSim.set(c.id, prior === undefined ? similarity : Math.max(prior, similarity))
    }
  }
  return out
}

// mulberry32: seeded, so a failing pool can be run again.
function seededRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Copies among the rows: a vector's dot with itself is where the clamp and the ties are.
function randomPool(size: number, dimension: number, random: () => number): MmrInput[] {
  const pool: MmrInput[] = []
  for (let i = 0; i < size; i++) {
    const copied = i > 0 && random() < 0.2 ? pool[Math.floor(random() * i)] : undefined
    pool.push({
      id: `row_${i}`,
      score: copied !== undefined && random() < 0.5 ? copied.score : random() * 2 - 0.5,
      vector: copied?.vector ?? v(...Array.from({ length: dimension }, () => random() - 0.5)),
    })
  }
  return pool
}

describe('mmrRank beside the lengths proven for each pair', () => {
  const POOLS = [1, 2, 3, 17, 60, 120, 200]

  it.each([384, 768])('ranks and scores to the bit at dimension %i', (dimension) => {
    const random = seededRandom(dimension)
    for (const size of POOLS) {
      for (const lambdaDiv of [0, 0.6, 0.75, 1]) {
        const pool = randomPool(size, dimension, random)
        const ranked = mmrRank(pool, lambdaDiv).map(({ id, mmrScore }) => ({ id, mmrScore }))
        // toStrictEqual compares numbers by Object.is, so one bit off fails.
        expect(ranked, `${size} rows, lambda ${lambdaDiv}`).toStrictEqual(
          mmrRankByPairs(pool, lambdaDiv),
        )
      }
    }
  })
})

describe('mmrRank over a damaged vector', () => {
  const sound = [
    { id: 'a', score: 0.9, vector: v(1, 0) },
    { id: 'b', score: 0.5, vector: v(0, 1) },
    { id: 'c', score: 0.1, vector: v(1, 1) },
  ]

  it.each<[string, Float32Array]>([
    ['too long', Float32Array.from([2, 2])],
    ['zero', Float32Array.from([0, 0])],
    ['holding a NaN', Float32Array.from([NaN, 0])],
    ['holding an infinity', Float32Array.from([Infinity, 0])],
    ['of another dimension', v(1, 0, 0)],
  ])('refuses a vector %s, wherever it stands', (_label, vector) => {
    for (let at = 0; at < sound.length; at++) {
      const pool = sound.map((row, i) => (i === at ? { ...row, vector } : row))
      expect(() => mmrRank(pool, 0.75), `row ${at}`).toThrow(VectorInvariantError)
    }
    // In a pool of two each row meets the other once.
    expect(() => mmrRank([sound[0], { ...sound[1], vector }], 0.75)).toThrow(VectorInvariantError)
  })

  it('ranks a lone row whatever its vector, as it meets no other', () => {
    const [only] = mmrRank([{ id: 'only', score: 0.6, vector: Float32Array.from([2, 2]) }], 0.75)
    expect(only).toMatchObject({ id: 'only' })
    expect(only.mmrScore).toBeCloseTo(0.45)
  })
})
