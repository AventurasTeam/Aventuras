import { File, type Directory } from 'expo-file-system'

import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete()
  } catch (error) {
    logger.warn('embedder.file_cleanup_failed', { file: file.uri, error: messageOf(error) })
  }
}

function putBack(aside: File, name: string): void {
  try {
    aside.rename(name)
  } catch (error) {
    logger.warn('embedder.file_restore_failed', { file: aside.uri, error: messageOf(error) })
  }
}

/**
 * Replaces `dir/name` with `text` through a temp file. expo's File.rename refuses an existing
 * destination, so the old file moves aside first and back if the swap fails; if the put-back
 * fails too (logged), `name` is gone and the old contents stay in `<name>.<uuid>.old`.
 */
export function replaceFileText(dir: Directory, name: string, text: string): void {
  const stamp = crypto.randomUUID()
  const temp = new File(dir, `${name}.${stamp}.tmp`)
  const aside = new File(dir, `${name}.${stamp}.old`)
  let setAside = false
  try {
    temp.write(text)
    const current = new File(dir, name)
    if (current.exists) {
      current.rename(aside.name)
      setAside = true
    }
    temp.rename(name)
  } catch (error) {
    if (setAside) putBack(aside, name)
    deleteQuietly(temp)
    throw error
  }
  if (setAside) deleteQuietly(aside)
}
