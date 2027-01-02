import { useCallback, useEffect, useRef } from 'react'

import type { StoreChapter } from '@/lib/stores'

import { useCardConfirm } from './use-card-confirm'

export type ChapterRegenerateConfirmTarget = {
  chapterId: string
  chapterNumber: number
  tokens: number
  model: string | null
}

/** The Timeline's confirm for a closed chapter (chapter-timeline.md → Regenerate summary). */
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
  const { target, press, show, close } = useCardConfirm<ChapterRegenerateConfirmTarget>({ active })
  const latest = useRef({ modelOf, start })
  useEffect(() => {
    latest.current = { modelOf, start }
  })

  const open = useCallback(
    (row: Pick<StoreChapter, 'id' | 'sequenceNumber' | 'tokenCount'>) => {
      const claim = press()
      if (claim == null) return
      show({
        claim,
        target: {
          chapterId: row.id,
          chapterNumber: row.sequenceNumber,
          tokens: row.tokenCount,
          model: latest.current.modelOf(),
        },
      })
    },
    [press, show],
  )
  const dismiss = useCallback(() => void close(), [close])
  const confirm = useCallback(() => {
    // A second press before the next render finds the confirm closed, and nothing to start.
    if (target == null || !close()) return
    const { chapterId, chapterNumber } = target
    void latest.current.start({ chapterId, chapterNumber })
  }, [target, close])

  return { target, open, dismiss, confirm }
}
