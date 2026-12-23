import type { EmbedderErrorEnvelope } from '@/types/embedder-bridge'

export type EmbedderBackend = 'local' | 'provider'

/**
 * Matryoshka truncation for one provider config, or `null` for native dim.
 *
 * One value rather than a dim field beside a boolean: the two are only ever
 * meaningful together, and "send `dimensions: N` while truncating to something
 * else" — or to nothing — is not a state the embedder has any answer for.
 * `serverSide` additionally sends the provider's `dimensions` param (gated on
 * matryoshkaSupported); client-side truncation runs either way, so correctness
 * never depends on the server honouring it.
 */
export type EmbedderTruncation = { effectiveDim: number; serverSide: boolean }

/**
 * A local dim comes off the install manifest; a provider's is `null` until the first embed answers.
 * Not 0: it would pass as a real dim and silently disable the service facade's dim-mismatch guard.
 */
export type EmbedderConfig =
  | {
      backend: 'local'
      modelId: string
      dim: number
      /** Prepended to every text by intent; '' prepends nothing. */
      documentPrefix: string
      queryPrefix: string
    }
  | {
      backend: 'provider'
      providerId: string
      modelId: string
      dim: number | null
      /** Story-locked Matryoshka truncation; null = native. Local never truncates. */
      truncation: EmbedderTruncation | null
    }

// Init-vs-call split lets consumers distinguish "session never came up"
// (surface at Test Embedder / retry) from "this specific call failed"
// (surface inline, session stays usable). See docs/memory/model-management.md
// -> Embedder failures.
export class EmbedderInitError extends Error {
  readonly kind = 'init'

  constructor(message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'EmbedderInitError'
  }
}

export class EmbedderCallError extends Error {
  readonly kind = 'call'

  constructor(message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'EmbedderCallError'
  }
}

/**
 * Not a failure: the user stopped the run, or a bounded signal relayed a stop.
 * Separate from EmbedderCallError so a cancel cannot be handled as a fault by
 * a consumer that only knows the two failure tiers.
 */
export class EmbedderCancelledError extends Error {
  readonly kind = 'cancelled'

  constructor(message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'EmbedderCancelledError'
  }
}

/** Every tier the IPC envelope can carry, cancellation included. */
export type EmbedderOutcomeKind =
  | EmbedderInitError['kind']
  | EmbedderCallError['kind']
  | EmbedderCancelledError['kind']

/**
 * The FAILURE subset. 'cancelled' is deliberately absent: a stop the user asked for is
 * not a fault to record as one. Cancellation travels as its own arm on
 * `SyncStageResult` / `RetrievalOutcome` instead. A probe capture keeps its own
 * reasons, a superset lib/probe checks at compile time.
 */
export type EmbedderErrorKind = Exclude<EmbedderOutcomeKind, 'cancelled'>

/**
 * Bidirectional on purpose: a one-way derivation from the classes constrains
 * nothing, letting the envelope gain a tier on its own and still compile clean.
 */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
const _envelopeTiersMatchTheClasses: Exact<EmbedderErrorEnvelope['kind'], EmbedderOutcomeKind> =
  true
void _envelopeTiersMatchTheClasses
