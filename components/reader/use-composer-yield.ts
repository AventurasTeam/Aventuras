import { useCallback, useState } from 'react'

import { useKeyboardShown } from '@/hooks/use-keyboard-shown'
import type { Tier } from '@/hooks/use-tier'

/**
 * Whether the suggestion strip and the composer give their room to an entry's inline editor: on the
 * phone tier, while the editor has focus and the soft keyboard is up. `reportEditorFocus` crosses
 * the reader document's bridge, so it settles and never rejects.
 */
export function useComposerYield(tier: Tier) {
  const keyboardShown = useKeyboardShown()
  const [editorFocused, setEditorFocused] = useState(false)
  const reportEditorFocus = useCallback(async (focused: boolean) => setEditorFocused(focused), [])
  return { composerYields: tier === 'phone' && keyboardShown && editorFocused, reportEditorFocus }
}
