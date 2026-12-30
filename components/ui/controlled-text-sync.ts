import { startTransition, useContext, useLayoutEffect, useState } from 'react'

import type { ControlledTextSyncArgs, ControlledTextSyncResult } from './controlled-text-sync-types'
import { useHeldSubmit } from './held-submit'
import { isComposing } from './ime'
import { LayerExitContext } from './layer-exit'
import { useUndoOfTypedTextOnly } from './undo-steps'

const NONE: readonly string[] = []

// React DOM writes `value` back after every key, and through a bottom Sheet's portal it arrives a
// commit or more late. So a field there shows its own text until its last key is answered.
// Traces and limits: docs/implementation/lessons-learned/portal-controlled-textinput-caret.md
export function useControlledTextSync({
  value,
  defaultValue,
  onChange,
  onSubmitEditing,
  onKeyPress,
}: ControlledTextSyncArgs): ControlledTextSyncResult {
  // The texts it told its host and has no answer to yet, oldest first.
  const [awaited, setAwaited] = useState(NONE)
  const layerLeaving = useContext(LayerExitContext)

  // An echo is an answer too: a screen that streams can keep the transition waiting.
  useLayoutEffect(() => {
    if (typeof value === 'string')
      setAwaited((texts) => (texts.includes(value) ? texts.slice(texts.indexOf(value) + 1) : texts))
  }, [value])

  const handleSubmitEditing = useHeldSubmit(() => awaited, onSubmitEditing)

  // Web's other layers with a field are React's own portals, which answer in the same commit.
  const ownText = layerLeaving === null ? undefined : awaited.at(-1)
  const shown = typeof value === 'string' ? (ownText ?? value) : value
  const hostRef = useUndoOfTypedTextOnly(shown)

  if (layerLeaving === null)
    return { hostRef, fieldProps: { value, defaultValue, onChange, onSubmitEditing } }

  const handleChange: ControlledTextSyncArgs['onChange'] = (event) => {
    const { text } = event.nativeEvent
    setAwaited((texts) => [...texts, text])
    // Renders once nothing more urgent is left, every portal's effect included; a later key stays.
    startTransition(() => setAwaited((texts) => (layerLeaving.current ? texts : NONE)))
    onChange?.(event)
  }

  // `onKeyPress` runs ahead of RN Web's submit, and a field that keeps its focus submits there.
  const handleKeyPress: ControlledTextSyncArgs['onKeyPress'] = (event) => {
    const text = awaited.at(-1)
    const enter = event.nativeEvent.key === 'Enter' && !isComposing(event)
    if (!enter || text === undefined || handleSubmitEditing === undefined) {
      onKeyPress?.(event)
      return
    }
    event.preventDefault()
    const nativeEvent = Object.assign(event.nativeEvent, { text })
    handleSubmitEditing(Object.assign(event, { nativeEvent }))
  }

  return {
    hostRef,
    fieldProps: {
      value: shown,
      defaultValue,
      onChange: handleChange,
      onSubmitEditing: handleSubmitEditing,
      ...(onKeyPress && { onKeyPress: handleKeyPress }),
    },
  }
}
