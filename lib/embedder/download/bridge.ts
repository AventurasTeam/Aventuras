import type { EmbedderBridge } from '@/types/embedder-bridge'

export function resolveBridge(): EmbedderBridge {
  const bridge = globalThis.window?.aventurasEmbedder
  if (!bridge) {
    throw new Error('Embedder bridge unavailable — Electron preload not loaded.')
  }
  return bridge
}
