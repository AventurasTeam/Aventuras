/** What the narrator was given for one narration, for the Narrative Context window. */

export {
  addContextRecord,
  completeContextRecord,
  dropContextRecord,
  type ContextRecord,
  type ContextRetrieval,
  type InjectedTexts,
} from './contextRecords'

export {
  contextActions,
  currentNarrationId,
  hasResponseContext,
  inclusionChange,
  liveLorebookEntry,
  responseContext,
  retrievedContext,
  shownNarrationId,
  unmatchedEntry,
  unlocksWithTurn,
  type ContextActions,
  type ContextSource,
  type ResponseContext,
  type RetrievedContext,
} from './responseContext'
