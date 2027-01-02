import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { View } from 'react-native'

import { useSettingsPaneScroll } from '@/components/shells/settings-pane-scroll'

import { focusLanding } from './landing-focus'
import type { SettingsLink } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'

/** How long a landing follows what grows above the card. */
const FOLLOW_MS = 1500

export type EmbedderLanding = {
  /** The view at the card's head: the pane centres it, and it takes the focus. */
  headRef: RefObject<View | null>
  /** Whether the last link applied asked for the card. */
  asked: boolean
  /** For what stands above the card: a landing not yet settled scrolls again. */
  onLayoutAbove: () => void
}

function asksForEmbedder({ tab, request }: SettingsLink): boolean {
  return tab === 'memory' && request !== null
}

/** Lands each new link for the embedder on its card's head, once, while Memory is the shown tab. */
export function useEmbedderLanding({
  linkRequest,
  active,
}: {
  linkRequest: SettingsLinkRequest
  /** Whether Memory is the shown tab: a landing waits for it; leaving ends one under way. */
  active: boolean
}): EmbedderLanding {
  const paneScroll = useSettingsPaneScroll()
  const headRef = useRef<View>(null)
  /** Aborted once the landing has settled, or the user has moved on. */
  const following = useRef<AbortController | null>(null)

  const scrollToHead = useCallback(() => {
    if (headRef.current !== null) paneScroll?.scrollIntoView(headRef.current)
  }, [paneScroll])

  // The request the panel mounted with has been applied already.
  const seenSeq = useRef(linkRequest.seq)
  useEffect(() => {
    if (!active || linkRequest.seq === seenSeq.current) return
    seenSeq.current = linkRequest.seq
    if (!asksForEmbedder(linkRequest.link)) return
    const follow = new AbortController()
    following.current = follow
    paneScroll?.onUserAct(() => follow.abort(), follow.signal)
    const timers: ReturnType<typeof setTimeout>[] = []
    // The tab shows first, so the pane measures the card where it stands.
    const frame = requestAnimationFrame(() => {
      if (follow.signal.aborted) return
      scrollToHead()
      timers.push(
        // A dialog the link waited behind hands focus back in a timer set as it closed.
        setTimeout(() => {
          if (headRef.current !== null && !follow.signal.aborted) focusLanding(headRef.current)
        }, 0),
        setTimeout(() => follow.abort(), FOLLOW_MS),
      )
    })
    return () => {
      cancelAnimationFrame(frame)
      for (const timer of timers) clearTimeout(timer)
      follow.abort()
    }
  }, [linkRequest, active, paneScroll, scrollToHead])

  const onLayoutAbove = useCallback(() => {
    const follow = following.current
    if (follow === null || follow.signal.aborted) return
    // Native reports a layout before it mounts it, and would scroll within the old height.
    requestAnimationFrame(() => {
      if (!follow.signal.aborted) scrollToHead()
    })
  }, [scrollToHead])

  return { headRef, asked: asksForEmbedder(linkRequest.link), onLayoutAbove }
}
