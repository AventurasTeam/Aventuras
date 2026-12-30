import { useContext, useLayoutEffect, useRef } from 'react'

import type { ControlledTextSyncArgs } from './controlled-text-sync-types'
import { LayerExitContext } from './layer-exit'

type SubmitHandler = NonNullable<ControlledTextSyncArgs['onSubmitEditing']>

/**
 * A submit handler closes over its render's text, which lacks a key still unanswered: Enter waits
 * for that key's answer, then runs the handler of that render. Call it below the text sync's own
 * effects, which take the answers in.
 */
export function useHeldSubmit<Key>(
  readAwaited: () => readonly Key[],
  onSubmitEditing: SubmitHandler | undefined,
): SubmitHandler | undefined {
  const heldRef = useRef<{ key: Key; event: Parameters<SubmitHandler>[0] } | null>(null)
  const layerLeaving = useContext(LayerExitContext)

  // After every render: an answer is not always a new `value`.
  useLayoutEffect(() => {
    const held = heldRef.current
    if (held === null || readAwaited().includes(held.key)) return
    heldRef.current = null
    // A leaving layer's transition answers with the handler from before the key.
    if (layerLeaving?.current !== true) onSubmitEditing?.(held.event)
  })

  if (onSubmitEditing === undefined) return undefined
  return (event) => {
    const awaited = readAwaited()
    if (awaited.length === 0) {
      onSubmitEditing(event)
      return
    }
    event.persist()
    heldRef.current = { key: awaited[awaited.length - 1]!, event }
  }
}
