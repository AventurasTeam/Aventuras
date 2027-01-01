import { boundedSignal } from '@/lib/abort'
import type { CollisionReason, Entity } from '@/lib/db'
import type { Logger } from '@/lib/diagnostics'
import { compareAge } from '@/lib/list-modules'
import { messageOf } from '@/lib/thrown'
import { flagStillHolds, nameBasis, namesakeBasis } from '@/lib/world'

// Canon's starting ranges (classifier.md -> Disambiguation), hardcoded until real stories exist to
// tune them on (followups.md -> Tuning and play testing).
export const TAU_HIGH = 0.75
export const TAU_LOW = 0.5

/** classifier.md → Partner and reason: the reasons the decision table gives, and no others. */
type ClassifierFlagReason = Extract<
  CollisionReason,
  'alike' | 'ambiguous' | 'distinct' | 'in-scene' | 'no-signal'
>

export type ReconcileDecision =
  | { kind: 'create'; flag: null }
  | { kind: 'create'; flag: { partnerId: string; reason: ClassifierFlagReason } }
  // similarity null: the reply's own rename gave the row the candidate's name.
  | { kind: 'promote'; entityId: string; similarity: number | null }
  | { kind: 'known'; entityId: string; similarity: number | null }

export type ScoredNamesake = {
  entity: Entity
  /** exact: namesakeBasis is same-name; partial: contained or a keyword hit. */
  match: 'exact' | 'partial'
  /** Cosine against the candidate; null when unscored. */
  similarity: number | null
  inScene: boolean
  /** A live flag (world.md → Surfacing): a dormant one counts as none. */
  flagged: boolean
}

/** classifier.md → Disambiguation: the bound on one description-embed call. */
export const RECONCILE_EMBED_TIMEOUT_MS = 30_000

/** Pass-local: the first expired bound trips it; once tripped, no embed call is made. */
export type EmbedBreaker = { tripped: boolean }

/** `signal`: aborted by a cancel or an expired bound, so neither waits out a slow embed. */
export type EmbedDescriptions = (
  texts: string[],
  signal: AbortSignal,
) => Promise<{ vectors: Float32Array[]; dim: number }>

/** Cosine similarity in [-1, 1], rounded to 6 decimals to absorb Float32Array storage noise. */
export function cosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length)
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na === 0 || nb === 0) return 0
  return Math.round((dot / (Math.sqrt(na) * Math.sqrt(nb))) * 1e6) / 1e6
}

// classifier.md -> Partner and reason: score (unscored last), in scene, exact, no live flag,
// older, id.
function partnerOrder(a: ScoredNamesake, b: ScoredNamesake): number {
  if (a.similarity !== b.similarity) {
    if (a.similarity == null) return 1
    if (b.similarity == null) return -1
    return b.similarity - a.similarity
  }
  if (a.inScene !== b.inScene) return a.inScene ? -1 : 1
  if (a.match !== b.match) return a.match === 'exact' ? -1 : 1
  if (a.flagged !== b.flagged) return a.flagged ? 1 : -1
  return compareAge(a.entity, b.entity)
}

function absorbs(n: ScoredNamesake): n is ScoredNamesake & { similarity: number } {
  if (n.match !== 'exact' || n.similarity == null) return false
  return n.similarity >= TAU_HIGH || (n.similarity >= TAU_LOW && n.inScene)
}

function qualifiesToFlag(n: ScoredNamesake): boolean {
  return n.match === 'exact' || n.inScene || n.similarity == null || n.similarity >= TAU_LOW
}

function reasonOf(partner: ScoredNamesake): ClassifierFlagReason {
  if (partner.similarity == null) return 'no-signal'
  if (partner.similarity >= TAU_HIGH) return 'alike'
  if (partner.similarity >= TAU_LOW) return 'ambiguous'
  return partner.match === 'exact' ? 'distinct' : 'in-scene'
}

/** Canon's decision table (classifier.md -> Disambiguation): the first row that applies wins. */
export function decideReconcile(namesakes: readonly ScoredNamesake[]): ReconcileDecision {
  const ordered = [...namesakes].sort(partnerOrder)
  const absorbed = ordered.find(absorbs)
  if (absorbed != null) {
    const { entity, similarity } = absorbed
    return entity.status === 'staged'
      ? { kind: 'promote', entityId: entity.id, similarity }
      : { kind: 'known', entityId: entity.id, similarity }
  }
  const partner = ordered.find(qualifiesToFlag)
  if (partner == null) return { kind: 'create', flag: null }
  return { kind: 'create', flag: { partnerId: partner.entity.id, reason: reasonOf(partner) } }
}

export type ItemMatchFlag = {
  partnerId: string
  reason: Extract<CollisionReason, 'alike' | 'ambiguous'>
}

/**
 * piggyback.md → Matching before creating: an item is never reused. The most similar exact
 * namesake at or above τ_low flags it, older then id on a tie; an unscored one never does.
 */
export function decideNewItem(
  scored: readonly { entity: Entity; similarity: number | null }[],
): ItemMatchFlag | null {
  const [best] = scored
    .filter(
      (s): s is { entity: Entity; similarity: number } =>
        s.similarity !== null && s.similarity >= TAU_LOW,
    )
    .sort((a, b) => b.similarity - a.similarity || compareAge(a.entity, b.entity))
  if (best === undefined) return null
  return { partnerId: best.entity.id, reason: best.similarity >= TAU_HIGH ? 'alike' : 'ambiguous' }
}

const hasText = (text: string | null): text is string => text != null && text.trim() !== ''

// cosine reads a zero vector as 0 and a NaN as NaN: a fabricated score either way.
const scorable = (v: Float32Array): boolean => v.every(Number.isFinite) && v.some((x) => x !== 0)

// An embedder may ignore its signal (a local inference can't be interrupted), so the wait ends with
// the signal rather than with the call.
function unlessAborted<T>(call: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abandon = (): void => reject(new Error('embed abandoned'))
    if (signal.aborted) abandon()
    else signal.addEventListener('abort', abandon, { once: true })
    // Handled here even once abandoned, so a late rejection isn't an unhandled one.
    call.then(resolve, reject).finally(() => signal.removeEventListener('abort', abandon))
  })
}

/**
 * One embed call for the candidate and every scorable namesake, compared in memory: independent of
 * vec0 drain state. Index-aligned with `descriptions`; null where unscored.
 */
export async function scoreDescriptions(
  candidate: string,
  descriptions: readonly (string | null)[],
  embed: EmbedDescriptions,
  /** The run's, so a failed embed's warn carries its actionId. */
  log: Pick<Logger, 'warn'>,
  signal: AbortSignal,
  opts: { breaker?: EmbedBreaker } = {},
): Promise<(number | null)[]> {
  const unscored = descriptions.map(() => null)
  if (opts.breaker?.tripped === true) return unscored
  if (!hasText(candidate)) return unscored
  const sent = descriptions.flatMap((text, index) => (hasText(text) ? [{ index, text }] : []))
  if (sent.length === 0) return unscored
  const bounded = boundedSignal(signal, RECONCILE_EMBED_TIMEOUT_MS)
  let vectors: Float32Array[]
  try {
    const texts = [candidate, ...sent.map((s) => s.text)]
    vectors = (await unlessAborted(embed(texts, bounded.signal), bounded.signal)).vectors
  } catch (e) {
    // Matching degrades to unscored rather than failing its caller, so only the log shows it. A
    // cancel is no embedder fault; its caller sees the abort and discards the decision.
    if (signal.aborted) return unscored
    const expired = bounded.expired()
    if (expired && opts.breaker !== undefined) opts.breaker.tripped = true
    log.warn('classifier.description_embed_failed', {
      error: expired
        ? `description embed timed out after ${RECONCILE_EMBED_TIMEOUT_MS}ms`
        : messageOf(e),
    })
    return unscored
  } finally {
    bounded.dispose()
  }
  // A short reply or a dim mismatch mid embedder-swap would otherwise be scored on
  // whatever prefix the vectors happen to share: a fabricated similarity.
  const dim = vectors[0]?.length ?? 0
  if (vectors.length !== sent.length + 1 || dim === 0 || vectors.some((v) => v.length !== dim))
    return unscored
  if (!scorable(vectors[0])) return unscored
  const scores: (number | null)[] = [...unscored]
  for (const [i, s] of sent.entries())
    scores[s.index] = scorable(vectors[i + 1]) ? cosine(vectors[0], vectors[i + 1]) : null
  return scores
}

/** The kinds Layer B reconciles a reply's new entries against. */
export type ReconciledKind = Extract<Entity['kind'], 'character' | 'faction'>

type ReconcileDeps = {
  entities: readonly Entity[]
  /** The reply's renames, by the row's real id. */
  renames?: readonly { ref: string; name: string }[]
  embedDescriptions: EmbedDescriptions
  log: Pick<Logger, 'warn'>
  signal: AbortSignal
  /** Shared by a pass's candidates. */
  embedBreaker?: EmbedBreaker
} & (
  | {
      kind: 'character'
      /** The candidate's sourceTurn scene; null when its handle fell back to the window head. */
      scene: ReadonlySet<string> | null
    }
  // classifier.md → Factions: never in a scene, so never absorbed at τ_low.
  | { kind: 'faction'; scene?: null }
)

/**
 * Layer B reconciliation (edge-cases.md -> Layer B): the candidate against every row of its kind
 * that is its namesake, any status. Candidates in one reply are not compared with each other.
 */
export async function reconcileNewEntity(
  candidate: { name: string; description: string; keywords: readonly string[] },
  deps: ReconcileDeps,
): Promise<ReconcileDecision> {
  const byId = new Map(deps.entities.map((e) => [e.id, e]))
  // classifier.md → Disambiguation: a reveal the reply also wrote up as a newcomer.
  const renamedSo = deps.renames
    ?.filter((rename) => nameBasis(candidate.name, rename.name) === 'same-name')
    .map((rename) => byId.get(rename.ref))
    .find((entity) => entity?.kind === deps.kind)
  if (renamedSo != null)
    return renamedSo.status === 'staged'
      ? { kind: 'promote', entityId: renamedSo.id, similarity: null }
      : { kind: 'known', entityId: renamedSo.id, similarity: null }
  const matched: Omit<ScoredNamesake, 'similarity' | 'inScene'>[] = []
  for (const entity of deps.entities) {
    if (entity.kind !== deps.kind) continue
    const basis = namesakeBasis(candidate, entity)?.basis
    if (basis == null) continue
    const partnerId = entity.nameCollisionPartnerId
    matched.push({
      entity,
      match: basis === 'same-name' ? 'exact' : 'partial',
      flagged: flagStillHolds(entity, partnerId == null ? undefined : byId.get(partnerId)),
    })
  }
  if (matched.length === 0) return { kind: 'create', flag: null }

  const scores = await scoreDescriptions(
    candidate.description,
    matched.map((m) => m.entity.description),
    deps.embedDescriptions,
    deps.log,
    deps.signal,
    { breaker: deps.embedBreaker },
  )
  return decideReconcile(
    matched.map((m, i) => ({
      ...m,
      similarity: scores[i],
      inScene: deps.scene?.has(m.entity.id) ?? false,
    })),
  )
}
