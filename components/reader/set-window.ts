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

/** A `Set window` press that failed, logged and toasted: nothing else would show it. */
export function reportSetWindowFailure(error: unknown, fields: Record<string, unknown>): void {
  logger.error('reader.set_window_failed', { ...fields, error: messageOf(error) })
  toast.error(t('reader:systemEntry.setWindowFailed'))
}

export type OpenSetWindowDeps<H> = {
  href: () => H
  guard: (proceed: () => void) => void
  open: (href: H) => void
  /** Logged with a failure. */
  fields: Record<string, unknown>
}

/**
 * Runs `step` once `guard` lets it through. Settles, handing `report` a throw from either, the
 * step's when the guard runs it later included: a press the reader document fires must not reject.
 */
export function runGuarded(
  guard: (proceed: () => void) => void,
  step: () => void,
  report: (error: unknown) => void,
): void {
  try {
    guard(() => {
      try {
        step()
      } catch (error: unknown) {
        report(error)
      }
    })
  } catch (error: unknown) {
    report(error)
  }
}

/**
 * Builds a `Set window` link and opens it once `guard` lets it through. Settles, reporting a throw
 * from any step, the open's when the guard runs it later included: no caller of a press catches.
 */
export function openSetWindow<H>({ href, guard, open, fields }: OpenSetWindowDeps<H>): void {
  const report = (error: unknown) => reportSetWindowFailure(error, fields)
  let target: H
  try {
    target = href()
  } catch (error: unknown) {
    report(error)
    return
  }
  runGuarded(guard, () => open(target), report)
}

export type PushSetWindowDeps = {
  modelRef: FailureModelRef | null | undefined
  readConfig: () => ResolveModelConfig
  push: (href: SetWindowHref) => void
  /**
   * The reader's edit guard: runs `proceed` at once, or once the edit answers clean, saves or
   * discards; never on Cancel, while the reader is held, or after the screen loses focus.
   */
  guard: (proceed: () => void) => void
  branchId: string
}

/**
 * The reader document's `Set window`: the narrative's link, resolved at the press and pushed once
 * the guard lets it through. Settles: a rejection would re-reject inside the WebView, unlogged.
 */
export function pushSetWindow({
  modelRef,
  readConfig,
  push,
  guard,
  branchId,
}: PushSetWindowDeps): void {
  openSetWindow({
    href: () => setWindowHref(modelRef, 'narrative', readConfig()),
    guard,
    open: push,
    fields: { branchId },
  })
}

/** The `Set window` label every reader surface shows. */
export function setWindowLabel(): string {
  return t('reader:systemEntry.setWindow')
}
