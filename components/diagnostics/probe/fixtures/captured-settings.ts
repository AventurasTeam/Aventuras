import { STORY_SETTINGS_DEFAULTS, type ProbeCapturePayload, type StorySettings } from '@/lib/db'

/** Story settings that differ from the capture's in nothing. */
export function settingsAsCaptured({
  params,
  embedding_model_id: model,
}: ProbeCapturePayload): StorySettings {
  const { ranker: _ranker, ...ofTheStory } = params
  return {
    ...STORY_SETTINGS_DEFAULTS,
    ...ofTheStory,
    embedding_model_id: model ?? STORY_SETTINGS_DEFAULTS.embedding_model_id,
  }
}
