import type { ComponentType } from 'react'

import type { HubState, HubTabId } from '@/lib/stores'

import { placeholderEntry } from './placeholder-tab'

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
    /** Reads the whole state; looks only at the tab's own slot. */
    isPushed: (state: HubState) => boolean
    /** A hub store action that steps the pushed detail back. */
    stepBack: () => void
    /**
     * The pushed top bar's subtitle, after `Diagnostics · `. Its text needs `numberOfLines={1}` and
     * its own `shrink`: without them a long one wraps, or overruns the bar's actions.
     */
    Subtitle: ComponentType
  }
}

/** The tab the hub opens on while none has been chosen. */
export const DEFAULT_HUB_TAB: HubTabId = 'turns'

// Canon's strip order. A later slice replaces its own entry here and edits no shell file; every
// label is its tab's `diagnostics:tabs.<id>` copy.
export const HUB_TABS: readonly HubTabEntry[] = [
  placeholderEntry('probe', true),
  placeholderEntry('turns', true),
  placeholderEntry('calls', false),
  placeholderEntry('logs', false),
  placeholderEntry('deltas', true),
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
