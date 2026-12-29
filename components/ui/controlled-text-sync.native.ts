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

// setTextAndSelection's "leave the caret to the field".
const KEEP_CARET = -1

// Never give `value` to the native TextInput. A portal hands its children on from an effect, so a
// host outside it answers a key one or more commits late, and RN would write that older `value`
// over what the field holds by then. The field's own text stands instead, and `value` is pushed
// over it only once the last key is answered. Until then `value` is older than the host's own
// state, which has every key already; after that the two agree or the host meant it: a clear, a
// reset, a fill, a key it refused.
// A host sets `value` in the change handler itself: one that waits (a timer, a promise, its own
// transition) would read as refusing the key.
// Full bisect: docs/implementation/lessons-learned/portal-controlled-textinput-caret.md
export function useControlledTextSync({
  value,
  defaultValue,
  onChange,
}: ControlledTextSyncArgs): ControlledTextSyncResult {
  const hostRef = useRef<TextInput | null>(null)
  const [initialText] = useState(() => value ?? defaultValue)
  const nativeTextRef = useRef(initialText ?? '')
  const lastChangeRef = useRef<ChangeEvent | null>(null)
  const settledChangeRef = useRef<ChangeEvent | null>(null)
  const [answeredChange, setAnsweredChange] = useState<ChangeEvent | null>(null)
  const layerLeaving = useContext(LayerExitContext)

  const handleChange = (event: ChangeEvent) => {
    nativeTextRef.current = event.nativeEvent.text
    lastChangeRef.current = event
    // React renders a transition only when nothing more urgent is left, the effects of every
    // portal on the way included: by then the answer has arrived, or there is none.
    startTransition(() => setAnsweredChange(event))
    onChange?.(event)
  }

  useLayoutEffect(() => {
    if (answeredChange !== lastChangeRef.current) return
    const typing = settledChangeRef.current !== answeredChange
    settledChangeRef.current = answeredChange
    if (typeof value !== 'string' || value === nativeTextRef.current) return
    if (layerLeaving?.current === true) return
    nativeTextRef.current = value
    const host = hostRef.current
    if (host == null) return
    const eventCount = answeredChange?.nativeEvent.eventCount ?? 0
    const caret = typing ? KEEP_CARET : value.length
    textInputCommands.setTextAndSelection(host, eventCount, value, caret, caret)
  }, [value, answeredChange, layerLeaving])

  return { hostRef, fieldProps: { defaultValue: initialText, onChange: handleChange } }
}
