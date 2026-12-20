import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import type {
  EmbedderBridge,
  EmbedderEpChangeRefusal,
  EmbedderErrorEnvelope,
  EmbedderRemoveResult,
} from '@/types/embedder-bridge'

import { abortedEmbedError } from './cancel'
import { withLocalModelHold } from './removal-mark'
import type { ExecutionProviderName } from '../execution-providers'
import { deriveInstalledModels, type InstalledModelInfo, type LastTestOutcome } from '../installed'
import { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from '../types'

export type LocalEmbedResult = {
  vectors: Float32Array[]
  dim: number
  /** Indices of the input texts the tokenizer cut before inference. */
  truncated: number[]
}

function resolveBridge() {
  const bridge = globalThis.window?.aventurasEmbedder
  if (!bridge) {
    throw new EmbedderInitError('Embedder bridge unavailable — Electron preload not loaded.')
  }
  return bridge
}

export function envelopeToError(
  envelope: EmbedderErrorEnvelope,
): EmbedderInitError | EmbedderCallError | EmbedderCancelledError {
  if (envelope.kind === 'cancelled') {
    logger.debug('embedder.local_embed_cancelled', { error: envelope.message })
    // Its own class, so a consumer holding only the two failure tiers cannot
    // handle a stop as a fault.
    return new EmbedderCancelledError(envelope.message)
  }
  logger.error('embedder.local_runtime_failed', {
    kind: envelope.kind,
    error: envelope.message,
  })
  // instanceof can't survive the IPC boundary — the {kind} tag is the contract.
  return envelope.kind === 'init'
    ? new EmbedderInitError(envelope.message)
    : new EmbedderCallError(envelope.message)
}

function unwrapEmbed(result: Awaited<ReturnType<EmbedderBridge['embed']>>): LocalEmbedResult {
  if (!result.ok) throw envelopeToError(result.error)
  return {
    vectors: result.vectors.map((v) => Float32Array.from(v)),
    dim: result.dim,
    truncated: result.truncated,
  }
}

export function embedLocal(
  modelId: string,
  texts: string[],
  signal?: AbortSignal,
): Promise<LocalEmbedResult> {
  return withLocalModelHold(modelId, () => embedThroughBridge(modelId, texts, signal))
}

async function embedThroughBridge(
  modelId: string,
  texts: string[],
  signal?: AbortSignal,
): Promise<LocalEmbedResult> {
  const bridge = resolveBridge()
  if (!signal) return unwrapEmbed(await bridge.embed({ modelId, texts }))

  // Classified, not assumed a stop: a bounded signal can expire during
  // runSyncStage's pre-embed queries and arrive here as a pre-flight abort.
  if (signal.aborted) throw abortedEmbedError(signal)
  // Main keys its abort on this id, so a cancel must name the same one; released in
  // the finally — the longer-lived pipeline signal would cancel a retired request.
  const requestId = crypto.randomUUID()
  const onAbort = (): void => {
    void bridge.cancelEmbed({ requestId }).catch((error: unknown) => {
      // Best-effort side channel: the embed fails through the signal anyway, so
      // a dead cancel must not surface as an unattributed unhandled rejection.
      logger.warn('embedder.cancel_embed_failed', { error: messageOf(error) })
    })
  }
  signal.addEventListener('abort', onAbort)
  let result
  try {
    result = await bridge.embed({ modelId, texts, requestId })
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
  // A bounded signal expiring aborts the embed exactly as a user stop does, and
  // main can only see that it was aborted — the reason lives on this side.
  if (!result.ok && result.error.kind === 'cancelled') throw abortedEmbedError(signal)
  return unwrapEmbed(result)
}

/** Desktop counterpart: main owns the tokenizer, so an exact count is one IPC hop. */
export function countTokensLocal(modelId: string, texts: string[]): Promise<number[]> {
  return withLocalModelHold(modelId, async () => {
    if (texts.length === 0) return []
    const result = await resolveBridge().countTokens({ modelId, texts })
    if (!result.ok) throw envelopeToError(result.error)
    return result.counts
  })
}

export function smokeTestLocal(modelId: string): Promise<{ dim: number }> {
  return withLocalModelHold(modelId, async () => {
    const result = await resolveBridge().smokeTest({ modelId })
    if (!result.ok) throw envelopeToError(result.error)
    return { dim: result.dim }
  })
}

const EP_CHANGE_REFUSAL_COPY = {
  'folder-held': 'embedder:executionProvider.refused.folderHeld',
  'change-running': 'embedder:executionProvider.refused.changeRunning',
} as const satisfies Record<EmbedderEpChangeRefusal, string>

/** Main smoke-tests `ep` first when asked, writes runtime.json and retires the model's cached
 *  session; a refusal or a failed test rejects with EmbedderInitError and changes nothing. A
 *  refusal main types carries its copy; any other carries main's message. */
export function setLocalModelEp(
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
  opts: { test: boolean },
): Promise<void> {
  return withLocalModelHold(modelId, async () => {
    const result = await resolveBridge().setRuntimeEp({ modelId, ep, source, test: opts.test })
    if (result.ok) return
    throw new EmbedderInitError(
      'reason' in result ? t(EP_CHANGE_REFUSAL_COPY[result.reason]) : result.message,
    )
  })
}

/** Main can't import lib/, so the catalog backfill and the health derivation run here. */
export async function listInstalledLocal(): Promise<InstalledModelInfo[]> {
  return deriveInstalledModels(await resolveBridge().listInstalled())
}

export async function recordLocalTestOutcome(
  modelId: string,
  outcome: LastTestOutcome,
): Promise<void> {
  const result = await resolveBridge().recordTestOutcome({ modelId, outcome })
  if (!result.ok) throw new Error(result.message)
}

/** Main evicts the model's cached pipeline and tokenizer, then deletes its folder; `busy` when one of
 *  main's own calls holds it, which the renderer's hold can miss after a reload. */
export async function removeInstalledLocal(modelId: string): Promise<EmbedderRemoveResult> {
  return resolveBridge().removeInstalled({ modelId })
}
