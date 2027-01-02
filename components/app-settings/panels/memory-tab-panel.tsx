import { type ReactElement } from 'react'

import { StoryDefaultsMemoryPanel } from '../story-defaults-memory-panel'
import type { AppSettingsPanelData } from '../tab-panels'

export function MemoryTabPanel({ requestTab }: AppSettingsPanelData): ReactElement {
  return <StoryDefaultsMemoryPanel requestTab={requestTab} />
}
