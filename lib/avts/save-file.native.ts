import { Directory, File, Paths } from 'expo-file-system'

import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import type { JsonFile } from './envelope'

const SHARE_OPTIONS = { mimeType: 'application/json', UTI: 'public.json' } as const

let pendingShare: Promise<void> | undefined

/**
 * Resolves when the share sheet closes, shared or not; rejects if the file or the sheet fails.
 * A call while a share is pending joins that share instead of sharing its own file.
 */
export function saveJsonFile(file: JsonFile): Promise<void> {
  // expo-sharing holds one share app-wide; Android rejects a second one (a double tap).
  pendingShare ??= share(file).finally(() => {
    pendingShare = undefined
  })
  return pendingShare
}

/** Removes the last shared file, unless its share is still pending. Never throws. */
export function clearSharedFiles(): void {
  if (pendingShare === undefined) emptyShareFolder()
}

// A folder of its own, so emptying it touches nothing else in the cache.
function shareFolder(): Directory {
  return new Directory(Paths.cache, 'shared')
}

// Not as the sheet closes: that says nothing of whether the receiving app has read the file yet.
function emptyShareFolder(): void {
  try {
    const folder = shareFolder()
    if (folder.exists) folder.delete()
  } catch (error) {
    logger.warn('app.shared_files_clear_failed', { error: messageOf(error) })
  }
}

async function share(file: JsonFile): Promise<void> {
  // Loaded on demand: a dev client built before expo-sharing fails here, not at module load.
  const Sharing = await import('expo-sharing')
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('saveJsonFile: sharing is not available on this device')
  }
  emptyShareFolder()
  const folder = shareFolder()
  folder.create({ intermediates: true, idempotent: true })
  const target = new File(folder, file.fileName)
  target.create({ overwrite: true })
  target.write(file.contents)
  await Sharing.shareAsync(target.uri, { ...SHARE_OPTIONS, dialogTitle: file.fileName })
}
