// Not a runtime test (no .test.ts): `pnpm typecheck` validates it, and nothing calls its functions.
// A policy can name the kind, and a start must name its chapter.
import {
  CHAPTER_SUMMARY_REGEN_KIND,
  runPipeline,
  type ConcurrencyPolicy,
  type RunCtx,
} from '@/lib/pipeline'

type CtxWithoutInputs = Omit<RunCtx, 'inputs'>

export const _policy: ConcurrencyPolicy = { blockedBy: ['chapter-summary-regen'] }

export function _startNamingItsChapter(ctx: CtxWithoutInputs) {
  return runPipeline(CHAPTER_SUMMARY_REGEN_KIND, { ...ctx, inputs: { chapterId: 'chap_1' } })
}

export function _startWithoutInputs(ctx: CtxWithoutInputs) {
  // @ts-expect-error the start must name its chapter
  return runPipeline('chapter-summary-regen', ctx)
}
