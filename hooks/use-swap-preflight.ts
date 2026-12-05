import { useEffect, useState } from 'react'

import type { StorySettings } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { checkSwapTarget, type SwapPreflight } from '@/lib/embedder-swap'
import {
  appSettingsStore,
  installedModelsStore,
  type AppSettingsSnapshot,
  type InstalledModelsState,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

export type SwapPreflightState = { status: 'checking' } | SwapPreflight

type Check = (settings: StorySettings) => Promise<SwapPreflight>

/** A settled check, with the inputs it ran on: a result for other inputs reads as checking. */
type Settled = {
  settings: StorySettings
  inventory: InstalledModelsState
  providers: AppSettingsSnapshot['providers']
  check: Check
  result: SwapPreflight
}

const CHECKING: SwapPreflightState = { status: 'checking' }

/**
 * The open-time pre-flight of a story's swap marker (retrieval.md → Model swap UX). Runs while
 * `enabled`, and again when the installed models or the providers change, so returning after a
 * reinstall re-enables `Resume`.
 */
export function useSwapPreflight(
  settings: StorySettings | null,
  enabled: boolean,
  check: Check = checkSwapTarget,
): SwapPreflightState {
  const inventory = installedModelsStore.useInstalledModels((s) => s)
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const [settled, setSettled] = useState<Settled | null>(null)

  useEffect(() => {
    if (!enabled || settings == null) {
      setSettled(null)
      return undefined
    }
    let live = true
    const publish = (result: SwapPreflight) => {
      if (live) setSettled({ settings, inventory, providers, check, result })
    }
    check(settings).then(publish, (error: unknown) => {
      // Not a definitive failure: a resume attempt reports the real error inline.
      logger.warn('embedder.swap_preflight_failed', { error: messageOf(error) })
      publish({ status: 'resolvable' })
    })
    return () => {
      live = false
    }
  }, [enabled, settings, inventory, providers, check])

  if (!enabled || settings == null || settled == null) return CHECKING
  const current =
    settled.settings === settings &&
    settled.inventory === inventory &&
    settled.providers === providers &&
    settled.check === check
  return current ? settled.result : CHECKING
}
