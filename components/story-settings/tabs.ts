import { isStoryOverrideTargetValue, type StoryOverrideTarget } from '@/lib/ai'

/**
 * Adding an id to a group here registers the tab: the id union, the
 * deep-link accept-list, each section's save-bar order, and the
 * `storySettings:tabs.<id>` label lookup all derive from this structure, so a
 * rail entry can't drift out of sync with them. A missing locale key is a
 * typecheck failure, not a runtime one.
 */
const STORY_SETTINGS_TAB_GROUPS = [
  { id: 'story', tabs: ['about', 'generation'] },
  { id: 'settings', tabs: ['models', 'memory', 'advanced'] },
] as const

type StorySettingsGroupId = (typeof STORY_SETTINGS_TAB_GROUPS)[number]['id']
type StorySettingsTabId = (typeof STORY_SETTINGS_TAB_GROUPS)[number]['tabs'][number]

const STORY_SETTINGS_TAB_IDS: readonly StorySettingsTabId[] = STORY_SETTINGS_TAB_GROUPS.flatMap(
  (group) => group.tabs,
)

// A duplicate id keeps the union intact but silently mounts two panels and
// makes `indexOf` resolve both to the first one's rail slot. Node (vitest)
// leaves __DEV__ undefined, so the check runs there too.
if (typeof __DEV__ === 'undefined' || __DEV__) {
  const unique = new Set(STORY_SETTINGS_TAB_IDS)
  if (unique.size !== STORY_SETTINGS_TAB_IDS.length) {
    throw new Error('STORY_SETTINGS_TAB_GROUPS contains a duplicate tab id.')
  }
}

/** Rail position of a tab: the save session orders the save bar and the merged parts by it. */
function storySettingsTabOrder(id: StorySettingsTabId): number {
  return STORY_SETTINGS_TAB_IDS.indexOf(id)
}

function isStorySettingsTabId(value: string | undefined): value is StorySettingsTabId {
  return STORY_SETTINGS_TAB_IDS.includes(value as StorySettingsTabId)
}

/** The route's `?tab=` and `?slot=`. */
type TabParams = { tab: string | undefined; slot: string | undefined }

/** The open tab, and the Models row a link asked for until the panel lands on it. */
type TabState =
  | { selected: 'models'; landingSlot: StoryOverrideTarget | null }
  | { selected: Exclude<StorySettingsTabId, 'models'> | null; landingSlot: null }

type TabRequest = { id: StorySettingsTabId; slot: StoryOverrideTarget | null }

/** A `?slot=` naming a story override target; any other value lands nowhere (C6). */
function parseLandingSlot(value: string | undefined): StoryOverrideTarget | null {
  return isStoryOverrideTargetValue(value) ? value : null
}

/** What a link asks for; null when `tab` names no tab. */
function tabRequestOf({ tab, slot }: TabParams): TabRequest | null {
  return isStorySettingsTabId(tab) ? { id: tab, slot: parseLandingSlot(slot) } : null
}

/** The state a select leaves: only Models keeps a slot. */
function openTabState(
  id: StorySettingsTabId | null,
  slot: StoryOverrideTarget | null = null,
): TabState {
  return id === 'models' ? { selected: id, landingSlot: slot } : { selected: id, landingSlot: null }
}

/** Returns the state itself when no landing is pending. */
function landingDone(state: TabState): TabState {
  return state.landingSlot === null ? state : { ...state, landingSlot: null }
}

export {
  isStorySettingsTabId,
  landingDone,
  openTabState,
  parseLandingSlot,
  STORY_SETTINGS_TAB_GROUPS,
  STORY_SETTINGS_TAB_IDS,
  storySettingsTabOrder,
  tabRequestOf,
}
export type { StorySettingsGroupId, StorySettingsTabId, TabParams, TabRequest, TabState }
