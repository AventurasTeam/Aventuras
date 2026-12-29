// Squared, so the check costs no sqrt. Float32 round-trips through vec0, and
// truncated Matryoshka vectors are re-normalized after the cut, so the window
// has to absorb ordinary drift rather than pin an exact 1.
const NORM_SQ_TOLERANCE = 1e-3

/**
 * A stored vector that cannot be reconciled with the model this pass reads —
 * wrong dim, non-unit norm, or an undecodable blob. Carried as its own class so
 * the pass can route this family to the embedder surface without sending SQL
 * faults and code bugs there too. Extends RangeError because that is what these
 * guards threw before the family got a name.
 */
export class VectorInvariantError extends RangeError {
  constructor(message: string) {
    super(message)
    this.name = 'VectorInvariantError'
  }
}

// Every vector compared here shares one dim per pass (the story's model +
// effective dim are locked); a mismatch means upstream data is corrupt, so fail
// loudly instead of scoring a truncated prefix or a silent NaN.
const dimensionMismatch = (a: Float32Array, b: Float32Array): VectorInvariantError =>
  new VectorInvariantError(`cosine: dimension mismatch (${a.length} vs ${b.length})`)

// Callers negate this rather than test `>`: NaN fails every comparison, so
// `Math.abs(NaN - 1) > tol` is FALSE and would wave a NaN component through —
// which MMR then propagates via Math.max into every remaining candidate,
// dropping a whole type's pool as below-threshold.
const isUnitSq = (normSq: number): boolean => Math.abs(normSq - 1) <= NORM_SQ_TOLERANCE

const clampCosine = (dot: number): number => Math.min(1, Math.max(-1, dot))

/** Throws unless the vector is unit-norm; a NaN or infinite component isn't. */
export function assertUnitNorm(vector: Float32Array): void {
  let normSq = 0
  for (let i = 0; i < vector.length; i++) normSq += vector[i] * vector[i]
  if (!isUnitSq(normSq)) {
    throw new VectorInvariantError(`vector is not unit-norm (|v|²=${normSq.toFixed(6)})`)
  }
}

/**
 * `cosine` to the bit, for vectors that have each passed `assertUnitNorm`: a third of its work, for
 * a caller that pairs the same ones many times.
 */
export function unitCosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw dimensionMismatch(a, b)
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return clampCosine(sum)
}

/**
 * Dot product; equals cosine because every vector in play is unit-norm. That
 * invariant is enforced on write by lib/embedder, and re-checked here because
 * this is where a violation stops being detectable: a non-unit vector yields an
 * out-of-range dot product that the clamp below turns into a plausible perfect
 * score, top-ranking that row against every query on every turn.
 */
export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw dimensionMismatch(a, b)
  let sum = 0
  let aSq = 0
  let bSq = 0
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i]
    aSq += a[i] * a[i]
    bSq += b[i] * b[i]
  }
  if (!isUnitSq(aSq) || !isUnitSq(bSq)) {
    throw new VectorInvariantError(
      `cosine: vector is not unit-norm (|a|²=${aSq.toFixed(6)}, |b|²=${bSq.toFixed(6)})`,
    )
  }
  return clampCosine(sum)
}
