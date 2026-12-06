import { useEffect, useRef } from 'react'

/**
 * Selects the default tab when the session turns dirty: phone shows no default, so a reflow
 * there would otherwise show the tab list over a dirty tab with no bar.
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
  // A turn to phone in the render that turns it dirty has already cleared the shown tab.
  const lastShown = useRef<TId | null>(null)
  useEffect(() => {
    const turnedDirty = isDirty && !wasDirty.current
    wasDirty.current = isDirty
    const pinned = activeTab ?? lastShown.current
    if (turnedDirty && selectedTab === null && pinned !== null) selectTab(pinned)
    if (activeTab !== null) lastShown.current = activeTab
  }, [isDirty, selectedTab, activeTab, selectTab])
}
