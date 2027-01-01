import { and, eq } from 'drizzle-orm'

import type { GroupOutcome } from '@/lib/actions/types'
import { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { chapters, type Chapter } from '@/lib/db'
import { turnCaptureSink } from '@/lib/diagnostics'

import { cutChapterRangeParts } from './chapter-close-metadata'
import {
  readMetadataInputs,
  REGEN_METADATA_SITE,
  requestChapterMetadata,
} from './chapter-close-metadata-call'
import type { NormalizedChapterMetadata } from './chapter-metadata-schema'
import { CHAPTER_SUMMARY_REGEN_PHASE, CLOSE_TARGET, type CloseRange } from './intermediates'
import { PER_TURN_KIND } from './per-turn'
import { SUGGESTION_REFRESH_KIND } from './suggestion-refresh'
import { definePipeline } from '../authoring/define'
import { getPipeline } from '../authoring/registry'
import type {
  PhaseContext,
  PhaseEmittedEvent,
  PhaseFailure,
  PhaseResult,
  PipelineInputMap,
} from '../types'

type ChapterSummaryRegenInput = PipelineInputMap[typeof CHAPTER_SUMMARY_REGEN_KIND]

type MetadataPatch = Partial<Pick<Chapter, 'title' | 'summary' | 'theme' | 'keywords'>>

/** The run's inputs, narrowed: a phase and a stored run both hold them as `unknown`. */
export function chapterSummaryRegenInputs(inputs: unknown): ChapterSummaryRegenInput | null {
  if (typeof inputs !== 'object' || inputs === null || !('chapterId' in inputs)) return null
  const { chapterId } = inputs
  return typeof chapterId === 'string' ? { chapterId } : null
}

const failed = (detail: string): PhaseFailure => ({
  status: 'failed',
  error: {
    kind: 'phase-logic',
    phaseName: CHAPTER_SUMMARY_REGEN_PHASE,
    detail: `${CHAPTER_SUMMARY_REGEN_KIND}: ${detail}`,
  },
})

/** The fields the reply changes, or null when it repeats the row; keywords compare in order. */
function changedFields(row: Chapter, reply: NormalizedChapterMetadata): MetadataPatch | null {
  const patch: MetadataPatch = {}
  if (reply.title !== row.title) patch.title = reply.title
  if (reply.summary !== row.summary) patch.summary = reply.summary
  if (reply.theme !== row.theme) patch.theme = reply.theme
  const sameKeywords =
    reply.keywords.length === row.keywords.length &&
    reply.keywords.every((keyword, i) => keyword === row.keywords[i])
  if (!sameKeywords) patch.keywords = reply.keywords
  return Object.keys(patch).length === 0 ? null : patch
}

/** chapter-close.md → Regenerating a chapter summary: a closed chapter's metadata, asked again. */
export async function* summaryRegenPhase(
  ctx: PhaseContext,
): AsyncGenerator<PhaseEmittedEvent, PhaseResult, GroupOutcome | undefined> {
  const input = chapterSummaryRegenInputs(ctx.inputs)
  if (input === null) return failed('no chapter named')
  const [row] = await ctx.db
    .select()
    .from(chapters)
    .where(and(eq(chapters.branchId, ctx.branchId), eq(chapters.id, input.chapterId)))
  if (!row) return failed(`chapter ${input.chapterId} not found`)
  // Before anything that can fail, so a failed run still names its chapter.
  turnCaptureSink.recordSummary(ctx.actionId, {
    kind: CHAPTER_SUMMARY_REGEN_KIND,
    chapterId: row.id,
    sequenceNumber: row.sequenceNumber,
  })
  const inputs = readMetadataInputs(ctx, REGEN_METADATA_SITE, { before: row.sequenceNumber })
  if ('status' in inputs) return inputs
  const range: CloseRange = {
    chapterId: row.id,
    startEntryId: row.startEntryId,
    endEntryId: row.endEntryId,
  }
  const cut = await cutChapterRangeParts(ctx, range, inputs.modelConfig, REGEN_METADATA_SITE)
  if (!cut.ok) return { status: 'failed', error: cut.error }

  const call = yield* requestChapterMetadata(ctx, range, cut.parts, inputs, REGEN_METADATA_SITE)
  if (call.status !== 'ok') return call
  // The last point a Cancel stops at: past here the run commits whatever this phase wrote.
  if (ctx.abortSignal.aborted) return { status: 'aborted' }
  const patch = changedFields(row, call.metadata)
  if (patch === null) return { status: 'completed' }

  yield {
    type: 'delta_emitted',
    action: {
      kind: 'updateChapter',
      // Never chapter_close: a group of those alone on a chapter's end entry reads as a re-run
      // whose journal is gone, and reversing it would undo the close (rerun-journal.ts).
      source: 'lore_agent',
      payload: { branchId: ctx.branchId, id: row.id, patch },
    },
    entryId: row.endEntryId,
  }
  return { status: 'completed' }
}

/** generation-pipeline.md → V1 declarations. Idempotent: every start calls it. */
export function ensureChapterSummaryRegenPipelineRegistered(): void {
  try {
    getPipeline(CHAPTER_SUMMARY_REGEN_KIND)
  } catch {
    definePipeline({
      kind: CHAPTER_SUMMARY_REGEN_KIND,
      phases: [
        {
          name: CHAPTER_SUMMARY_REGEN_PHASE,
          run: summaryRegenPhase,
          resolves: [{ target: CLOSE_TARGET }],
        },
      ],
      affordance: 'pill-and-banner',
      gateBehavior: 'hard-gate',
      concurrencyPolicy: {
        blockedBy: [
          PER_TURN_KIND,
          PERIODIC_CLASSIFIER_KIND,
          CHAPTER_CLOSE_KIND,
          CHAPTER_SUMMARY_REGEN_KIND,
          SUGGESTION_REFRESH_KIND,
        ],
      },
    })
  }
}
