// Persisted in pipeline_runs.kind and read back by boot recovery: neither value may ever change.
export const CHAPTER_CLOSE_KIND = 'chapter-close'
export const CHAPTER_SUMMARY_REGEN_KIND = 'chapter-summary-regen'

/** A re-run's gate kind, never a pipeline's: a re-run runs as CHAPTER_CLOSE_KIND. */
export const CHAPTER_CLOSE_RERUN = 'chapter-close-rerun'
