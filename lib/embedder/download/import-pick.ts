// Desktop: main opens the file picker and keeps the paths (electron/embedder/imports.ts), so the
// bundle carries names, sizes and main's handle. Android's copy is import-pick.native.ts.
import type { ImportBundle } from '@/components/compounds/embedder-download-dialog-machine'
import type { EmbedderBridge } from '@/types/embedder-bridge'

function resolveBridge(): EmbedderBridge {
  const bridge = globalThis.window?.aventurasEmbedder
  if (!bridge) {
    throw new Error('Embedder bridge unavailable — Electron preload not loaded.')
  }
  return bridge
}

/** The picked files, or null when the user cancels; a refused pick throws main's message. */
export async function pickImportFiles(): Promise<ImportBundle | null> {
  const result = await resolveBridge().pickImportFiles()
  if (!result.ok) throw new Error(result.message)
  if (result.pick === null) return null
  return { handle: result.pick.handle, files: result.pick.files }
}

/** Drops main's paths for a pick. Without the bridge there is no pick to drop. */
export async function releaseImportPick(handle: string): Promise<void> {
  await globalThis.window?.aventurasEmbedder?.releaseImportPick({ handle })
}
