import type { JsonFile } from './envelope'

/** A download leaves no file of the app's own behind; native keeps the last shared one. */
export function clearSharedFiles(): void {}

/**
 * Resolves at the download hand-off: a cancelled or failed write never rejects, so a failed desktop
 * save goes unreported (the main-process fix is docs/implementation/roadmap.md → M9.4).
 */
export async function saveJsonFile(file: JsonFile): Promise<void> {
  const url = URL.createObjectURL(new Blob([file.contents], { type: 'application/json' }))
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file.fileName
    anchor.click()
  } finally {
    // A later turn: the download must have taken the URL before it is revoked.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}
