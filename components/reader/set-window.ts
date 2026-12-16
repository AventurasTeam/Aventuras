import {
  settingsTabHref,
  settingsWindowEditHref,
  type SettingsWindowEditHref,
} from '@/components/app-settings/settings-links'
import { resolveModel, type ResolveModelConfig, type StoryOverrideTarget } from '@/lib/ai'
import type { FailureModelRef } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

export type SetWindowHref = SettingsWindowEditHref | '/settings?tab=providers'

/**
 * Where `Set window` lands (app-settings.md → Context window): the model the failure persisted;
 * else, on an entry written before it did, the slot's model as `config` resolves it (the story's
 * override first); else the Providers tab.
 */
export function setWindowHref(
  modelRef: FailureModelRef | null | undefined,
  slot: StoryOverrideTarget,
  config: ResolveModelConfig,
): SetWindowHref {
  if (modelRef != null) return settingsWindowEditHref(modelRef.providerId, modelRef.modelId)
  const resolved = resolveModel(slot, config)
  if (resolved.ok) return settingsWindowEditHref(resolved.providerId, resolved.modelId)
  return settingsTabHref('providers')
}

export type PushSetWindowDeps = {
  modelRef: FailureModelRef | null | undefined
  readConfig: () => ResolveModelConfig
  push: (href: SetWindowHref) => void
  /** The inline-edit guard: runs `proceed` at once, after a Save or Discard, or never (Cancel). */
  guard: (proceed: () => void) => void
  branchId: string
}

/**
 * The reader document's `Set window`: the narrative's link, resolved at the press and pushed once
 * the guard lets it through. Settles, logging and toasting a failure, the push's after a Save or
 * Discard included, since a rejection would re-reject inside the WebView, unlogged.
 */
export function pushSetWindow({
  modelRef,
  readConfig,
  push,
  guard,
  branchId,
}: PushSetWindowDeps): void {
  const report = (error: unknown) => {
    logger.error('reader.set_window_failed', { branchId, error: messageOf(error) })
    toast.error(t('reader:systemEntry.setWindowFailed'))
  }
  try {
    const href = setWindowHref(modelRef, 'narrative', readConfig())
    guard(() => {
      try {
        push(href)
      } catch (error: unknown) {
        report(error)
      }
    })
  } catch (error: unknown) {
    report(error)
  }
}

/** The `Set window` label every reader surface shows. */
export function setWindowLabel(): string {
  return t('reader:systemEntry.setWindow')
}
