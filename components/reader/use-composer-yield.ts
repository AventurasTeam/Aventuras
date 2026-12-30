import { useCallback, useState } from 'react'

import { useKeyboardShown } from '@/hooks/use-keyboard-shown'
import type { Tier } from '@/hooks/use-tier'

/**
 * Whether the suggestion strip and the composer give their room to an entry's inline editor: on the
 * phone tier, once the editor has focus under the soft keyboard and until that keyboard goes. Save
 * and Cancel close the editor first, and the two would show above a keyboard on its way down.
 * `reportEditorFocus` crosses the reader document's bridge, so it settles and never rejects.
 */
export function useComposerYield(tier: Tier) {
  const keyboardShown = useKeyboardShown()
  const [editorFocused, setEditorFocused] = useState(false)
  const [yielded, setYielded] = useState(false)
  const yields = keyboardShown && (editorFocused || yielded)
  if (yields !== yielded) setYielded(yields)

  const reportEditorFocus = useCallback(async (focused: boolean) => setEditorFocused(focused), [])
  const takeRoomBack = useCallback(() => {
    setEditorFocused(false)
    setYielded(false)
  }, [])
  return { composerYields: tier === 'phone' && yields, reportEditorFocus, takeRoomBack }
}
