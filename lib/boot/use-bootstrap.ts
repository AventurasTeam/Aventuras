import { useCallback, useEffect, useState } from 'react'

import { resetAppSettings } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'

import { runBootstrap } from './bootstrap'

export type BootPhase = 'loading' | 'config-corrupt' | 'ready'

/** What a settings reset left: defaults that read back, or a row that still fails its parse. */
export type SettingsResetOutcome = 'ready' | 'still-unreadable'

export function useBootstrap(ready: boolean): {
  phase: BootPhase
  resetSettings: () => Promise<SettingsResetOutcome>
} {
  const [phase, setPhase] = useState<BootPhase>('loading')

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    void runBootstrap({ db, runInTransaction })
      .then((r) => {
        if (!cancelled) setPhase(r.status === 'config-corrupt' ? 'config-corrupt' : 'ready')
      })
      .catch(() => {
        if (!cancelled) setPhase('config-corrupt')
      })
    return () => {
      cancelled = true
    }
  }, [ready])

  // No unmount guard: the recovery screen is boot-blocking, so there is no
  // navigate-away path while resetAppSettings is in flight.
  const resetSettings = useCallback(async (): Promise<SettingsResetOutcome> => {
    const r = await resetAppSettings({ db, runInTransaction })
    const unreadable = r.status === 'config-corrupt'
    setPhase(unreadable ? 'config-corrupt' : 'ready')
    return unreadable ? 'still-unreadable' : 'ready'
  }, [])

  return { phase, resetSettings }
}
