import { STORY_OVERRIDE_TARGETS, type StoryOverrideTarget } from '@/lib/ai'

/**
 * Adding an id to a group here registers the tab: the id union, the
 * deep-link accept-list, each section's save-bar order, and the
 * `storySettings:tabs.<id>` label lookup all derive from this structure, so a
 * rail entry can't drift out of sync with them. A missing locale key is a
 * typecheck failure, not a runtime one.
 */
const STORY_SETTINGS_TAB_GROUPS = [
  { id: 'story', tabs: ['about', 'generation'] },
  { id: 'settings', tabs: ['models', 'memory', 'translation', 'pack', 'calendar', 'advanced'] },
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

/** The open tab, and the `?tab=` and `?slot=` values it was last synced from. */
type TabParamState = {
  selected: StorySettingsTabId | null
  param: string | undefined
  slotParam: string | undefined
  /** The Models row a link asked for, until the panel lands on it; null when none. */
  landingSlot: StoryOverrideTarget | null
}

const INITIAL_TAB_PARAM_STATE: TabParamState = {
  selected: null,
  param: undefined,
  slotParam: undefined,
  landingSlot: null,
}

const LANDING_SLOTS: ReadonlySet<string> = new Set(STORY_OVERRIDE_TARGETS)

/** A `?slot=` naming a story override target; any other value lands nowhere (C6). */
function parseLandingSlot(value: string | undefined): StoryOverrideTarget | null {
  return value !== undefined && LANDING_SLOTS.has(value) ? (value as StoryOverrideTarget) : null
}

/**
 * The one tab select. Every selection writes the landing, empty unless it carries a slot, and only
 * Models takes one; the params are left for the next sync to record.
 */
function selectTabState(
  state: TabParamState,
  id: StorySettingsTabId | null,
  slot: StoryOverrideTarget | null = null,
): TabParamState {
  return { ...state, selected: id, landingSlot: id === 'models' ? slot : null }
}

/**
 * Folds `?tab=` and `?slot=` into the state. Only a changed param moves it: the params mirror the
 * selection, so unchanged ones never override the user and return `state` itself, which lets a
 * render-time sync settle. A change that names a tab selects it through `selectTabState`.
 */
function syncTabParam(
  state: TabParamState,
  param: string | undefined,
  slotParam: string | undefined,
): TabParamState {
  if (param === state.param && slotParam === state.slotParam) return state
  const synced = { ...state, param, slotParam }
  return isStorySettingsTabId(param)
    ? selectTabState(synced, param, parseLandingSlot(slotParam))
    : { ...synced, landingSlot: null }
}

/** The panel landed, or found no row to land on: the request is consumed. */
function landingDone(state: TabParamState): TabParamState {
  return state.landingSlot === null ? state : { ...state, landingSlot: null }
}

export {
  INITIAL_TAB_PARAM_STATE,
  isStorySettingsTabId,
  landingDone,
  parseLandingSlot,
  selectTabState,
  STORY_SETTINGS_TAB_GROUPS,
  STORY_SETTINGS_TAB_IDS,
  storySettingsTabOrder,
  syncTabParam,
}
export type { StorySettingsGroupId, StorySettingsTabId, TabParamState }
