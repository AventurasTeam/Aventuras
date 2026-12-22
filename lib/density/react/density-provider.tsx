// Web density provider. Sets `data-density` attribute on the
// document body so CSS vars defined per `[data-density="X"]` block
// in global.css resolve from any descendant.
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react'

import { useTier } from '@/hooks/use-tier'

import {
  DensityContext,
  type DensityContextValue,
  type DensityProviderProps,
} from './density-context'
import { resolveDensity } from '../core/resolve'
import type { DensitySetting, DensityValue } from '../types'

/** A provider's current hold on <body>, kept past its unmount so a child can skip over it. */
type BodyClaim = {
  parent: RefObject<BodyClaim> | null
  mounted: boolean
  resolved: DensityValue | null
}

const BodyClaimContext = createContext<RefObject<BodyClaim> | null>(null)

// A whole-tree unmount runs the outer provider's cleanups first, so a child hands <body> back to
// the nearest provider still mounted, not to a parent that has already gone.
function nearestMounted(claim: RefObject<BodyClaim> | null): BodyClaim | null {
  let current = claim?.current ?? null
  while (current !== null && !current.mounted) current = current.parent?.current ?? null
  return current
}

export function DensityProvider({
  children,
  setting: followedSetting,
}: DensityProviderProps): ReactElement {
  const parentClaim = useContext(BodyClaimContext)
  const claimRef = useRef<BodyClaim>({ parent: parentClaim, mounted: true, resolved: null })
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

  useLayoutEffect(() => {
    const claim = claimRef.current
    claim.mounted = true
    return () => {
      claim.mounted = false
    }
  }, [])
  // A layout effect, so the first paint already carries the density.
  useLayoutEffect(() => {
    const claim = claimRef.current
    claim.resolved = resolved
    if (typeof document === 'undefined') return
    const { body } = document
    body.setAttribute('data-density', resolved)
    return () => {
      const heirResolved = nearestMounted(claim.parent)?.resolved ?? null
      if (heirResolved === null) body.removeAttribute('data-density')
      else body.setAttribute('data-density', heirResolved)
    }
  }, [resolved])

  const value = useMemo<DensityContextValue>(
    () => ({ setting, resolved, setSetting: updateSetting }),
    [setting, resolved, updateSetting],
  )
  return (
    <BodyClaimContext.Provider value={claimRef}>
      <DensityContext.Provider value={value}>{children}</DensityContext.Provider>
    </BodyClaimContext.Provider>
  )
}
