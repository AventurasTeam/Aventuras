import { startTransition, useContext, useLayoutEffect, useState } from 'react'

import type { ControlledTextSyncArgs, ControlledTextSyncResult } from './controlled-text-sync-types'
import { LayerExitContext } from './layer-exit'

const NONE: readonly string[] = []

// React DOM writes `value` back after every key, and a host outside a bottom Sheet's portal answers
// a commit or more late. So a field in one shows its own text until its last key is answered.
// Traces and limits: docs/implementation/lessons-learned/portal-controlled-textinput-caret.md
export function useControlledTextSync({
  value,
  defaultValue,
  onChange,
}: ControlledTextSyncArgs): ControlledTextSyncResult {
  // The texts it told its host and has no answer to yet, oldest first.
  const [awaited, setAwaited] = useState(NONE)
  const layerLeaving = useContext(LayerExitContext)

  // An echo is an answer too: a screen that streams can keep the transition waiting.
  useLayoutEffect(() => {
    if (typeof value === 'string')
      setAwaited((texts) => (texts.includes(value) ? texts.slice(texts.indexOf(value) + 1) : texts))
  }, [value])

  // Every other layer on web is React's own portal, which answers in the same commit.
  if (layerLeaving === null)
    return { hostRef: undefined, fieldProps: { value, defaultValue, onChange } }

  const handleChange: ControlledTextSyncArgs['onChange'] = (event) => {
    const { text } = event.nativeEvent
    setAwaited((texts) => [...texts, text])
    // A transition renders once nothing more urgent is left, every portal's effect included. React
    // replays a later key over it.
    startTransition(() => setAwaited((texts) => (layerLeaving.current ? texts : NONE)))
    onChange?.(event)
  }

  const shown = typeof value === 'string' ? (awaited.at(-1) ?? value) : value
  return { hostRef: undefined, fieldProps: { value: shown, defaultValue, onChange: handleChange } }
}
