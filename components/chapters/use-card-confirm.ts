import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'

import { chapterOverlaysStore } from '@/lib/stores'

type Opened<T> = { claim: symbol; target: T }

/**
 * What a card's delete or regenerate confirm shows (chapter-timeline.md → Per-card actions): kept
 * under the claim its press took on the overlays store, shown only while the store holds that claim.
 */
export function useCardConfirm<T>({
  active,
  pending = false,
}: {
  /** The host screen has focus; losing it closes the confirm. */
  active: boolean
  /** What the confirm started still runs: only its end closes the confirm, lost focus included. */
  pending?: boolean
}): {
  target: T | null
  /** Takes the screen for a press, before any read; null, to open nothing, when it is refused. */
  press: () => symbol | null
  show: Dispatch<SetStateAction<Opened<T> | null>>
  /** Returns whether the latest press still held the screen: false for a second close. */
  close: () => boolean
} {
  const [opened, show] = useState<Opened<T> | null>(null)
  const latestPress = useRef<symbol | null>(null)
  const claim = chapterOverlaysStore.useOverlays((s) => s.cardConfirm)

  const press = useCallback(() => {
    const pressed = chapterOverlaysStore.openCardConfirm()
    if (pressed != null) latestPress.current = pressed
    return pressed
  }, [])
  const close = useCallback(
    () => latestPress.current != null && chapterOverlaysStore.closeCardConfirm(latestPress.current),
    [],
  )

  // A Stack keeps the Timeline mounted under a pushed screen: a read would toast over that screen,
  // and the confirm would reopen on return with nothing kept current. On `claim` too: a guard's
  // Save can press after focus went.
  useEffect(() => {
    if (claim != null && !active && !pending) close()
  }, [claim, active, pending, close])
  // An unmount renders no `active` false first.
  useEffect(() => () => void close(), [close])

  // Judged as it renders, so the confirm is gone in the commit that shows what took its place.
  return { target: opened?.claim === claim ? opened.target : null, press, show, close }
}
