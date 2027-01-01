import { useCallback, useEffect, useRef, useState } from 'react'

import { chapterOverlaysStore, type StoreChapter } from '@/lib/stores'

export type ChapterRegenerateConfirmTarget = {
  chapterId: string
  chapterNumber: number
  tokens: number
  model: string | null
}

/** The Timeline's regenerate confirm (chapter-timeline.md → Regenerate summary): the open chapter. */
export function useChapterRegenerateConfirm({
  active,
  modelOf,
  start,
}: {
  /** The host screen has focus; losing it dismisses the confirm. */
  active: boolean
  /** Read as the confirm opens: lore-mgmt's model for the open story. */
  modelOf: () => string | null
  /** Starts the run and speaks for its end; it outlives the confirm and the screen. */
  start: (chapter: { chapterId: string; chapterNumber: number }) => Promise<void>
}): {
  target: ChapterRegenerateConfirmTarget | null
  open: (row: Pick<StoreChapter, 'id' | 'sequenceNumber' | 'tokenCount'>) => void
  dismiss: () => void
  confirm: () => void
} {
  const [target, setTargetState] = useState<ChapterRegenerateConfirmTarget | null>(null)
  // Written with the state: a second press before the next render must find nothing to start.
  const held = useRef<ChapterRegenerateConfirmTarget | null>(null)
  const setTarget = useCallback((next: ChapterRegenerateConfirmTarget | null) => {
    held.current = next
    setTargetState(next)
  }, [])
  const reviewOpen = chapterOverlaysStore.useOverlays((s) => s.review != null)
  const latest = useRef({ modelOf, start })
  useEffect(() => {
    latest.current = { modelOf, start }
  })

  const open = useCallback(
    (row: Pick<StoreChapter, 'id' | 'sequenceNumber' | 'tokenCount'>) =>
      setTarget({
        chapterId: row.id,
        chapterNumber: row.sequenceNumber,
        tokens: row.tokenCount,
        model: latest.current.modelOf(),
      }),
    [setTarget],
  )
  const dismiss = useCallback(() => setTarget(null), [setTarget])
  const confirm = useCallback(() => {
    if (held.current == null) return
    const { chapterId, chapterNumber } = held.current
    setTarget(null)
    void latest.current.start({ chapterId, chapterNumber })
  }, [setTarget])

  // Under a pushed screen or the review window it would stay held and reappear on return. On
  // `target` too: a guard's Save can open it after focus went.
  useEffect(() => {
    if (target != null && (!active || reviewOpen)) dismiss()
  }, [target, active, reviewOpen, dismiss])

  return { target, open, dismiss, confirm }
}
