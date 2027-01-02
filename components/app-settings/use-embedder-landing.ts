import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { Platform, type View } from 'react-native'

import { useSettingsPaneScroll } from '@/components/shells/settings-pane-scroll'

import { focusLanding } from './landing-focus'
import type { SettingsLink } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'

/** How long a landing follows what grows above the card. */
const FOLLOW_MS = 1500

const USER_ACTS = ['wheel', 'pointerdown', 'keydown'] as const

export type EmbedderLanding = {
  /** The view at the card's head: the pane centres it, and it takes the focus. */
  headRef: RefObject<View | null>
  /** Whether the last link applied asked for the card. */
  asked: boolean
  /** For what stands above the card: a landing not yet settled scrolls again. */
  onLayoutAbove: () => void
  /** The user has moved on. Web hears its input by itself; on native the panel reports a touch. */
  letGo: () => void
}

function asksForEmbedder({ tab, request }: SettingsLink): boolean {
  return tab === 'memory' && request !== null
}

function onUserAct(act: () => void, signal: AbortSignal): void {
  if (Platform.OS !== 'web') return
  const heard = (event: Event) => {
    // The key that pressed the link repeats while it is held.
    if (!(event instanceof KeyboardEvent && event.repeat)) act()
  }
  for (const type of USER_ACTS) {
    document.addEventListener(type, heard, { capture: true, passive: true, signal })
  }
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

  const letGo = useCallback(() => following.current?.abort(), [])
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
    const timers: ReturnType<typeof setTimeout>[] = []
    // The tab shows first, so the pane measures the card where it stands.
    const frame = requestAnimationFrame(() => {
      if (follow.signal.aborted) return
      scrollToHead()
      // Not before the scroll: input queued while the screen rendered, such as a double click's
      // second press, was made on the screen the link left.
      onUserAct(() => follow.abort(), follow.signal)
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
  }, [linkRequest, active, scrollToHead])

  const onLayoutAbove = useCallback(() => {
    const follow = following.current
    if (follow === null || follow.signal.aborted) return
    // Native reports a layout before it mounts it, and would scroll within the old height.
    requestAnimationFrame(() => {
      if (!follow.signal.aborted) scrollToHead()
    })
  }, [scrollToHead])

  return { headRef, asked: asksForEmbedder(linkRequest.link), onLayoutAbove, letGo }
}
