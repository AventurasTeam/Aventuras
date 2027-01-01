import { useCallback, useEffect, useRef, useState } from 'react'

import { usePinDirtyTab } from '@/components/settings/use-pin-dirty-tab'
import type { StoryOverrideTarget } from '@/lib/ai'

import type { SaveSessionApi } from './save-session'
import {
  landingDone,
  openTabState,
  STORY_SETTINGS_TAB_IDS,
  tabRequestOf,
  type StorySettingsTabId,
  type TabParams,
  type TabState,
} from './tabs'

export type StorySettingsTabsInput = {
  /** The route's `?tab=` and `?slot=`, each through `singleParam`. */
  params: TabParams
  /**
   * Merges into the route's params, as `navigation.setParams` does: an absent `tab` is kept,
   * `undefined` clears. Every write clears `slot`: left there, a later press lands on it. Stable.
   */
  setParams: (params: { tab?: StorySettingsTabId; slot: undefined }) => void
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
  // Seeded from the mount's params, so a cold link renders its tab first rather than the default.
  const [state, setState] = useState<TabState>(() => {
    const asked = tabRequestOf({ tab, slot })
    return openTabState(asked?.id ?? null, asked?.slot)
  })
  const selectedTab = state.selected

  // Desktop / tablet always shows a detail pane, so fall back to the first rail
  // entry; phone is list-first, so no tab is open until one is tapped.
  const activeTab: StorySettingsTabId | null =
    selectedTab ?? (isPhone ? null : (STORY_SETTINGS_TAB_IDS[0] ?? null))

  // Only a switch the guard released, and the pin below, come here. A released switch runs before
  // the sections publish clean: through `requestTab` it would ask again over a clean session.
  const selectTab = useCallback(
    (id: StorySettingsTabId | null, landing: StoryOverrideTarget | null = null) => {
      setState(openTabState(id, landing))
      // The landing stays out of the params: from there it would arrive a second time.
      setParams({ tab: id ?? undefined, slot: undefined })
    },
    [setParams],
  )

  const requestTab = useCallback(
    (id: StorySettingsTabId | null, landing: StoryOverrideTarget | null = null) => {
      if (id === activeTab) {
        // With no slot this may be a select's own write coming back: its landing is still pending.
        if (landing !== null) setState(openTabState(id, landing))
        return
      }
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

  // Against the last params seen, not the shown tab: they can trail a select by a render. In an
  // effect, after the sections' own, so an edit rendered with the link already counts as dirty.
  const seen = useRef<TabParams>({ tab, slot })
  useEffect(() => {
    if (seen.current.tab === tab && seen.current.slot === slot) return
    seen.current = { tab, slot }
    const asked = tabRequestOf({ tab, slot })
    if (asked === null) setState(landingDone)
    else requestTab(asked.id, asked.slot)
  }, [tab, slot, requestTab])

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
    landingSlot: state.landingSlot,
    onLandingDone,
  }
}
