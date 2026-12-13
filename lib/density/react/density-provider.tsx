// Web density provider. Sets `data-density` attribute on the
// document body so CSS vars defined per `[data-density="X"]` block
// in global.css resolve from any descendant.
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import { useTier } from '@/hooks/use-tier'

import { DensityContext, type DensityContextValue } from './density-context'
import { resolveDensity } from '../core/resolve'
import type { DensitySetting } from '../types'

export function DensityProvider({
  children,
  setting: followedSetting,
}: {
  children: ReactNode
  /** Followed from the first commit. Absent: 'default', changed only through setSetting. */
  setting?: DensitySetting
}): ReactElement {
  const tier = useTier()
  const [setting, setSetting] = useState<DensitySetting>(followedSetting ?? 'default')
  // Followed during render, not in an effect, so a change never paints a frame of the old density.
  const [lastFollowed, setLastFollowed] = useState(followedSetting)
  if (followedSetting !== undefined && followedSetting !== lastFollowed) {
    setLastFollowed(followedSetting)
    setSetting(followedSetting)
  }
  const resolved = useMemo(() => resolveDensity(setting, tier), [setting, tier])
  const updateSetting = useCallback((s: DensitySetting) => setSetting(s), [])

  // A layout effect, so the first paint already carries the density.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    document.body.setAttribute('data-density', resolved)
  }, [resolved])

  const value = useMemo<DensityContextValue>(
    () => ({ setting, resolved, setSetting: updateSetting }),
    [setting, resolved, updateSetting],
  )
  return <DensityContext.Provider value={value}>{children}</DensityContext.Provider>
}
