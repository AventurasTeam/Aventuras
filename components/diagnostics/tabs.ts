import type { ComponentType } from 'react'

import { t } from '@/lib/i18n'
import type { HubState, HubTabId } from '@/lib/stores'

import { CallLogBadge } from './call-log/call-log-badge'
import { CallLogTab } from './call-log/call-log-tab'
import { DeltaLogBadge } from './delta-log/delta-log-badge'
import { DeltaLogTab } from './delta-log/delta-log-tab'
import { turnsBack } from './inspector/turns-back'
import { TurnsBadge } from './inspector/turns-badge'
import { TurnsTab } from './inspector/turns-tab'
import { LogsBadge } from './logs/logs-badge'
import { LogsTab } from './logs/logs-tab'
import { probeBack } from './probe/probe-back'
import { ProbeBadge } from './probe/probe-badge'
import { ProbeTab } from './probe/probe-tab'

export type HubTabEntry = {
  id: HubTabId
  /** Resolved at render: a `t()` at module load would keep the language the bundle loaded under. */
  label: () => string
  storyAnchored: boolean
  /** No props; reads the hub store. Only the active entry's Body mounts. */
  Body: ComponentType
  /**
   * No props; renders HubTabBadge or nothing. Reads stores or runs its own query, with no React
   * context but the query client's: it mounts in a portal too.
   */
  Badge: ComponentType
  back?: {
    /** Reads the whole state: the tab's own slot, and the selection where the push needs it. */
    isPushed: (state: HubState) => boolean
    /** A hub store action that steps the pushed detail back. */
    stepBack: () => void
    /**
     * The pushed top bar's subtitle, after `Diagnostics · `. Its text needs `numberOfLines={1}` and
     * its own `shrink`: without them a long one wraps, or overruns the bar's actions. And a line
     * height of its own, or the bar's cuts the tails of `y` and `g`.
     */
    Subtitle: ComponentType
  }
}

/** The tab the hub opens on while none has been chosen. */
export const DEFAULT_HUB_TAB: HubTabId = 'probe'

// Canon's strip order. A tab's label is its `diagnostics:tabs.<id>` copy.
export const HUB_TABS: readonly HubTabEntry[] = [
  {
    id: 'probe',
    label: () => t('diagnostics:tabs.probe'),
    storyAnchored: true,
    Body: ProbeTab,
    Badge: ProbeBadge,
    back: probeBack,
  },
  {
    id: 'turns',
    label: () => t('diagnostics:tabs.turns'),
    storyAnchored: true,
    Body: TurnsTab,
    Badge: TurnsBadge,
    back: turnsBack,
  },
  {
    id: 'calls',
    label: () => t('diagnostics:tabs.calls'),
    storyAnchored: false,
    Body: CallLogTab,
    Badge: CallLogBadge,
  },
  {
    id: 'logs',
    label: () => t('diagnostics:tabs.logs'),
    storyAnchored: false,
    Body: LogsTab,
    Badge: LogsBadge,
  },
  {
    id: 'deltas',
    label: () => t('diagnostics:tabs.deltas'),
    storyAnchored: true,
    Body: DeltaLogTab,
    Badge: DeltaLogBadge,
  },
]

export function activeTabOf(state: HubState): HubTabId {
  return state.activeTab ?? DEFAULT_HUB_TAB
}

/** The active entry's `back` while it reports a pushed detail; null otherwise. */
export function pushedBackOf(
  state: HubState,
  entries: readonly HubTabEntry[],
): NonNullable<HubTabEntry['back']> | null {
  const active = activeTabOf(state)
  const back = entries.find((entry) => entry.id === active)?.back
  return back !== undefined && back.isPushed(state) ? back : null
}
