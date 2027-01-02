import { useCallback, useEffect, useRef } from 'react'

import { useSettingsPaneScroll } from '@/components/shells/settings-pane-scroll'

/**
 * Begins a landing on the tab and hands back its signal, one at a time: a newer landing, leaving the
 * tab or anything the user does aborts it. What the landing already opened stays open.
 */
export function useLandingSignal(active: boolean): () => AbortSignal {
  const paneScroll = useSettingsPaneScroll()
  const current = useRef<AbortController | null>(null)
  useEffect(() => (active ? () => current.current?.abort() : undefined), [active])

  return useCallback(() => {
    current.current?.abort()
    const landing = new AbortController()
    current.current = landing
    paneScroll?.onUserAct(() => landing.abort(), landing.signal)
    return landing.signal
  }, [paneScroll])
}
