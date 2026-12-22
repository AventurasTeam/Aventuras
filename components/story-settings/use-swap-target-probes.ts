import { useCallback, useEffect, useRef, useState } from 'react'

import { toProbeFailure } from '@/components/embedder/probe-failure-text'
import {
  SWAP_TARGET_PROBING,
  type SwapCandidate,
  type SwapTargetProbe,
} from '@/components/embedder/swap-dialog'
import {
  AppSettingsStaleStoreError,
  type ProviderEmbeddingDimInput,
  type ProviderEmbeddingDimResult,
} from '@/lib/actions'
import { resolveModelCapabilities } from '@/lib/ai'
import { embeddingTargetKey, type EmbeddingTarget, type ProviderInstance } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

type EnsureDimension = (input: ProviderEmbeddingDimInput) => Promise<ProviderEmbeddingDimResult>

const READY: SwapTargetProbe = { status: 'ready' }

function probeOutcome(result: ProviderEmbeddingDimResult): SwapTargetProbe {
  if (result.ok) return READY
  return { status: 'failed', failure: toProbeFailure(result) }
}

/**
 * The swap gate's probe state per target key. A result lands only for its own request while its
 * target is a candidate; closing the dialog drops nothing, so a reopen shows what settled.
 */
export function useSwapTargetProbes(
  storyId: string,
  candidates: readonly SwapCandidate[],
  providers: readonly ProviderInstance[],
  ensureDimension: EnsureDimension,
): {
  targetProbes: ReadonlyMap<string, SwapTargetProbe>
  probeTarget: (target: EmbeddingTarget) => void
} {
  const probesRef = useRef<ReadonlyMap<string, SwapTargetProbe>>(new Map())
  const [targetProbes, setTargetProbes] = useState<ReadonlyMap<string, SwapTargetProbe>>(
    () => new Map(),
  )
  // A key's in-flight request; a pruned key loses its token, so that request's result is dropped.
  const inFlight = useRef(new Map<string, number>())
  const lastToken = useRef(0)

  const publish = useCallback((change: (probes: Map<string, SwapTargetProbe>) => void) => {
    const next = new Map(probesRef.current)
    change(next)
    probesRef.current = next
    setTargetProbes(next)
  }, [])

  useEffect(() => {
    const keys = new Set(candidates.map((candidate) => embeddingTargetKey(candidate.target)))
    for (const key of [...inFlight.current.keys()]) {
      if (!keys.has(key)) inFlight.current.delete(key)
    }
    if ([...probesRef.current.keys()].every((key) => keys.has(key))) return
    publish((probes) => {
      for (const key of [...probes.keys()]) {
        if (!keys.has(key)) probes.delete(key)
      }
    })
  }, [candidates, publish])

  const probeTarget = useCallback(
    (target: EmbeddingTarget) => {
      const { providerId, modelId } = target
      if (target.backend !== 'provider' || providerId == null) return
      const key = embeddingTargetKey(target)
      if (resolveModelCapabilities(providerId, modelId, providers)?.embeddingDim != null) {
        inFlight.current.delete(key)
        publish((probes) => probes.set(key, READY))
        return
      }
      // A failed target reruns on a pick; a probing one has its answer coming.
      if (inFlight.current.has(key)) return
      const token = ++lastToken.current
      inFlight.current.set(key, token)
      publish((probes) => probes.set(key, SWAP_TARGET_PROBING))
      const current = () => inFlight.current.get(key) === token
      const settle = (probe: SwapTargetProbe) => {
        if (!current()) return
        inFlight.current.delete(key)
        publish((probes) => probes.set(key, probe))
      }
      ensureDimension({ providerId, modelId }).then(
        (result) => settle(probeOutcome(result)),
        (error: unknown) => {
          // The dimension landed and only the store's re-read failed: C2's "saved, but stale".
          if (error instanceof AppSettingsStaleStoreError) {
            if (current()) toast.warning(t('settings:save.stale'))
            settle(READY)
            return
          }
          logger.warn('embedder.swap_target_dim_probe_failed', {
            storyId,
            modelId,
            error: redactSecretsInText(messageOf(error)),
          })
          settle({ status: 'failed', failure: { kind: 'save', message: messageOf(error) } })
        },
      )
    },
    [storyId, providers, ensureDimension, publish],
  )

  return { targetProbes, probeTarget }
}
