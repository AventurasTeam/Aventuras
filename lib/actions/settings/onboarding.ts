import { defaultProviderDisplayName, PROVIDER_DEFAULTS, type ProviderDefaultsTable } from '@/lib/ai'
import type { SqlOp } from '@/lib/db'
import type { DensitySetting } from '@/lib/density'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t, type UiLanguage } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { setAppearanceDensity, setAppearanceThemeId } from './appearance'
import { setEmbedderDefaultsOps, type EmbedderDefaultsInput } from './embedder'
import { AppSettingsStaleStoreError } from './errors'
import { setUiLanguage } from './language'
import {
  buildOnboardingProvider,
  onboardingNarrativeModel,
  onboardingSeedTable,
  type OnboardingProbedEmbedder,
  type OnboardingProviderInput,
} from './onboarding-values'
import { appSettingsUpdateOp, persistAppSettingsOps } from './persist'
import { buildProfileSeedOps } from './provider-defaults'
import { addProviderOps } from './providers'
import type { DbCtx } from '../types'

/** Step 1's three values; the language is a bundled code, as `LanguagePicker` takes it. */
export type OnboardingBasics = { themeId: string; density: DensitySetting; uiLanguage: UiLanguage }

/** The embedder `Finish` sets: a ready curated install, or a provider model with its probed dimension. */
export type OnboardingEmbedderPick =
  | { backend: 'local'; modelId: string }
  | { backend: 'provider'; modelId: string; dim: number }

/** One exit and what it writes. */
export type OnboardingExit =
  | { kind: 'skip-basics'; basics: OnboardingBasics }
  | { kind: 'stamp' }
  | { kind: 'seed'; provider: OnboardingProviderInput }
  | { kind: 'finish'; provider: OnboardingProviderInput; embedder: OnboardingEmbedderPick }

export type OnboardingExitResult = { narrativeModelId: string | null }

type SeedingExit = Extract<OnboardingExit, { kind: 'seed' | 'finish' }>

/**
 * Step 1's setters in turn. A stale write (C2) is remembered and the next still runs; any other
 * failure rejects at once, the earlier writes landed.
 */
export async function writeOnboardingBasics(
  basics: OnboardingBasics,
  ctx: DbCtx,
): Promise<{ stale: boolean }> {
  const writes = [
    ['theme', () => setAppearanceThemeId(basics.themeId, ctx)],
    ['density', () => setAppearanceDensity(basics.density, ctx)],
    ['language', () => setUiLanguage(basics.uiLanguage, ctx)],
  ] as const
  let stale = false
  for (const [setter, write] of writes) {
    try {
      await write()
    } catch (error) {
      if (!(error instanceof AppSettingsStaleStoreError)) {
        logger.error('action_layer.onboarding_basics_setter_failed', {
          setter,
          error: redactSecretsInText(messageOf(error)),
        })
        throw error
      }
      stale = true
    }
  }
  return { stale }
}

function stampOp(db: DbCtx['db']): SqlOp {
  return appSettingsUpdateOp(db, { onboardingCompletedAt: Date.now() })
}

function probedOf(exit: SeedingExit): OnboardingProbedEmbedder | null {
  return exit.kind === 'finish' && exit.embedder.backend === 'provider'
    ? { modelId: exit.embedder.modelId, dim: exit.embedder.dim }
    : null
}

function embedderDefaultsOf(
  pick: OnboardingEmbedderPick,
  providerId: string,
): EmbedderDefaultsInput {
  return pick.backend === 'local'
    ? { backend: 'local', modelId: pick.modelId, providerId: null }
    : { backend: 'provider', providerId, modelId: pick.modelId }
}

// The provider is parsed before any op is built, so a value the schema refuses writes nothing.
function seedingOps(exit: SeedingExit, db: DbCtx['db'], table: ProviderDefaultsTable): SqlOp[] {
  const input = exit.provider
  const namesInUse = appSettingsStore.getAppSettings().providers.map((p) => p.displayName)
  const displayName = defaultProviderDisplayName(
    t(`settings:providers.types.${input.type}`),
    namesInUse,
  )
  const provider = buildOnboardingProvider(input, displayName, probedOf(exit))
  return [
    ...addProviderOps(provider, db),
    // addProviderOps sets the pointer only when none is set (R20); a database here may hold one.
    appSettingsUpdateOp(db, { defaultProviderId: provider.id }),
    ...buildProfileSeedOps({ provider, table: onboardingSeedTable(input, table) }, db),
    ...(exit.kind === 'finish'
      ? setEmbedderDefaultsOps(embedderDefaultsOf(exit.embedder, provider.id), db)
      : []),
    stampOp(db),
  ]
}

/**
 * Runs one exit. A seeding exit is one transaction and one re-read, so its failed transaction
 * rejects with the row as it was. Rejects with `AppSettingsStaleStoreError` when the commit landed
 * but the re-read failed.
 */
export async function completeOnboarding(
  exit: OnboardingExit,
  ctx: DbCtx,
  opts?: { table?: ProviderDefaultsTable },
): Promise<OnboardingExitResult> {
  const table = opts?.table ?? PROVIDER_DEFAULTS
  switch (exit.kind) {
    case 'skip-basics':
      // The stamp's re-read is the one that counts, so a stale basics write needs no report.
      await writeOnboardingBasics(exit.basics, ctx)
      await persistAppSettingsOps([stampOp(ctx.db)], ctx)
      return { narrativeModelId: null }
    case 'stamp':
      await persistAppSettingsOps([stampOp(ctx.db)], ctx)
      return { narrativeModelId: null }
    case 'seed':
    case 'finish':
      await persistAppSettingsOps(seedingOps(exit, ctx.db, table), ctx)
      return { narrativeModelId: onboardingNarrativeModel(exit.provider, table) }
  }
}
