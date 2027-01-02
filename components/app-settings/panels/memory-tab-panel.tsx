import { type ReactElement } from 'react'

import { StoryDefaultsMemoryPanel } from '../story-defaults-memory-panel'
import type { AppSettingsPanelData } from '../tab-panels'

export function MemoryTabPanel({
  requestTab,
  activeTab,
  linkRequest,
}: AppSettingsPanelData): ReactElement {
  return (
    <StoryDefaultsMemoryPanel
      linkRequest={linkRequest}
      active={activeTab === 'memory'}
      requestTab={requestTab}
    />
  )
}
