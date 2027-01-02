import type { ResolveTarget } from '@/lib/ai'
import type { CloseReport } from '@/lib/db'

/**
 * Keys phases park run-scoped results under in `ctx.intermediates`; a leaf so a key needn't import
 * its producing phase's dependency graph. The close's keys sit behind `close-intermediates.ts`.
 */

/** Where the retrieval phase parks its outcome; consumers re-narrow to `RetrievalSuccess`. */
export const RETRIEVAL_INTERMEDIATE_KEY = 'retrieval'

/** The close's range, parked by `boundary`; later phases read its rows from SQL by these ids. */
export type CloseRange = Readonly<{ chapterId: string; startEntryId: string; endEntryId: string }>

/** C4: what a close's run builds of its report; `report` adds `version` and `actionId`. */
export type CloseLedger = Pick<CloseReport, 'calls' | 'stopped' | 'noToolCalls'>

/**
 * The model every close call runs on: the metadata part cut reads this target's window, so the
 * prose tasks must run on the same one.
 */
export const CLOSE_TARGET = 'lore-mgmt' satisfies ResolveTarget

/** The close's phase names, shared by its declaration and every phase's `phaseName`. */
export const CLOSE_PHASE = {
  boundary: 'boundary',
  metadata: 'metadata',
  reversal: 'reversal',
  agent: 'agent',
  report: 'report',
} as const

/** A summary regeneration's one phase, shared by its declaration and its calls' `phaseName`. */
export const CHAPTER_SUMMARY_REGEN_PHASE = 'chapter-metadata'
