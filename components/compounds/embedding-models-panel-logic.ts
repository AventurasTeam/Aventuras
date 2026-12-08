import type { ExecutionProviderName } from '@/lib/embedder'

/**
 * A row's provider change. A saved pick shows until a listing from `refresh`, the installed-models
 * store's token for the scan begun after the write, or a later one lands; a refused one shows its
 * error.
 */
export type EpChange =
  | { status: 'testing'; ep: ExecutionProviderName }
  | { status: 'saved'; ep: ExecutionProviderName; refresh: number }
  | { status: 'refused'; message: string }

/** Keyed by model folder. */
export type EpChanges = Readonly<Record<string, EpChange>>

/**
 * The changes left once the listing of refresh `landed` lands: it confirms each saved pick whose
 * post-write scan it is or follows (an earlier scan may predate the write), and drops the changes
 * of folders it no longer lists. Unchanged input comes back as is.
 */
export function keepUnsettledListed(
  changes: EpChanges,
  installed: readonly { dirName: string }[],
  landed: number,
): EpChanges {
  const kept = Object.entries(changes).filter(
    ([dirName, change]) =>
      !(change.status === 'saved' && change.refresh <= landed) &&
      installed.some((m) => m.dirName === dirName),
  )
  return kept.length === Object.keys(changes).length ? changes : Object.fromEntries(kept)
}

/** The entries of the folders `installed` still lists; unchanged input comes back as is. */
export function keepListedFolders<T>(
  entries: Readonly<Record<string, T>>,
  installed: readonly { dirName: string }[],
): Readonly<Record<string, T>> {
  const kept = Object.entries(entries).filter(([dirName]) =>
    installed.some((m) => m.dirName === dirName),
  )
  return kept.length === Object.keys(entries).length ? entries : Object.fromEntries(kept)
}
