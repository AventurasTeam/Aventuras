import { useId, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react'
import {
  Platform,
  Pressable,
  View,
  type PressableProps,
  type TextInputKeyPressEvent,
} from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Button } from '@/components/ui/button'
import { useChipHitSlop } from '@/components/ui/hit-slop'
import { isComposing } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { generationWindowOf, type GenerationWindow } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

import { RowEditor, type RowEditorHandle } from './row-editor'
import {
  parseWindowInput,
  windowChipLabel,
  windowSaveEnabled,
  windowSecondaryAction,
  type RowWindow,
  type WindowSecondaryAction,
} from './window-chip'

/** How a write ended; `stale` landed (C2), so it closes the editor as `ok` does. */
export type WindowWriteOutcome = 'ok' | 'stale' | 'failed'

export type WindowEditorProps = {
  modelId: string
  rowWindow: RowWindow
  onSave: (tokens: number) => Promise<WindowWriteOutcome>
  onSecondary: (action: WindowSecondaryAction) => Promise<WindowWriteOutcome>
  onOpenChange?: (open: boolean) => void
  ref?: Ref<RowEditorHandle>
}

type WindowWrite = 'save' | WindowSecondaryAction

// Toast copy for a write that fails after its editor closed, reopened or not: its line is gone.
const FAILED_AFTER_CLOSE = {
  save: 'settings:immediate.failed.setWindow',
  'reset-to-detected': 'settings:immediate.failed.setWindow',
  clear: 'settings:immediate.failed.setWindow',
  'clear-detected': 'settings:immediate.failed.clearDetectedWindow',
} as const satisfies Record<WindowWrite, string>

const SECONDARY_LABEL = {
  'reset-to-detected': 'settings:providers.models.window.resetToDetected',
  clear: 'settings:providers.models.window.clear',
  'clear-detected': 'settings:providers.models.window.clearDetected',
} as const satisfies Record<WindowSecondaryAction, string>

const CHIP_CLASS = cn(
  'h-control-xs min-w-[44px] flex-row items-center justify-center gap-1 rounded-sm border px-1.5',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)
const FILLED_CHIP = cn(
  'border-border-strong bg-bg-sunken active:opacity-90',
  Platform.select({ web: 'hover:opacity-90' }),
)
const UNKNOWN_CHIP = cn(
  'border-dashed border-border-strong active:bg-tint-press',
  Platform.select({ web: 'hover:bg-tint-hover' }),
)

function chipName(figure: GenerationWindow): string {
  switch (figure.source) {
    case 'configured':
      return t('settings:providers.models.window.chip.configured', { tokens: figure.tokens })
    case 'detected':
      return t('settings:providers.models.window.chip.detected', { tokens: figure.tokens })
    case 'unknown':
      return t('settings:providers.models.window.chip.unknown')
  }
}

type WindowChipProps = Omit<PressableProps, 'children'> & {
  figure: GenerationWindow
  ref?: Ref<View>
}

/** Rendered `asChild` under the editor's trigger: the slot's ref and press handler land here. */
function WindowChip({ figure, className, ...slotProps }: WindowChipProps): ReactElement {
  const hitSlop = useChipHitSlop()
  const known = figure.source !== 'unknown'
  return (
    <Pressable
      testID="model-window-chip"
      accessibilityRole="button"
      aria-label={chipName(figure)}
      hitSlop={hitSlop}
      className={cn(CHIP_CLASS, known ? FILLED_CHIP : UNKNOWN_CHIP, className)}
      {...slotProps}
    >
      <Text size="xs" className={cn('web:font-mono', known ? 'text-fg-primary' : 'text-fg-muted')}>
        {figure.source === 'unknown'
          ? t('settings:providers.models.window.chip.unknownLabel')
          : windowChipLabel(figure.tokens)}
      </Text>
      {figure.source === 'configured' ? (
        <View
          testID="window-chip-mark"
          aria-hidden
          className="h-1.5 w-1.5 rounded-full bg-accent"
        />
      ) : null}
    </Pressable>
  )
}

/**
 * The window chip and its editor (app-settings.md → Context window). Writes are the caller's and
 * hold the editor open; `failed` shows an inline error, or toasts if the editor already closed,
 * reopened or not.
 */
export function WindowEditor({
  modelId,
  rowWindow,
  onSave,
  onSecondary,
  onOpenChange,
  ref,
}: WindowEditorProps): ReactElement {
  const actionSize = useTier() === 'phone' ? 'md' : 'sm'
  const editor = useRef<RowEditorHandle>(null)
  const running = useRef(false)
  const isOpen = useRef(false)
  // Counts opens: a write acts on the editor only if no close and reopen came between.
  const session = useRef(0)
  const fieldId = useId()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState<WindowWrite | null>(null)
  const [failed, setFailed] = useState(false)

  useImperativeHandle(ref, () => ({
    open: () => editor.current?.open(),
    close: () => editor.current?.close() ?? Promise.resolve(),
    whenGone: () => editor.current?.whenGone() ?? Promise.resolve(),
  }))

  const { configured, detected } = rowWindow
  const tokens = parseWindowInput(draft)
  const invalid = draft.trim() !== '' && tokens === null
  const saveEnabled = windowSaveEnabled(draft, configured)
  const secondary = windowSecondaryAction(configured, detected)
  const invalidReason = t('settings:providers.models.window.invalid')

  // Each open starts from the stored figure, with no error left from the last one.
  const changeOpen = (open: boolean) => {
    isOpen.current = open
    if (open) {
      session.current += 1
      setDraft(configured === undefined ? '' : String(configured))
      setFailed(false)
    }
    onOpenChange?.(open)
  }

  const write = async (kind: WindowWrite, run: () => Promise<WindowWriteOutcome>) => {
    if (running.current) return
    running.current = true
    const started = session.current
    // Chromium blurs a button the moment it disables; the field outlives the write.
    if (Platform.OS === 'web') document.getElementById(fieldId)?.focus()
    setBusy(kind)
    setFailed(false)
    let outcome: WindowWriteOutcome
    try {
      outcome = await run()
    } catch {
      outcome = 'failed'
    }
    running.current = false
    setBusy(null)
    const sameSession = isOpen.current && session.current === started
    if (outcome === 'failed') {
      if (sameSession) setFailed(true)
      else toast.error(t(FAILED_AFTER_CLOSE[kind]))
    } else if (sameSession) void editor.current?.close()
  }

  const save = () => {
    if (tokens === null || !saveEnabled) return
    void write('save', () => onSave(tokens))
  }

  // RN-Web blurs after Enter whatever `submitBehavior` says, dropping focus out of the editor.
  const submitOnWeb = (event: TextInputKeyPressEvent) => {
    if (Platform.OS !== 'web' || event.nativeEvent.key !== 'Enter' || isComposing(event)) return
    event.preventDefault?.()
    save()
  }

  return (
    <RowEditor
      ref={editor}
      title={t('settings:providers.models.window.title', { model: modelId })}
      trigger={<WindowChip figure={generationWindowOf(rowWindow)} />}
      onOpenChange={changeOpen}
      holdOpen={busy !== null}
      actions={
        <>
          {secondary !== null ? (
            <Button
              variant="secondary"
              size={actionSize}
              disabled={busy !== null && busy !== secondary}
              loading={busy === secondary}
              onPress={() => void write(secondary, () => onSecondary(secondary))}
            >
              <Text>{t(SECONDARY_LABEL[secondary])}</Text>
            </Button>
          ) : null}
          <Button
            variant="primary"
            size={actionSize}
            disabled={!saveEnabled || (busy !== null && busy !== 'save')}
            disabledReason={invalid ? invalidReason : undefined}
            loading={busy === 'save'}
            onPress={save}
          >
            <Text>{t('settings:providers.models.window.save')}</Text>
          </Button>
        </>
      }
    >
      <FormRow
        label={t('settings:providers.models.window.inputLabel')}
        stacked
        error={invalid ? invalidReason : undefined}
      >
        <Input
          nativeID={fieldId}
          aria-label={t('settings:providers.models.window.inputLabel')}
          value={draft}
          onChangeText={setDraft}
          placeholder={detected === undefined ? undefined : String(detected)}
          inputMode="numeric"
          keyboardType="number-pad"
          autoCorrect={false}
          aria-invalid={invalid}
          onSubmitEditing={save}
          onKeyPress={submitOnWeb}
          submitBehavior="submit"
          returnKeyType="done"
          // font-mono's stack reaches an Android TextInput as an array and crashes it.
          className="web:font-mono"
        />
      </FormRow>
      <View className="gap-1">
        {detected !== undefined ? (
          <Text size="xs" variant="muted">
            {t('settings:providers.models.window.serverReports', { tokens: detected })}
          </Text>
        ) : null}
        <Text size="xs" variant="secondary">
          {t('settings:providers.models.window.note')}
        </Text>
        {/* Mounted before any write, so a screen reader announces the line when it appears. */}
        <View role="status" aria-live="polite" collapsable={false}>
          {failed ? (
            <Text size="xs" className="text-danger">
              {t('settings:providers.models.window.writeFailed')}
            </Text>
          ) : null}
        </View>
      </View>
    </RowEditor>
  )
}
