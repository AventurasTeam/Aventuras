import { useCallback, useEffect, useRef, useState } from 'react'

import { usePinDirtyTab } from '@/components/settings/use-pin-dirty-tab'

import {
  readSettingsLink,
  SETTINGS_LINK_PARAM_KEYS,
  type SettingsLink,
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

/** One applied arrival of a link; a panel acts on each new `seq` once, by what `link` carries. */
export type SettingsLinkRequest = { seq: number; link: SettingsLink }

export type AppSettingsTabs = {
  activeTab: AppSettingsRailTabId | null
  selectedTab: AppSettingsRailTabId | null
  /** The guarded entry: rail, phone back (null), arriving links, panel jumps. */
  requestTab: (id: AppSettingsRailTabId | null, then?: () => void) => void
  /** `seq` 0 until the first link applies; each applied arrival increments it. */
  linkRequest: SettingsLinkRequest
}

const NO_LINK_REQUEST: SettingsLinkRequest = {
  seq: 0,
  link: { tab: null, addProvider: false, landing: null },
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
  const [linkRequest, setLinkRequest] = useState(NO_LINK_REQUEST)
  const activeTab = selectedTab ?? (isPhone ? null : APP_SETTINGS_DEFAULT_TAB)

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

  usePinDirtyTab({ isDirty, selectedTab, activeTab, selectTab: setSelectedTab })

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
    // Handed over after the switch, so a link the guard cancels reaches no panel.
    const handOver = () => setLinkRequest((current) => ({ seq: current.seq + 1, link }))
    if (link.tab !== null) requestTab(link.tab, handOver)
    // Consumed whatever the guard answers, so a Cancel drops the link for good.
    clearParams(presentKeys(params))
  }, [arrival, params, requestTab, clearParams])

  return { activeTab, selectedTab, requestTab, linkRequest }
}
