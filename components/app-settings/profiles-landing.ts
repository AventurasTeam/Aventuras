import { LIVE_AGENT_IDS, type LiveAgentId } from '@/lib/ai'
import type { ModelProfile } from '@/lib/db'

import type { ProfilesLinkRequest } from './settings-links'

/** Where a Profiles link lands: a profile's card, or an agent's Assignments row. */
export type ProfilesLanding =
  | { kind: 'card'; profileId: string }
  | { kind: 'assignment-row'; agent: LiveAgentId }

function isLiveAgentId(value: string): value is LiveAgentId {
  return (LIVE_AGENT_IDS as readonly string[]).includes(value)
}

/** C6's two Profiles links against the stored profiles and assignments; null ignores the link. */
export function profilesLandingOf(
  request: ProfilesLinkRequest,
  config: { profiles: readonly ModelProfile[]; assignments: Readonly<Record<string, string>> },
): ProfilesLanding | null {
  const isStored = (profileId: string) =>
    config.profiles.some((profile) => profile.id === profileId)
  if (request.kind === 'profile') {
    return isStored(request.profileId) ? { kind: 'card', profileId: request.profileId } : null
  }
  const { slot } = request
  if (slot === 'narrative') {
    const narrative = config.profiles.find((profile) => profile.kind === 'narrative')
    return narrative === undefined ? null : { kind: 'card', profileId: narrative.id }
  }
  if (!isLiveAgentId(slot)) return null
  const assigned = Object.hasOwn(config.assignments, slot) ? config.assignments[slot] : undefined
  return assigned !== undefined && isStored(assigned)
    ? { kind: 'card', profileId: assigned }
    : { kind: 'assignment-row', agent: slot }
}
