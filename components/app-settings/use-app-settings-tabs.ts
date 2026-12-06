import { useCallback, useEffect, useRef, useState } from 'react'

import { usePinDirtyTab } from '@/components/settings/use-pin-dirty-tab'

import {
  readSettingsLink,
  SETTINGS_LINK_PARAM_KEYS,
  type SettingsLinkParamKey,
  type SettingsLinkParams,
} from './settings-links'
import { APP_SETTINGS_DEFAULT_TAB, type AppSettingsRailTabId } from './tabs'

export type AppSettingsTabsInput = {
  params: SettingsLinkParams
  /** Removes consumed link parameters from the route, so the same link arriving later is a change. */
  clearParams: (keys: readonly SettingsLinkParamKey[]) => void
  isPhone: boolean
  isDirty: boolean
  requestLeave: (proceed: () => void) => void
}

export type AppSettingsTabs = {
  activeTab: AppSettingsRailTabId | null
  selectedTab: AppSettingsRailTabId | null
  /** The guarded entry: rail, phone back (null), arriving links, panel jumps. */
  requestTab: (id: AppSettingsRailTabId | null, then?: () => void) => void
  /** The plain select; only what the guard released calls it. */
  selectTab: (id: AppSettingsRailTabId | null) => void
  /** Increments each time an `add=1` link applies, after its switch ran. */
  addProviderRequest: number
}

function presentKeys(params: SettingsLinkParams): SettingsLinkParamKey[] {
  return SETTINGS_LINK_PARAM_KEYS.filter((key) => params[key] !== undefined)
}

// Names one arrival of a link, so renders that still carry it apply it once.
function arrivalOf(params: SettingsLinkParams): string | null {
  const keys = presentKeys(params)
  return keys.length === 0 ? null : JSON.stringify(keys.map((key) => [key, params[key]]))
}

export function useAppSettingsTabs({
  params,
  clearParams,
  isPhone,
  isDirty,
  requestLeave,
}: AppSettingsTabsInput): AppSettingsTabs {
  // Seeded from the mount's link, so a cold link renders its tab first rather than the default.
  const [selectedTab, setSelectedTab] = useState<AppSettingsRailTabId | null>(
    () => readSettingsLink(params).tab,
  )
  const [addProviderRequest, setAddProviderRequest] = useState(0)
  const activeTab = selectedTab ?? (isPhone ? null : APP_SETTINGS_DEFAULT_TAB)

  const selectTab = useCallback((id: AppSettingsRailTabId | null) => setSelectedTab(id), [])

  const requestTab = useCallback(
    (id: AppSettingsRailTabId | null, then?: () => void) => {
      if (id === activeTab) {
        then?.()
        return
      }
      requestLeave(() => {
        setSelectedTab(id)
        then?.()
      })
    },
    [activeTab, requestLeave],
  )

  usePinDirtyTab({ isDirty, selectedTab, activeTab, selectTab })

  const arrival = arrivalOf(params)
  const appliedArrival = useRef<string | null>(null)
  useEffect(() => {
    if (arrival === null) {
      appliedArrival.current = null
      return
    }
    if (appliedArrival.current === arrival) return
    appliedArrival.current = arrival
    const link = readSettingsLink(params)
    const openAdd = link.addProvider ? () => setAddProviderRequest((n) => n + 1) : undefined
    if (link.tab !== null) requestTab(link.tab, openAdd)
    // Consumed whatever the guard answers, so a Cancel drops the link for good.
    clearParams(presentKeys(params))
  }, [arrival, params, requestTab, clearParams])

  return { activeTab, selectedTab, requestTab, selectTab, addProviderRequest }
}
