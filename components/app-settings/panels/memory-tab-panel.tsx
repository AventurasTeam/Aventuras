import { type ReactElement } from 'react'

import { EmbedderDefaultCard } from '@/components/compounds/embedder-default-card'

import type { AppSettingsRailTabId } from '../tabs'

type MemoryTabPanelProps = {
  /** The guarded tab switch: `Manage` is a tab change like the rail's. */
  requestTab: (id: AppSettingsRailTabId) => void
}

export function MemoryTabPanel({ requestTab }: MemoryTabPanelProps): ReactElement {
  return <EmbedderDefaultCard onManage={() => requestTab('embedding-models')} />
}
