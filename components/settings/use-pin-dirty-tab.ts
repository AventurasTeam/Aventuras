import { useEffect, useRef } from 'react'

/**
 * Selects the tab shown by default when the session turns dirty. Phone shows no default, so
 * without a selection a reflow to phone would show the tab list over a dirty tab with no bar.
 */
export function usePinDirtyTab<TId extends string>({
  isDirty,
  selectedTab,
  activeTab,
  selectTab,
}: {
  isDirty: boolean
  selectedTab: TId | null
  activeTab: TId | null
  selectTab: (id: TId) => void
}): void {
  // Starts clean, as every session does: dirty at the first effect means it just turned dirty.
  const wasDirty = useRef(false)
  useEffect(() => {
    const turnedDirty = isDirty && !wasDirty.current
    wasDirty.current = isDirty
    if (turnedDirty && selectedTab === null && activeTab !== null) selectTab(activeTab)
  }, [isDirty, selectedTab, activeTab, selectTab])
}
