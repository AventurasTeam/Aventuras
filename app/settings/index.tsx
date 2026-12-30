import {
  useIsFocused,
  useNavigation,
  useRoute,
  type NavigationProp,
  type ParamListBase,
  type RouteProp,
} from '@react-navigation/native'
import { useRouter } from 'expo-router'
import { useCallback, type ReactElement } from 'react'

import {
  AppSettingsSaveSession,
  useAppSettingsSaveSession,
} from '@/components/app-settings/save-session'
import {
  AppSettingsLeaveDialog,
  AppSettingsSaveBar,
} from '@/components/app-settings/save-session-chrome'
import type {
  SettingsLinkParamKey,
  SettingsLinkParams,
} from '@/components/app-settings/settings-links'
import {
  renderAppSettingsPanel,
  type AppSettingsPanelData,
} from '@/components/app-settings/tab-panels'
import {
  APP_SETTINGS_GROUPS,
  APP_SETTINGS_TABS,
  type AppSettingsRailTabId,
} from '@/components/app-settings/tabs'
import { appSettingsTitleSegments } from '@/components/app-settings/title-segments'
import { useAppSettingsTabs } from '@/components/app-settings/use-app-settings-tabs'
import { useAppSettingsSecondaryLines } from '@/components/app-settings/use-tab-secondary-lines'
import { AppActionsMenu } from '@/components/compounds/app-actions-menu'
import { Breadcrumb } from '@/components/compounds/breadcrumb'
import { useSessionLeaveGuard } from '@/components/settings/use-session-leave-guard'
import { ScreenShell } from '@/components/shells/screen-shell'
import { SettingsShell } from '@/components/shells/settings-shell'
import { useMasterDetailBack } from '@/hooks/use-master-detail-back'
import { useOverlaySurface } from '@/hooks/use-overlay-surface'
import { useTier } from '@/hooks/use-tier'
import { db, runInTransaction } from '@/lib/db'
import { t } from '@/lib/i18n'

const ctx = { db, runInTransaction }

export default function SettingsRoute(): ReactElement {
  return (
    <AppSettingsSaveSession ctx={ctx}>
      <AppSettingsSurface />
    </AppSettingsSaveSession>
  )
}

function AppSettingsSurface() {
  const router = useRouter()
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  const isPhone = useTier() === 'phone'
  const isFocused = useIsFocused()
  const session = useAppSettingsSaveSession()
  const { snapshot, requestLeave, pendingLeave } = session
  useOverlaySurface(requestLeave)

  const isDirty = snapshot.dirtyFields.length > 0
  useSessionLeaveGuard(session)

  // The route's own params, decoded once by the path parser: `useLocalSearchParams` decodes again,
  // so a model id holding `%20` would land as a different id.
  const params = useRoute<RouteProp<Record<string, SettingsLinkParams | undefined>>>().params ?? {}
  // `navigation.setParams`, not `router.setParams`: this handle is bound to this route, where the
  // global router targets whichever one is focused.
  const clearParams = useCallback(
    (keys: readonly SettingsLinkParamKey[]) => {
      navigation.setParams(Object.fromEntries(keys.map((key) => [key, undefined])))
    },
    [navigation],
  )
  const { activeTab, selectedTab, requestTab, linkRequest } = useAppSettingsTabs({
    params,
    clearParams,
    isPhone,
    isDirty,
    requestLeave,
  })

  // Phone is list-first: an open tab collapses to the list, through the guard like any tab change.
  const handleBack = () => {
    if (isPhone && selectedTab != null) requestTab(null)
    else requestLeave(() => router.back())
  }

  // Constant true on every tier: Back (Android's, the mouse's) always runs handleBack, as ← does,
  // so it steps a phone tab back first and asks over unsaved edits.
  useMasterDetailBack(true, handleBack)

  const secondaryLines: Partial<Record<AppSettingsRailTabId, string>> =
    useAppSettingsSecondaryLines()
  const groups = APP_SETTINGS_GROUPS.map((group) => ({
    id: group.id,
    header: t(group.labelKey),
    tabs: APP_SETTINGS_TABS.filter((tab) => tab.group === group.id).map((tab) => ({
      id: tab.id,
      label: t(tab.labelKey),
      secondary: tab.secondaryLine ? secondaryLines[tab.id] : undefined,
    })),
  }))
  const panelData: AppSettingsPanelData = { requestTab, activeTab, linkRequest }

  return (
    <ScreenShell
      variant="app"
      title={
        <Breadcrumb
          segments={appSettingsTitleSegments(isPhone, selectedTab, requestTab)}
          testID="app-settings-breadcrumb"
        />
      }
      onBack={handleBack}
      actions={
        <AppActionsMenu
          beforeNavigate={requestLeave}
          beforeLeaveStory={null}
          blocked={pendingLeave}
        />
      }
    >
      <SettingsShell
        groups={groups}
        activeTab={activeTab}
        onSelectTab={(id) => requestTab(id)}
        panelData={panelData}
        renderPanel={renderAppSettingsPanel}
        saveBar={<AppSettingsSaveBar enabled={isFocused} />}
      />
      <AppSettingsLeaveDialog />
    </ScreenShell>
  )
}
