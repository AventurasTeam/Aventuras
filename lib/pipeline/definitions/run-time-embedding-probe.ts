import type { ProviderInstanceWithStub } from '@/lib/ai'
import type { EmbedderTestResult } from '@/lib/embedder'

export type RunTimeEmbeddingProbe = (
  provider: ProviderInstanceWithStub,
  modelId: string,
  signal: AbortSignal,
  actionId: string,
) => Promise<EmbedderTestResult>

// Until boot wires the probe, an unprobed provider fails the run as an unconfigured embedder.
const NOT_CONFIGURED: RunTimeEmbeddingProbe = async () => ({
  ok: false,
  kind: 'init',
  message: 'run-time embedding probe not configured',
})

// Injected: the probe and its write live in lib/actions, which lib/pipeline can't value-import.
let probe: RunTimeEmbeddingProbe = NOT_CONFIGURED

export function configureRunTimeEmbeddingProbe(fn: RunTimeEmbeddingProbe): void {
  probe = fn
}

export function __resetRunTimeEmbeddingProbe(): void {
  probe = NOT_CONFIGURED
}

export function runTimeEmbeddingProbe(): RunTimeEmbeddingProbe {
  return probe
}

export function __runTimeEmbeddingProbeConfigured(): boolean {
  return probe !== NOT_CONFIGURED
}
