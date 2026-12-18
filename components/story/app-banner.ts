import {
  embedderGateSettingsHref,
  settingsProfileHref,
  settingsSlotHref,
  settingsTabHref,
  type SettingsProfileHref,
  type SettingsSlotHref,
} from '@/components/app-settings/settings-links'
import { LIVE_AGENT_IDS, profileProblemsOf, type LiveAgentId } from '@/lib/ai'
import type { ModelProfile, ProviderInstance, StorySettings } from '@/lib/db'
import {
  resolveEmbedderGate,
  type EmbedderGateResult,
  type InstalledModelInfo,
} from '@/lib/embedder'

export type BannerApp = {
  providers: readonly ProviderInstance[]
  profiles: readonly ModelProfile[]
  assignments: Readonly<Record<string, string>>
  embeddingModelId: string | null
  embeddingProviderId: string | null
  defaultStorySettings: Partial<StorySettings>
}

export type BannerProblem =
  | { kind: 'profile'; profileId: string }
  | { kind: 'slot'; slot: LiveAgentId }

export type AppBanner =
  | { kind: 'no-providers'; href: '/settings?tab=providers' }
  | {
      kind: 'no-embedder'
      href: '/settings?tab=embedding-models' | '/settings?tab=providers' | '/settings?tab=memory'
    }
  | { kind: 'profile-errors'; count: number; href: SettingsProfileHref | SettingsSlotHref }

/**
 * The story-creation gate on the app default. A provider backend never reads the listing; a local
 * one has no answer (null) while the listing is pending or failed, which is not "nothing installed".
 */
export function bannerEmbedderGate(
  app: BannerApp,
  installed: readonly InstalledModelInfo[] | null,
): EmbedderGateResult | null {
  if (app.defaultStorySettings.embeddingBackend === 'provider') return resolveEmbedderGate(app, [])
  return installed === null ? null : resolveEmbedderGate(app, installed)
}

function holdsStoredProfile(app: BannerApp, slot: LiveAgentId): boolean {
  if (!Object.hasOwn(app.assignments, slot)) return false
  const profileId = app.assignments[slot]
  return app.profiles.some((profile) => profile.id === profileId)
}

/** Broken profiles, the narrative first and agents in stored order, then live slots left unusable. */
export function bannerProblems(app: BannerApp): BannerProblem[] {
  const ordered = [
    ...app.profiles.filter((profile) => profile.kind === 'narrative'),
    ...app.profiles.filter((profile) => profile.kind === 'agent'),
  ]
  const profiles = ordered
    .filter((profile) => profileProblemsOf(profile, app.providers) !== null)
    .map((profile): BannerProblem => ({ kind: 'profile', profileId: profile.id }))
  const slots = LIVE_AGENT_IDS.filter((slot) => !holdsStoredProfile(app, slot)).map(
    (slot): BannerProblem => ({ kind: 'slot', slot }),
  )
  return [...profiles, ...slots]
}

function problemHref(problem: BannerProblem): SettingsProfileHref | SettingsSlotHref {
  return problem.kind === 'profile'
    ? settingsProfileHref(problem.profileId)
    : settingsSlotHref(problem.slot)
}

/** The one banner banners.md's priority picks: no-providers, no-embedder, profile-errors. */
export function resolveAppBanner(
  app: BannerApp,
  embedderGate: EmbedderGateResult | null,
): AppBanner | null {
  if (app.providers.length === 0) {
    return { kind: 'no-providers', href: settingsTabHref('providers') }
  }
  if (embedderGate !== null && !embedderGate.usable) {
    return { kind: 'no-embedder', href: embedderGateSettingsHref(embedderGate.reason) }
  }
  const problems = bannerProblems(app)
  if (problems.length === 0) return null
  return { kind: 'profile-errors', count: problems.length, href: problemHref(problems[0]) }
}
