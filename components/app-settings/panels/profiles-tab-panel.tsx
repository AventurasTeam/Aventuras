import { type ReactElement } from 'react'

import { ProfilesPanel } from '../profiles-panel'
import type { AppSettingsPanelData } from '../tab-panels'

export function ProfilesTabPanel({
  activeTab,
  linkRequest,
  requestTab,
}: AppSettingsPanelData): ReactElement {
  return (
    <ProfilesPanel
      linkRequest={linkRequest}
      active={activeTab === 'profiles'}
      requestTab={requestTab}
    />
  )
}
