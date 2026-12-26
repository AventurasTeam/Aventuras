import type { EmbedDescriptions } from '@/lib/classifier'

/** `EmbedDescriptions` plus the run's action id, which its provider calls are captured under. */
export type RunEmbedDescriptions = (
  texts: string[],
  signal: AbortSignal,
  actionId: string,
) => ReturnType<EmbedDescriptions>

// Matching degrades to an unflagged or a flagged create, never a failed pass, when boot has not
// wired a real embedder.
const NO_EMBEDDER: RunEmbedDescriptions = async () => ({ vectors: [], dim: 0 })

// Injected so tests drive the similarity bands deterministically and so the embedder
// composition (config and provider resolution) stays in lib/embedder-swap, wired at boot.
let embedDescriptions: RunEmbedDescriptions = NO_EMBEDDER

export function configureClassifierEmbedder(fn: RunEmbedDescriptions): void {
  embedDescriptions = fn
}

export function __resetClassifierEmbedder(): void {
  embedDescriptions = NO_EMBEDDER
}

/** The boot-injected embedder, bound to a run; a no-op one (empty vectors) until boot wires it. */
export function classifierEmbedder(actionId: string): EmbedDescriptions {
  return (texts, signal) => embedDescriptions(texts, signal, actionId)
}
