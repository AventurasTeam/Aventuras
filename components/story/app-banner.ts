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
import { resolveEmbedderGate, type EmbedderGateResult } from '@/lib/embedder'
import type { InstalledModelsState } from '@/lib/stores'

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
  | { kind: 'no-providers'; href: ReturnType<typeof settingsTabHref<'providers'>> }
  | { kind: 'no-embedder'; href: ReturnType<typeof embedderGateSettingsHref> }
  | { kind: 'profile-errors'; count: number; href: SettingsProfileHref | SettingsSlotHref }

/** The gate's answer on the app default, else the state of the listing a local default waits on. */
export type BannerEmbedderGate =
  | { status: 'answered'; gate: EmbedderGateResult }
  | { status: 'pending' }
  | { status: 'failed' }

/**
 * The story-creation gate on the app default. A provider backend skips the listing; a local one has
 * no answer while it is pending or failed, which is not "nothing installed".
 */
export function bannerEmbedderGate(
  app: BannerApp,
  listing: InstalledModelsState,
): BannerEmbedderGate {
  if (app.defaultStorySettings.embeddingBackend === 'provider') {
    return { status: 'answered', gate: resolveEmbedderGate(app, []) }
  }
  switch (listing.status) {
    case 'loading':
      return { status: 'pending' }
    case 'error':
      return { status: 'failed' }
    case 'ready':
      return { status: 'answered', gate: resolveEmbedderGate(app, listing.models) }
  }
}

function holdsStoredProfile(app: BannerApp, slot: LiveAgentId): boolean {
  if (!Object.hasOwn(app.assignments, slot)) return false
  const profileId = app.assignments[slot]
  return app.profiles.some((profile) => profile.id === profileId)
}

/**
 * Broken profiles (narrative first, agents in stored order), then live slots with no stored
 * profile.
 */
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
export function resolveAppBanner(app: BannerApp, embedder: BannerEmbedderGate): AppBanner | null {
  if (app.providers.length === 0) {
    return { kind: 'no-providers', href: settingsTabHref('providers') }
  }
  // A banner shown now could give way to no-embedder when the listing lands.
  if (embedder.status === 'pending') return null
  if (embedder.status === 'answered' && !embedder.gate.usable) {
    return { kind: 'no-embedder', href: embedderGateSettingsHref(embedder.gate.reason) }
  }
  const problems = bannerProblems(app)
  if (problems.length === 0) return null
  return { kind: 'profile-errors', count: problems.length, href: problemHref(problems[0]) }
}
