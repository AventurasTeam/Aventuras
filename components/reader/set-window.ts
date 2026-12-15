import {
  settingsTabHref,
  settingsWindowEditHref,
  type SettingsWindowEditHref,
} from '@/components/app-settings/settings-links'
import { resolveModel, type ResolveModelConfig, type StoryOverrideTarget } from '@/lib/ai'
import type { FailureModelRef } from '@/lib/db'
import { t } from '@/lib/i18n'

export type SetWindowHref = SettingsWindowEditHref | '/settings?tab=providers'

/**
 * Where `Set window` lands (app-settings.md → Context window): the model the failure persisted;
 * else, on an entry written before it did, the slot's model as `config` resolves it (the story's
 * override first); else the Providers tab.
 */
export function setWindowHref(
  modelRef: FailureModelRef | undefined,
  slot: StoryOverrideTarget,
  config: ResolveModelConfig,
): SetWindowHref {
  if (modelRef !== undefined) return settingsWindowEditHref(modelRef.providerId, modelRef.modelId)
  const resolved = resolveModel(slot, config)
  if (resolved.ok) return settingsWindowEditHref(resolved.providerId, resolved.modelId)
  return settingsTabHref('providers')
}

/** The `Set window` label every reader surface shows. */
export function setWindowLabel(): string {
  return t('reader:systemEntry.setWindow')
}
