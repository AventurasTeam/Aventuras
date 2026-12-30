import { useCallback, useLayoutEffect, useRef, type RefCallback } from 'react'
import type { TextInput } from 'react-native'

type Field = HTMLInputElement | HTMLTextAreaElement

/** Empties a field's native undo stack, which no API reaches. False where it has to wait. */
function dropUndoSteps(field: Field): boolean {
  if (field instanceof HTMLInputElement) {
    // Chromium drops the steps with a new type, and keeps the focus and the selection.
    const type = field.getAttribute('type')
    field.type = field.type === 'search' ? 'text' : 'search'
    if (type === null) field.removeAttribute('type')
    else field.setAttribute('type', type)
    return true
  }
  // A textarea has no type: it has to leave the document, which would take its focus.
  if (document.activeElement === field) return false
  const { scrollTop } = field
  field.parentNode?.insertBefore(field, field.nextSibling)
  field.scrollTop = scrollTop
  return true
}

/**
 * Web only. The browser's undo replays a field's old steps over whatever it holds by then, so once
 * the app writes a text of its own (a Discard, a clear), Ctrl+Z would bring back text nobody typed:
 * the steps go with the write. `shown` is what React DOM writes into the field.
 */
export function useUndoOfTypedTextOnly(shown: string | undefined): RefCallback<TextInput> {
  const fieldRef = useRef<Field | null>(null)
  // The text after the last step; null with none to undo, so a streamed text costs nothing.
  const typedRef = useRef<string | null>(null)
  const staleRef = useRef(false)

  // After every render: a textarea's drop waits for the render its blur brings.
  useLayoutEffect(() => {
    if (shown === undefined || fieldRef.current === null) return
    if (typedRef.current !== null && typedRef.current !== shown) {
      typedRef.current = null
      staleRef.current = true
    }
    if (staleRef.current && dropUndoSteps(fieldRef.current)) staleRef.current = false
  })

  return useCallback((host: TextInput | null) => {
    if (host === null) return
    const field = host as unknown as Field
    const noteTyped = () => {
      typedRef.current = field.value
    }
    fieldRef.current = field
    field.addEventListener('input', noteTyped)
    return () => {
      field.removeEventListener('input', noteTyped)
      fieldRef.current = null
    }
  }, [])
}
