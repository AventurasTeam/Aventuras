const GROUPS = [
  { id: 'generation', labelKey: 'settings:sections.generation' },
  { id: 'storyDefaults', labelKey: 'settings:sections.storyDefaults' },
  { id: 'app', labelKey: 'settings:sections.app' },
] as const

export type AppSettingsGroupId = (typeof GROUPS)[number]['id']
export type AppSettingsTabKind = 'form' | 'instant'

/**
 * Adding an entry here registers the tab: the id union, the link reader's accept list, the
 * save-bar order and the label lookup all derive from it. Entries sit in rail order, each
 * group's tabs together.
 */
const TABS = [
  {
    id: 'providers',
    group: 'generation',
    kind: 'form',
    labelKey: 'settings:tabs.providers',
    secondaryLine: false,
  },
  {
    id: 'profiles',
    group: 'generation',
    kind: 'form',
    labelKey: 'settings:tabs.profiles',
    secondaryLine: false,
  },
  {
    id: 'embedding-models',
    group: 'generation',
    kind: 'instant',
    labelKey: 'settings:tabs.embeddingModels',
    secondaryLine: false,
  },
  {
    id: 'memory',
    group: 'storyDefaults',
    kind: 'instant',
    labelKey: 'settings:tabs.memory',
    secondaryLine: false,
  },
  {
    id: 'appearance',
    group: 'app',
    kind: 'instant',
    labelKey: 'settings:tabs.appearance',
    secondaryLine: true,
  },
  {
    id: 'language',
    group: 'app',
    kind: 'instant',
    labelKey: 'settings:tabs.language',
    secondaryLine: false,
  },
  {
    id: 'data',
    group: 'app',
    kind: 'instant',
    labelKey: 'settings:tabs.data',
    secondaryLine: false,
  },
  {
    id: 'about',
    group: 'app',
    kind: 'instant',
    labelKey: 'settings:tabs.about',
    secondaryLine: false,
  },
  {
    id: 'diagnostics',
    group: 'app',
    kind: 'instant',
    labelKey: 'settings:tabs.diagnostics',
    secondaryLine: false,
  },
] as const satisfies readonly {
  id: string
  group: AppSettingsGroupId
  kind: AppSettingsTabKind
  labelKey: `settings:tabs.${string}`
  secondaryLine: boolean
}[]

export type AppSettingsRailTabId = (typeof TABS)[number]['id']
/** `composer` has no panel until Milestone 7c mounts one, so it stays out of the rail. */
export type AppSettingsTabId = AppSettingsRailTabId | 'composer'
export type AppSettingsFormTabId = Extract<(typeof TABS)[number], { kind: 'form' }>['id']
export type AppSettingsTabLabelKey = (typeof TABS)[number]['labelKey']

export type AppSettingsTabEntry = {
  id: AppSettingsRailTabId
  group: AppSettingsGroupId
  kind: AppSettingsTabKind
  labelKey: AppSettingsTabLabelKey
  /** Its phone row shows a second line under the label (Appearance: the theme in effect). */
  secondaryLine: boolean
}

/** Rail order. Adding an entry registers the tab for the rail, the link reader and the label lookup. */
export const APP_SETTINGS_TABS: readonly AppSettingsTabEntry[] = TABS

export const APP_SETTINGS_GROUPS: readonly {
  id: AppSettingsGroupId
  labelKey: (typeof GROUPS)[number]['labelKey']
}[] = GROUPS

export const APP_SETTINGS_RAIL_TAB_IDS: readonly AppSettingsRailTabId[] = APP_SETTINGS_TABS.map(
  (tab) => tab.id,
)

export const APP_SETTINGS_TAB_IDS: readonly AppSettingsTabId[] = [
  ...APP_SETTINGS_RAIL_TAB_IDS,
  'composer',
]

export const APP_SETTINGS_DEFAULT_TAB: AppSettingsRailTabId = 'providers'

// A duplicate id keeps the union intact but silently mounts two panels and
// makes `indexOf` resolve both to the first one's rail slot. Node (vitest)
// leaves __DEV__ undefined, so the check runs there too.
if (typeof __DEV__ === 'undefined' || __DEV__) {
  if (new Set(APP_SETTINGS_TAB_IDS).size !== APP_SETTINGS_TAB_IDS.length) {
    throw new Error('APP_SETTINGS_TABS contains a duplicate tab id.')
  }
}

export function isAppSettingsRailTabId(value: string | undefined): value is AppSettingsRailTabId {
  return value != null && (APP_SETTINGS_RAIL_TAB_IDS as readonly string[]).includes(value)
}

export function appSettingsTabKind(id: AppSettingsRailTabId): AppSettingsTabKind {
  const entry = APP_SETTINGS_TABS.find((tab) => tab.id === id)
  if (entry == null) throw new Error(`"${id}" is not an App Settings rail tab.`)
  return entry.kind
}

/** Rail position, which orders the save bar; `composer` ranks after the rail. */
export function appSettingsTabOrder(id: AppSettingsTabId): number {
  return APP_SETTINGS_TAB_IDS.indexOf(id)
}
