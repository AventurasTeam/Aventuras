import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'

import { toast } from '@/lib/toast'

import type { RowEditorHandle } from './row-editor'

/** How a write ended; `stale` landed (C2), so it closes the editor as `ok` does. */
export type RowEditorWriteOutcome = 'ok' | 'stale' | 'failed'

export type RowEditorWriteOptions<D, K extends string> = {
  /** What the editor shows until the user edits during this open. */
  stored: D
  /** Defaults to `Object.is`; a write closes the editor only on the draft it started with. */
  sameDraft?: (a: D, b: D) => boolean
  /** Toast copy for a write that fails once its editor closed, reopened or not. */
  failedAfterClose: (kind: K) => string
  /** Runs as a write starts: Chromium blurs a button the moment it disables. */
  keepFocus: () => void
  /** The caller's handle on the editor. */
  ref?: Ref<RowEditorHandle>
}

export type RowEditorWrite<D, K extends string> = {
  /** Pass to `RowEditor`'s `ref`. */
  editor: RefObject<RowEditorHandle | null>
  draft: D
  edit: (update: (current: D) => D) => void
  busy: K | null
  failed: boolean
  isOpen: () => boolean
  /** Call from `RowEditor`'s `onOpenChange`: each open starts from what's stored, with no error. */
  changeOpen: (open: boolean) => void
  /** Ignored while another write runs. */
  run: (kind: K, write: () => Promise<RowEditorWriteOutcome>) => Promise<void>
}

/**
 * A row editor's write lifecycle (app-settings.md → Context window): a write holds the editor
 * open, a failure shows inline or toasts once the editor closed, and a landed write closes it
 * unless the user edited meanwhile. The draft follows the store until the user edits, so a write
 * landing under a reopened editor shows in it instead of a pre-write copy a Save would write back.
 */
export function useRowEditorWrite<D, K extends string>({
  stored,
  sameDraft = Object.is,
  failedAfterClose,
  keepFocus,
  ref,
}: RowEditorWriteOptions<D, K>): RowEditorWrite<D, K> {
  const editor = useRef<RowEditorHandle>(null)
  const running = useRef(false)
  const open = useRef(false)
  // Counts opens: a write acts on the editor only if no close and reopen came between.
  const session = useRef(0)
  const [edited, setEdited] = useState<{ draft: D } | null>(null)
  // The user's edit right now; a write compares it with its start, and a store change is no edit.
  const live = useRef<{ draft: D } | null>(null)
  const [busy, setBusy] = useState<K | null>(null)
  const [failed, setFailed] = useState(false)

  useImperativeHandle(ref, () => ({
    open: () => editor.current?.open(),
    close: () => editor.current?.close() ?? Promise.resolve(),
    whenGone: () => editor.current?.whenGone() ?? Promise.resolve(),
  }))

  const sameLive = (a: { draft: D } | null, b: { draft: D } | null) =>
    a === null || b === null ? a === b : sameDraft(a.draft, b.draft)

  const edit = (update: (current: D) => D) => {
    const next = { draft: update(live.current?.draft ?? stored) }
    live.current = next
    setEdited(next)
  }

  const changeOpen = (next: boolean) => {
    open.current = next
    if (!next) return
    session.current += 1
    live.current = null
    setEdited(null)
    setFailed(false)
  }

  const run = async (kind: K, write: () => Promise<RowEditorWriteOutcome>) => {
    if (running.current) return
    running.current = true
    const started = session.current
    const startedDraft = live.current
    keepFocus()
    setBusy(kind)
    setFailed(false)
    let outcome: RowEditorWriteOutcome
    try {
      outcome = await write()
    } catch {
      outcome = 'failed'
    }
    running.current = false
    setBusy(null)
    const sameSession = open.current && session.current === started
    if (outcome === 'failed') {
      if (sameSession) setFailed(true)
      else toast.error(failedAfterClose(kind))
    } else if (sameSession && sameLive(live.current, startedDraft)) {
      void editor.current?.close()
    }
  }

  return {
    editor,
    draft: edited === null ? stored : edited.draft,
    edit,
    busy,
    failed,
    isOpen: () => open.current,
    changeOpen,
    run,
  }
}
