import { type ComponentType, type ReactElement } from 'react'

import { EmbeddingModelsPanel } from '@/components/compounds/embedding-models-panel'

import { ComingSoonPanel } from './panels/coming-soon-panel'
import { DiagnosticsTabPanel } from './panels/diagnostics-tab-panel'
import { MemoryTabPanel } from './panels/memory-tab-panel'
import { ProfilesTabPanel } from './panels/profiles-tab-panel'
import { ProvidersPanel } from './providers-panel'
import type { AppSettingsRailTabId } from './tabs'

/** What the route hands every panel; each takes the part it needs. */
export type AppSettingsPanelData = {
  /** The guarded tab switch, for a panel that leads to another tab. */
  requestTab: (id: AppSettingsRailTabId) => void
  addProviderRequest: number
}

function ProvidersTabPanel({ addProviderRequest }: AppSettingsPanelData): ReactElement {
  return <ProvidersPanel addProviderRequest={addProviderRequest} />
}

function EmbeddingModelsTabPanel(): ReactElement {
  return <EmbeddingModelsPanel />
}

/** Every rail tab's body. A later slice replaces its tab's entry here, never the route. */
export const APP_SETTINGS_PANELS: {
  readonly [K in AppSettingsRailTabId]: ComponentType<AppSettingsPanelData>
} = {
  providers: ProvidersTabPanel,
  profiles: ProfilesTabPanel,
  'embedding-models': EmbeddingModelsTabPanel,
  memory: MemoryTabPanel,
  appearance: ComingSoonPanel,
  language: ComingSoonPanel,
  data: ComingSoonPanel,
  about: ComingSoonPanel,
  diagnostics: DiagnosticsTabPanel,
}

export function renderAppSettingsPanel(
  id: AppSettingsRailTabId,
  data: AppSettingsPanelData,
): ReactElement {
  const Panel = APP_SETTINGS_PANELS[id]
  return <Panel {...data} />
}
