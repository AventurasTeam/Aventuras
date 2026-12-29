import { startTransition, useContext, useState } from 'react'

import type { ControlledTextSyncArgs, ControlledTextSyncResult } from './controlled-text-sync-types'
import { LayerExitContext } from './layer-exit'

// React DOM writes `value` back after every key, and a host outside a bottom Sheet's portal answers
// a commit or more late. So a field in one shows its own text until its last key is answered.
// Traces and limits: docs/implementation/lessons-learned/portal-controlled-textinput-caret.md
export function useControlledTextSync({
  value,
  defaultValue,
  onChange,
}: ControlledTextSyncArgs): ControlledTextSyncResult {
  const [unanswered, setUnanswered] = useState<string | null>(null)
  const layerLeaving = useContext(LayerExitContext)
  // Every other layer on web is React's own portal, which answers in the same commit.
  if (layerLeaving === null)
    return { hostRef: undefined, fieldProps: { value, defaultValue, onChange } }

  const handleChange: ControlledTextSyncArgs['onChange'] = (event) => {
    setUnanswered(event.nativeEvent.text)
    // A transition renders once nothing more urgent is left, every portal's effect included. React
    // replays a later key over it.
    startTransition(() => setUnanswered((last) => (layerLeaving.current ? last : null)))
    onChange?.(event)
  }

  const shown = typeof value === 'string' && unanswered !== null ? unanswered : value
  return { hostRef: undefined, fieldProps: { value: shown, defaultValue, onChange: handleChange } }
}
