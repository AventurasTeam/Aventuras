import { type ComponentType, type ReactElement } from 'react'

import { EmbeddingModelsPanel } from '@/components/compounds/embedding-models-panel'

import { AboutTabPanel } from './panels/about-tab-panel'
import { AppearanceTabPanel } from './panels/appearance-tab-panel'
import { ComposerTabPanel } from './panels/composer-tab-panel'
import { DataTabPanel } from './panels/data-tab-panel'
import { DiagnosticsTabPanel } from './panels/diagnostics-tab-panel'
import { LanguageTabPanel } from './panels/language-tab-panel'
import { MemoryTabPanel } from './panels/memory-tab-panel'
import { ProfilesTabPanel } from './panels/profiles-tab-panel'
import { ProvidersPanel } from './providers-panel'
import type { AppSettingsRailTabId } from './tabs'
import type { SettingsLinkRequest } from './use-app-settings-tabs'

/** What the route hands every panel; each takes the part it needs. */
export type AppSettingsPanelData = {
  /** The guarded tab switch, for a panel that leads to another tab. */
  requestTab: (id: AppSettingsRailTabId) => void
  /** The shown tab: a hidden panel stays mounted, so it reads here whether it is shown. */
  activeTab: AppSettingsRailTabId | null
  /** The last link the shell applied. */
  linkRequest: SettingsLinkRequest
}

function ProvidersTabPanel({ activeTab, linkRequest }: AppSettingsPanelData): ReactElement {
  return <ProvidersPanel linkRequest={linkRequest} active={activeTab === 'providers'} />
}

function EmbeddingModelsTabPanel(): ReactElement {
  return <EmbeddingModelsPanel />
}

/** Every rail tab's body. A tab's body changes here, never in the route. */
export const APP_SETTINGS_PANELS: {
  readonly [K in AppSettingsRailTabId]: ComponentType<AppSettingsPanelData>
} = {
  providers: ProvidersTabPanel,
  profiles: ProfilesTabPanel,
  'embedding-models': EmbeddingModelsTabPanel,
  memory: MemoryTabPanel,
  composer: ComposerTabPanel,
  appearance: AppearanceTabPanel,
  language: LanguageTabPanel,
  data: DataTabPanel,
  about: AboutTabPanel,
  diagnostics: DiagnosticsTabPanel,
}

export function renderAppSettingsPanel(
  id: AppSettingsRailTabId,
  data: AppSettingsPanelData,
): ReactElement {
  const Panel = APP_SETTINGS_PANELS[id]
  return <Panel {...data} />
}
