import type {
  RetrievalSnapshot,
  RetrievalSnapshotEntry,
} from '#lib/services/ai/retrieval/retrievalSnapshot.ts'
import {
  newestNarration,
  responseReview,
  type ResponseReview,
} from '#lib/services/ai/generation/styleReviewSelection.ts'
import type { Entry, EntryInjectionMode, StoryEntry, StyleReview } from '#lib/types/index.ts'
import type { ContextRecord, InjectedTexts } from './contextRecords'

type PathEntry = Pick<StoryEntry, 'id' | 'type' | 'metadata'>

/** Where a narration is looked up: the open branch, and this session's turns. */
export interface ContextSource {
  /** The branch's path, oldest first. */
  entries: readonly PathEntry[]
  records: readonly ContextRecord[]
  /** The narration being generated, which is not on the path yet. */
  inProgressId: string | null
}

export type RetrievedContext =
  | { status: 'pending' }
  | {
      status: 'recorded'
      /** Null when nothing was retrieved. */
      snapshot: RetrievalSnapshot | null
      /** Null when the text was not kept. */
      texts: InjectedTexts | null
    }
  | { status: 'unrecorded' }

export type ResponseContext = RetrievedContext & { review: ResponseReview }

/** The turn in progress, or else the branch's latest narration. */
export function currentNarrationId({
  entries,
  inProgressId,
}: Pick<ContextSource, 'entries' | 'inProgressId'>): string | null {
  return inProgressId ?? newestNarration(entries)
}

/** `targetId`, or the current turn for null and once that narration was abandoned or deleted. */
export function shownNarrationId(targetId: string | null, source: ContextSource): string | null {
  const exists =
    targetId !== null &&
    (targetId === source.inProgressId || source.entries.some((entry) => entry.id === targetId))
  return exists ? targetId : currentNarrationId(source)
}

/** Never answers from another narration: a gap is reported as one. */
export function retrievedContext(
  narrationId: string | null,
  { entries, records, inProgressId }: ContextSource,
): RetrievedContext {
  if (narrationId === null) return { status: 'unrecorded' }

  const record = records.find((r) => r.narrationId === narrationId)
  if (record?.retrieval) return { status: 'recorded', ...record.retrieval }
  if (record || narrationId === inProgressId) return { status: 'pending' }

  const metadata = entries.findLast((entry) => entry.id === narrationId)?.metadata
  return hasMetadataContext(metadata)
    ? { status: 'recorded', snapshot: savedSnapshot(metadata?.retrievalSnapshot), texts: null }
    : { status: 'unrecorded' }
}

export function responseContext(
  narrationId: string | null,
  source: ContextSource,
  reviews: readonly StyleReview[],
): ResponseContext {
  const used = source.records.find((r) => r.narrationId === narrationId)?.styleReviewUsed
  return {
    ...retrievedContext(narrationId, source),
    review: responseReview(source.entries, reviews, narrationId, used),
  }
}

/** Whether a card offers its context. Runs per mounted card, so it does not scan the story. */
export function hasResponseContext(entry: PathEntry, records: readonly ContextRecord[]): boolean {
  return (
    entry.type === 'narration' &&
    (hasMetadataContext(entry.metadata) || records.some((r) => r.narrationId === entry.id))
  )
}

/** Metadata from an imported or synced file is not validated: what cannot be shown is left out. */
function savedSnapshot(snapshot: RetrievalSnapshot | null | undefined): RetrievalSnapshot | null {
  if (!snapshot) return null
  const readable = (rows: RetrievalSnapshotEntry[]) =>
    Array.isArray(rows)
      ? rows
          .filter((row) => typeof row === 'object' && row !== null)
          .map((row) => (typeof row.reason === 'string' ? row : { ...row, reason: undefined }))
      : []
  return {
    ...snapshot,
    lorebook: readable(snapshot.lorebook),
    worldState: readable(snapshot.worldState),
  }
}

function hasMetadataContext(metadata: StoryEntry['metadata'] | undefined): boolean {
  return !!metadata?.retrievalSnapshot || !!metadata?.styleReviewUsed
}

export type ContextActions = 'enabled' | 'disabled' | 'hidden'

/** ADR(response-context-per-narration): the controls act on the story as it is now. */
export function contextActions(
  narrationId: string | null,
  { entries, inProgressId }: Pick<ContextSource, 'entries' | 'inProgressId'>,
  turnRunning: boolean,
): ContextActions {
  if (narrationId !== null && narrationId === inProgressId) return 'disabled'
  if (narrationId !== newestNarration(entries)) return 'hidden'
  return turnRunning ? 'disabled' : 'enabled'
}

/**
 * Whether the running turn's end leaves the controls usable on this narration: it is the turn's
 * own, still being generated or already saved. An earlier one loses them to the new narration.
 */
export function unlocksWithTurn(
  narrationId: string | null,
  { entries, inProgressId }: Pick<ContextSource, 'entries' | 'inProgressId'>,
  isGenerating: boolean,
): boolean {
  if (narrationId === null) return false
  if (inProgressId !== null) return narrationId === inProgressId
  return isGenerating && narrationId === newestNarration(entries)
}

/** The entry a recorded row stands for now. An edit on a branch may have put an override in place. */
export function liveLorebookEntry<T extends Pick<Entry, 'id' | 'overridesId'>>(
  recordedId: string,
  entries: readonly T[],
): T | undefined {
  return (
    entries.find((entry) => entry.id === recordedId) ??
    entries.find((entry) => entry.overridesId === recordedId)
  )
}

/**
 * What became of an entry this response included as always active, or null while it still is.
 * The modes are named as the lorebook editor names them.
 */
export function inclusionChange(name: string, mode: EntryInjectionMode): string | null {
  switch (mode) {
    case 'always':
      return null
    case 'keyword':
      return `"${name}" is now set to Automatic. From the next response, it is no longer always included, only when keywords or the AI pick it, it is carried over, or there is room.`
    case 'never':
      return `"${name}" is now Disabled. From the next response, it is not included.`
  }
}

/**
 * Why no lorebook entry stands for a recorded row. A branch's own copies have new IDs, so on a
 * narration `inherited` from another branch a missing match does not mean the entry is gone.
 */
export function unmatchedEntry(name: string, inherited: boolean): string {
  return inherited
    ? `"${name}" can't be matched in this branch. This response was made in another branch, and this one has its own copies of the entries. Its next response will have the buttons.`
    : `"${name}" is unavailable. The entry this response used is no longer in the lorebook.`
}
