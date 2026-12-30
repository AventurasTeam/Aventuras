import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ForwardedRef,
} from 'react'
import { View } from 'react-native'

import { EmbedWindowCounter } from '@/components/compounds/embed-window-counter'
import { Button } from '@/components/ui/button'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import type { ComposerMode } from '@/lib/composer-wrap'
import { t } from '@/lib/i18n'
import { dismissKeyboard, isKeyboardVisible } from '@/lib/keyboard'
import { lintNarrativeText } from '@/lib/spellcheck'

import { DeepCheck } from './deep-check'
import { SpellcheckTextarea } from './spellcheck-textarea'
import type { DeepRequestControl } from './use-deep-request'

type Lint = Awaited<ReturnType<typeof lintNarrativeText>>[number]

type ComposerProps = {
  /** Caller ANDs `stories.settings.composerModesEnabled` with `mode !== 'creative'`. */
  modesEnabled: boolean
  isGenerating: boolean
  /** No story to draft against (unhydrated / failed): the whole composer is inert. */
  disabled?: boolean
  /**
   * The reader's edit gate is held. Only Send and the `deep` box are refused: the draft and the
   * mode are local state until send (principles.md → What's not gated).
   */
  sendBlocked?: boolean
  /**
   * Reason line under the composer when `disabled`; Send's and `deep`'s either way. Wins over
   * `leadMissingReason`.
   */
  disabledReason?: string
  /**
   * The branch needs a lead and has none: Send refuses (draft kept), the picker disables on Free
   * (stays Free once the lead is back); shown as the reason line, as Android has no tooltip.
   */
  leadMissingReason?: string
  /** The deep request's box; absent draws none. */
  deep?: DeepRequestControl
  onSend: (rawText: string, mode: ComposerMode) => void
  onCancel: () => void
  onFocus?: () => void
  onBlur?: () => void
}

type ComposerHandle = {
  /** Refill the input (e.g. after a cancelled turn) so the user can edit/re-send. */
  restoreDraft: (text: string, mode: ComposerMode) => void
  /** The live draft, read on demand — a suggestion refresh sends it as `refreshGuidance`. */
  getDraft: () => { text: string; mode: ComposerMode }
}

function getModeOptions(): SelectOption[] {
  return [
    {
      value: 'do',
      label: t('reader:composerMode.do'),
      description: t('reader:composerModeHint.do'),
    },
    {
      value: 'say',
      label: t('reader:composerMode.say'),
      description: t('reader:composerModeHint.say'),
    },
    {
      value: 'think',
      label: t('reader:composerMode.think'),
      description: t('reader:composerModeHint.think'),
    },
    {
      value: 'free',
      label: t('reader:composerMode.free'),
      description: t('reader:composerModeHint.free'),
    },
  ]
}

// Long enough that a normal typing cadence never trips it — this fires only
// once the user has actually paused, not between keystrokes.
const LINT_DEBOUNCE_MS = 2000

export const Composer = forwardRef(function Composer(
  {
    modesEnabled,
    isGenerating,
    disabled = false,
    sendBlocked = false,
    disabledReason,
    leadMissingReason,
    deep,
    onSend,
    onCancel,
    onFocus,
    onBlur,
  }: ComposerProps,
  ref: ForwardedRef<ComposerHandle>,
) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<ComposerMode>('free')
  const [lints, setLints] = useState<Lint[]>([])

  // Reset, not masked: the lead coming back (undo, Set as lead) must not re-arm a
  // mode under a draft typed while the picker read Free (principles.md → Composer mode).
  if (leadMissingReason != null && mode !== 'free') setMode('free')

  // Mirrored during render: the handle is built once, so reading `text` /
  // `mode` through its closure would hand back mount-time values forever.
  const textRef = useRef(text)
  const modeRef = useRef(mode)
  textRef.current = text
  modeRef.current = mode

  useImperativeHandle(
    ref,
    () => ({
      restoreDraft: (nextText, nextMode) => {
        setText(nextText)
        setMode(nextMode)
        // Lints carry offsets into the text they were computed from; keeping
        // them across a wholesale replacement underlines the wrong spans until
        // the debounce re-runs.
        setLints([])
      },
      getDraft: () => ({ text: textRef.current, mode: modeRef.current }),
    }),
    [],
  )

  useEffect(() => {
    if (text.trim().length === 0) {
      setLints([])
      return
    }
    let cancelled = false
    const handle = setTimeout(() => {
      void lintNarrativeText(text).then((result) => {
        if (!cancelled) setLints(result)
      })
    }, LINT_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [text])

  const canSend = text.trim().length > 0
  const leadMissing = leadMissingReason != null
  const sendDisabled = disabled || sendBlocked || leadMissing || !canSend
  const modesUsable = modesEnabled && !leadMissing
  const reasonLine =
    disabled && disabledReason != null && disabledReason.length > 0
      ? disabledReason
      : leadMissingReason != null && leadMissingReason.length > 0
        ? leadMissingReason
        : undefined

  function handleSubmit() {
    // Backstop: a disabled Send drops presses before they get here; this guards any other caller.
    // Keeps the draft, which clears only after onSend.
    if (sendDisabled) return
    // Dismissing also blurs (`keepFocus` defaults false): on Android a focused
    // input under a hidden keyboard is the state a tap won't reopen. The guard
    // is a no-op on web and with a hardware keyboard.
    if (isKeyboardVisible()) void dismissKeyboard()
    onSend(text, modesUsable ? mode : 'free')
    setText('')
    setLints([])
  }

  return (
    <View className="shrink gap-2" testID="composer">
      <SpellcheckTextarea
        value={text}
        onChangeText={setText}
        editable={!disabled}
        placeholder={t('reader:composerPlaceholder')}
        lints={lints}
        onFocus={onFocus}
        onBlur={onBlur}
        // Where the keyboard leaves too little room the field gives way, and scrolls inside.
        className="min-h-touch shrink"
      />

      {/* Raw text, not the stored wrapped form: the wrap's subject word and punctuation are
          a rounding error against a 512-token window, so pov/leadName stay unthreaded. */}
      <EmbedWindowCounter text={text} variant="query" />

      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          {modesEnabled ? (
            <Select
              options={getModeOptions()}
              value={modesUsable ? mode : 'free'}
              onValueChange={(value) => setMode(value as ComposerMode)}
              mode="dropdown"
              size="sm"
              disabled={disabled || leadMissing}
              disabledReason={leadMissingReason}
              label={t('reader:composerModeLabel')}
              renderTrigger={({ selected }) => (
                <View className="flex-row items-baseline gap-1.5">
                  <Text size="xs" variant="muted" className="uppercase tracking-wider">
                    {t('reader:composerModeLabel')}
                  </Text>
                  <Text size="sm" className="font-medium">
                    {selected?.label}
                  </Text>
                </View>
              )}
              renderRow={({ option, selected }) => (
                <View className="flex-1">
                  <Text size="sm" className={selected ? 'font-semibold' : undefined}>
                    {option.label}
                  </Text>
                  {option.description != null ? (
                    <Text size="xs" variant="muted">
                      {option.description}
                    </Text>
                  ) : null}
                </View>
              )}
            />
          ) : null}
        </View>

        <View className="flex-row items-center gap-1.5">
          {deep != null ? (
            <DeepCheck
              requested={deep.requested}
              onChange={deep.onChange}
              disabled={disabled || sendBlocked}
              disabledReason={disabledReason}
            />
          ) : null}
          {isGenerating ? (
            <Button variant="destructive" onPress={onCancel}>
              <Text>{t('cancel')}</Text>
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={sendDisabled}
              disabledReason={disabled || sendBlocked ? disabledReason : leadMissingReason}
              onPress={handleSubmit}
            >
              <Text>{t('reader:send')}</Text>
            </Button>
          )}
        </View>
      </View>

      {reasonLine != null ? (
        <Text size="xs" variant="muted">
          {reasonLine}
        </Text>
      ) : null}
    </View>
  )
})

export type { ComposerHandle, ComposerProps }
