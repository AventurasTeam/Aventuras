import { useCallback, useState } from 'react'

import { usePinDirtyTab } from '@/components/settings/use-pin-dirty-tab'
import type { StoryOverrideTarget } from '@/lib/ai'

import type { SaveSessionApi } from './save-session'
import {
  INITIAL_TAB_PARAM_STATE,
  landingDone,
  selectTabState,
  STORY_SETTINGS_TAB_IDS,
  syncTabParam,
  type StorySettingsTabId,
} from './tabs'

export type StorySettingsTabsInput = {
  /** The route's `?tab=` and `?slot=`, each through `singleParam`. */
  params: { tab: string | undefined; slot: string | undefined }
  /** Merges into the route's params, as `navigation.setParams` does; `undefined` clears a key. Stable. */
  setParams: (params: { tab?: string | undefined; slot?: string | undefined }) => void
  isPhone: boolean
  session: Pick<SaveSessionApi, 'snapshot' | 'requestLeave'>
}

export type StorySettingsTabs = {
  /** The tab shown: the selection, else the first rail tab, else none on phone. */
  activeTab: StorySettingsTabId | null
  selectedTab: StorySettingsTabId | null
  /** The guarded entry, for every press and arriving link; null is phone's tab list. */
  requestTab: (id: StorySettingsTabId | null, slot?: StoryOverrideTarget | null) => void
  /** The plain select: rewrites the landing and writes `tab`, with `slot` empty. */
  selectTab: (id: StorySettingsTabId | null, slot?: StoryOverrideTarget | null) => void
  /** The Models row a link asked for, until `onLandingDone`. */
  landingSlot: StoryOverrideTarget | null
  onLandingDone: () => void
}

export function useStorySettingsTabs({
  params,
  setParams,
  isPhone,
  session,
}: StorySettingsTabsInput): StorySettingsTabs {
  const { tab, slot } = params
  const { requestLeave } = session
  // A navigation here with `?tab=` (and `slot=`) reuses the mounted screen, so the selection
  // follows the params as they change, not just at mount.
  const [state, setState] = useState(() => syncTabParam(INITIAL_TAB_PARAM_STATE, tab, slot))
  const synced = syncTabParam(state, tab, slot)
  if (synced !== state) setState(synced)
  const selectedTab = synced.selected

  // Desktop / tablet always shows a detail pane, so fall back to the first rail
  // entry; phone is list-first, so no tab is open until one is tapped.
  const activeTab: StorySettingsTabId | null =
    selectedTab ?? (isPhone ? null : (STORY_SETTINGS_TAB_IDS[0] ?? null))

  // Only what the guard released comes here. A queued switch runs before the sections publish
  // clean, so through `requestTab` it would ask a second time over a clean session.
  const selectTab = useCallback(
    (id: StorySettingsTabId | null, landing: StoryOverrideTarget | null = null) => {
      setState((prev) => selectTabState(prev, id, landing))
      setParams({ tab: id ?? undefined, slot: undefined })
    },
    [setParams],
  )

  const requestTab = useCallback(
    (id: StorySettingsTabId | null, landing: StoryOverrideTarget | null = null) => {
      if (id === activeTab) return
      let switched = false
      requestLeave(() => {
        switched = true
        selectTab(id, landing)
      })
      // Deferred: the params go back now, since the session tells nobody when a leave is cancelled.
      if (!switched) setParams({ tab: activeTab ?? undefined, slot: undefined })
    },
    [activeTab, requestLeave, selectTab, setParams],
  )

  usePinDirtyTab({
    isDirty: session.snapshot.dirtyFields.length > 0,
    selectedTab,
    activeTab,
    selectTab,
  })

  // C6: a landing is consumed once, from the state and from the params it came in.
  const onLandingDone = useCallback(() => {
    setState(landingDone)
    setParams({ slot: undefined })
  }, [setParams])

  return {
    activeTab,
    selectedTab,
    requestTab,
    selectTab,
    landingSlot: synced.landingSlot,
    onLandingDone,
  }
}
