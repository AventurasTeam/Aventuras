// Android file import: the system document picker hands back content URIs, which stay in this
// module behind an opaque handle, so the dialog only ever holds names and sizes (desktop's main
// keeps its paths the same way).
import type { ImportBundle } from '@/components/compounds/embedder-download-dialog-machine'

export type PickedImportFile = { name: string; uri: string; sizeBytes: number }

// No cache copy (IC17): a 300 MB graph would otherwise sit on disk twice while it is staged. If a
// device check finds expo-file-system can't read the provider's content URI, flip this to true and
// delete the cache copies after staging.
const COPY_TO_CACHE = false

const picks = new Map<string, readonly PickedImportFile[]>()

export async function pickImportFiles(): Promise<ImportBundle | null> {
  // Loaded on demand, like the story import's picker: the lib/embedder barrel is evaluated long
  // before anyone picks a file, and an older dev client lacks the picker's native side.
  const { getDocumentAsync } = await import('expo-document-picker')
  const result = await getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: COPY_TO_CACHE,
    type: '*/*',
  })
  if (result.canceled || result.assets.length === 0) return null
  const files = result.assets.map((asset) => ({
    name: asset.name,
    uri: asset.uri,
    sizeBytes: asset.size ?? 0,
  }))
  const handle = crypto.randomUUID()
  picks.set(handle, files)
  return { handle, files: files.map(({ name, sizeBytes }) => ({ name, sizeBytes })) }
}

export async function releaseImportPick(handle: string): Promise<void> {
  picks.delete(handle)
}

/** The picked URIs behind a handle, for the native driver's stage; undefined once released. */
export function resolveImportPick(handle: string): readonly PickedImportFile[] | undefined {
  return picks.get(handle)
}
