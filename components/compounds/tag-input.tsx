import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  BackHandler,
  Platform,
  TextInput,
  View,
  type BlurEvent,
  type TextInputKeyPressEvent,
  type TextInputSubmitEditingEvent,
} from 'react-native'

import { leaveCommitProps } from '@/components/ui/leave-commit'
import { holdPendingText, pendingTextProps } from '@/components/ui/pending-text'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Tag } from '@/components/ui/tag'
import { useUndoOfTypedTextOnly } from '@/components/ui/undo-steps'
import { useWindowCloseGuard } from '@/hooks/use-window-close-guard'
import { cn } from '@/lib/utils'

import { commitMany, splitIncoming } from './tag-input-logic'

type TagInputProps = {
  /** Controlled value — committed tags. */
  value: readonly string[]
  /** Fires on add (Enter / comma / blur / paste-split) and on remove (chip × / Backspace-on-empty). */
  onChange: (next: string[]) => void

  /** Persistent accessible name for the inner text input. */
  label?: string
  placeholder?: string
  disabled?: boolean
  /**
   * When set with `disabled`, surfaces as the browser-native `title`
   * tooltip on web. RN-Web's `View` filters unknown HTML attrs, so
   * a `title` prop on the wrapper doesn't reach the DOM — same
   * raw-`<div>` workaround Input and Autocomplete use.
   */
  disabledReason?: string
  'aria-invalid'?: boolean | 'true' | 'false'

  className?: string
  inputClassName?: string

  /** Total tags ceiling. When reached, the input visually disables; chip × still works. */
  maxCount?: number
}

export function TagInput({
  value,
  onChange,
  label,
  placeholder,
  disabled,
  disabledReason,
  'aria-invalid': ariaInvalid,
  className,
  inputClassName,
  maxCount,
}: TagInputProps) {
  const [typed, setTyped] = useState('')
  // Ahead of `typed` until the next render: on Android a key can come before the render of the last.
  const newestTyped = useRef('')
  useLayoutEffect(() => {
    newestTyped.current = typed
  })
  // Android can report a Backspace on either side of the change it made, so the two are paired.
  const unpaired = useRef<'press' | 'change' | null>(null)
  const [focused, setFocused] = useState(false)
  const undoRef = useUndoOfTypedTextOnly(typed)

  const isInvalid = ariaInvalid === true || ariaInvalid === 'true'
  const atCap = maxCount != null && value.length >= maxCount
  const inputEditable = !disabled && !atCap

  // `text` is the event's: a key right before it has no render yet, and a separator may still stand
  // in it. Clears `typed` even when nothing commits (a blank, a dupe).
  // A disabled input keeps focus and still gets keys (RN-Web's readOnly doesn't stop
  // keydown), so it changes nothing here and in handleKeyPress; the typed text waits.
  const commitText = useCallback(
    (text: string) => {
      if (disabled) return
      const next = commitMany(value, splitIncoming(text), maxCount)
      if (next !== null) onChange(next)
      setTyped('')
    },
    [disabled, value, onChange, maxCount],
  )

  const handleChangeText = useCallback(
    (raw: string) => {
      // A web key always comes before its change, and a Delete or a cut there has no press.
      const shorter = Platform.OS !== 'web' && raw.length < newestTyped.current.length
      unpaired.current = shorter && unpaired.current !== 'change' ? 'press' : null
      newestTyped.current = raw
      const hasSep = raw.includes(',') || raw.includes('\n')
      if (hasSep) {
        const lastSepIdx = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('\n'))
        const head = raw.slice(0, lastSepIdx)
        const tail = raw.slice(lastSepIdx + 1)
        const pieces = splitIncoming(head)
        if (pieces.length > 0) {
          const next = commitMany(value, pieces, maxCount)
          if (next !== null) onChange(next)
        }
        setTyped(tail)
        return
      }
      setTyped(raw)
    },
    [value, onChange, maxCount],
  )

  const handleKeyPress = useCallback(
    (e: TextInputKeyPressEvent) => {
      if (e.nativeEvent.key !== 'Backspace') return
      if (unpaired.current === 'press') {
        unpaired.current = null
        return
      }
      const empty = newestTyped.current === ''
      if (!empty) unpaired.current = 'change'
      if (!disabled && empty && value.length > 0) {
        e.preventDefault?.()
        onChange(value.slice(0, -1))
      }
    },
    [disabled, value, onChange],
  )

  // No surface's guard counts text still in the field, and leaving unmounts it before any blur: a
  // way out, and on Android any touch elsewhere, enters the tag first.
  const pending = !disabled && commitMany(value, splitIncoming(typed), maxCount) !== null

  const fieldId = useId()
  useEffect(() => {
    if (Platform.OS !== 'android' || !pending) return undefined
    const commit = () => commitText(newestTyped.current)
    const release = holdPendingText(fieldId, commit)
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      commit()
      return true
    })
    return () => {
      release()
      sub.remove()
    }
  }, [pending, commitText, fieldId])

  useWindowCloseGuard(pending, (proceed) => {
    // A dirtier surface asked first, and its dialog's focus already entered the tag.
    if (newestTyped.current === '') proceed()
    else commitText(newestTyped.current)
  })

  const handleSubmitEditing = useCallback(
    (e: TextInputSubmitEditingEvent) => commitText(e.nativeEvent.text),
    [commitText],
  )

  const leaveProps = leaveCommitProps(commitText)
  const handleBlur = (e: BlurEvent) => {
    setFocused(false)
    leaveProps.onBlur?.(e)
  }

  const handleFocus = useCallback(() => {
    setFocused(true)
  }, [])

  const removeAt = useCallback(
    (idx: number) => {
      onChange(value.filter((_, i) => i !== idx))
    },
    [value, onChange],
  )

  const wrapperClasses = cn(
    'flex-row flex-wrap items-center gap-1.5 rounded-md border border-border bg-bg-base px-2',
    focused
      ? Platform.select({
          web: isInvalid
            ? 'border-danger ring-danger/20 ring-[3px]'
            : 'border-accent ring-focus-ring/50 ring-[3px]',
          default: isInvalid ? 'border-danger' : 'border-accent',
        })
      : isInvalid && 'border-danger',
    disabled && cn('opacity-50', Platform.select({ web: 'cursor-not-allowed select-none' })),
    Platform.select({ web: 'transition-[color,box-shadow] outline-none' }),
    className,
  )

  const inputClasses = cn(
    'min-h-control-md min-w-[60px] flex-1 text-sm text-fg-primary',
    Platform.select({
      web: 'placeholder:text-fg-muted outline-none',
      native: 'placeholder:text-fg-muted',
    }),
    inputClassName,
  )

  const wrapper = (
    <View className={wrapperClasses} {...pendingTextProps(fieldId)}>
      {value.map((tag, idx) => (
        <Tag key={`${idx}:${tag}`} removable onRemove={() => removeAt(idx)} disabled={disabled}>
          {tag}
        </Tag>
      ))}
      <TextInput
        ref={undoRef}
        value={typed}
        onChangeText={handleChangeText}
        onKeyPress={handleKeyPress}
        onSubmitEditing={handleSubmitEditing}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onEndEditing={leaveProps.onEndEditing}
        editable={inputEditable}
        aria-label={label}
        placeholder={value.length === 0 ? placeholder : undefined}
        // Enter keeps focus for the next tag: native reads submitBehavior, RN-Web only blurOnSubmit.
        submitBehavior="submit"
        blurOnSubmit={false}
        returnKeyType="default"
        className={inputClasses}
      />
    </View>
  )

  return <ReasonTooltip reason={disabled ? disabledReason : undefined}>{wrapper}</ReasonTooltip>
}

export type { TagInputProps }
