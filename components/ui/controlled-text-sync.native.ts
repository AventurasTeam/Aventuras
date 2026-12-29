import {
  startTransition,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react'
import { codegenNativeCommands, type TextInput } from 'react-native'

import type { ControlledTextSyncArgs, ControlledTextSyncResult } from './controlled-text-sync-types'
import { LayerExitContext } from './layer-exit'

type ChangeEvent = Parameters<NonNullable<ComponentProps<typeof TextInput>['onChange']>>[0]

type TextInputCommands = {
  setTextAndSelection(
    viewRef: TextInput,
    mostRecentEventCount: number,
    value: string | null,
    start: number,
    end: number,
  ): void
}

// RN dispatches a host command by name, so one object serves every platform's TextInput host;
// RN's own per-platform Commands sit behind deep imports that dev builds warn about.
const textInputCommands = codegenNativeCommands<TextInputCommands>({
  supportedCommands: ['setTextAndSelection'],
})

/** A text the field reported to its host. */
type Key = { text: string }

// setTextAndSelection's "leave the caret to the field".
const KEEP_CARET = -1

// `value` can be older than the field's own text: a host outside a portal answers a key commits
// late. So RN never gets it, and it is pushed only once the last key is answered: a difference by
// then is the host's word (a clear, a fill, a refused key). A host must set `value` in the change
// handler itself; one that waits reads as refusing the key.
// Traces and limits: docs/implementation/lessons-learned/portal-controlled-textinput-caret.md
export function useControlledTextSync({
  value,
  defaultValue,
  onChange,
}: ControlledTextSyncArgs): ControlledTextSyncResult {
  const hostRef = useRef<TextInput | null>(null)
  const [initialText] = useState(() => value ?? defaultValue)
  const nativeTextRef = useRef(initialText ?? '')
  const eventCountRef = useRef(0)
  // Oldest first; a key leaves once it is answered.
  const awaitedRef = useRef<Key[]>([])
  const [passedKey, setPassedKey] = useState<Key | null>(null)
  const layerLeaving = useContext(LayerExitContext)

  const handleChange = (event: ChangeEvent) => {
    // React Native empties the event after its handlers and uses it again: copy, never keep it.
    const key: Key = { text: event.nativeEvent.text }
    nativeTextRef.current = key.text
    eventCountRef.current = event.nativeEvent.eventCount
    awaitedRef.current.push(key)
    // A transition renders once nothing more urgent is left, every portal's effect included: the
    // answer has arrived by then, or there is none.
    startTransition(() => setPassedKey(key))
    onChange?.(event)
  }

  // An echo is an answer too: a screen that streams can keep the transition waiting.
  useLayoutEffect(() => {
    const awaited = awaitedRef.current
    awaited.splice(0, awaited.findIndex((key) => key.text === value) + 1)
  }, [value])

  useLayoutEffect(() => {
    const awaited = awaitedRef.current
    const typing = awaited.length > 0
    awaited.splice(0, awaited.findIndex((key) => key === passedKey) + 1)
    if (awaited.length > 0) return
    if (typeof value !== 'string' || value === nativeTextRef.current) return
    if (layerLeaving?.current === true) return
    nativeTextRef.current = value
    const host = hostRef.current
    if (host == null) return
    const caret = typing ? KEEP_CARET : value.length
    textInputCommands.setTextAndSelection(host, eventCountRef.current, value, caret, caret)
  }, [value, passedKey, layerLeaving])

  return { hostRef, fieldProps: { defaultValue: initialText, onChange: handleChange } }
}
