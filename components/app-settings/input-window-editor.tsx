import { useId, type ReactElement, type Ref } from 'react'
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
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { RowEditor, type RowEditorHandle } from './row-editor'
import { useRowEditorWrite, type RowEditorWriteOutcome } from './use-row-editor-write'
import { parseWindowInput, windowChipLabel, windowSaveEnabled } from './window-chip'

export type InputWindowEditorProps = {
  modelId: string
  /** The user's `capabilityOverrides[modelId].maxInputTokens`; undefined = unset. */
  maxInputTokens: number | undefined
  onWrite: (tokens: number | null) => Promise<RowEditorWriteOutcome>
  editorRef?: Ref<RowEditorHandle>
  onEditorOpenChange?: (open: boolean) => void
}

type InputWindowWrite = 'save' | 'clear'

const CHIP_CLASS = cn(
  'h-control-xs min-w-[44px] flex-row items-center justify-center gap-1 rounded-sm border px-1.5',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)
const SET_CHIP = cn(
  'border-border-strong bg-bg-sunken active:opacity-90',
  Platform.select({ web: 'hover:opacity-90' }),
)
const UNSET_CHIP = cn(
  'border-dashed border-border-strong active:bg-tint-press',
  Platform.select({ web: 'hover:bg-tint-hover' }),
)

type InputWindowChipProps = Omit<PressableProps, 'children'> & {
  tokens: number | undefined
  ref?: Ref<View>
}

/**
 * Rendered `asChild` under the editor's trigger. Unset shows no figure: the assumed window is not
 * the endpoint's answer (retrieval.md → Capability flags — provider-side).
 */
function InputWindowChip({ tokens, className, ...slotProps }: InputWindowChipProps) {
  const hitSlop = useChipHitSlop()
  return (
    <Pressable
      testID="model-input-window-chip"
      accessibilityRole="button"
      aria-label={
        tokens === undefined
          ? t('settings:providers.inputWindow.chipUnset')
          : t('settings:providers.inputWindow.chipSet', { tokens })
      }
      hitSlop={hitSlop}
      className={cn(CHIP_CLASS, tokens === undefined ? UNSET_CHIP : SET_CHIP, className)}
      {...slotProps}
    >
      <Text
        size="xs"
        className={cn('web:font-mono', tokens === undefined ? 'text-fg-muted' : 'text-fg-primary')}
      >
        {tokens === undefined
          ? t('settings:providers.inputWindow.chipUnsetLabel')
          : windowChipLabel(tokens)}
      </Text>
      {tokens !== undefined ? (
        <View
          testID="input-window-chip-mark"
          aria-hidden
          className="h-1.5 w-1.5 rounded-full bg-accent"
        />
      ) : null}
    </Pressable>
  )
}

/**
 * An embedding row's input-window chip and editor (app-settings.md → Context window). Writes are
 * the caller's and hold the editor open; `failed` shows inline, or toasts if it already closed.
 */
export function InputWindowEditor({
  modelId,
  maxInputTokens,
  onWrite,
  editorRef,
  onEditorOpenChange,
}: InputWindowEditorProps): ReactElement {
  const actionSize = useTier() === 'phone' ? 'md' : 'sm'
  const fieldId = useId()
  const writer = useRowEditorWrite<string, InputWindowWrite>({
    stored: maxInputTokens === undefined ? '' : String(maxInputTokens),
    failedAfterClose: () => t('settings:immediate.failed.setInputWindow'),
    keepFocus: () => {
      if (Platform.OS === 'web') document.getElementById(fieldId)?.focus()
    },
    ref: editorRef,
  })
  const { editor, draft, busy, failed } = writer

  const tokens = parseWindowInput(draft)
  const invalid = draft.trim() !== '' && tokens === null
  const saveEnabled = windowSaveEnabled(draft, maxInputTokens)
  const invalidReason = invalid ? t('settings:providers.inputWindow.invalid') : undefined

  const changeOpen = (open: boolean) => {
    writer.changeOpen(open)
    onEditorOpenChange?.(open)
  }

  const write = (kind: InputWindowWrite, value: number | null) =>
    writer.run(kind, () => onWrite(value))

  const save = () => {
    if (tokens === null || !saveEnabled) return
    void write('save', tokens)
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
      title={t('settings:providers.inputWindow.title', { model: modelId })}
      trigger={<InputWindowChip tokens={maxInputTokens} />}
      onOpenChange={changeOpen}
      holdOpen={busy !== null}
      actions={
        <>
          {maxInputTokens !== undefined ? (
            <Button
              variant="secondary"
              size={actionSize}
              disabled={busy === 'save'}
              loading={busy === 'clear'}
              onPress={() => void write('clear', null)}
            >
              <Text>{t('settings:providers.inputWindow.clear')}</Text>
            </Button>
          ) : null}
          <Button
            variant="primary"
            size={actionSize}
            disabled={!saveEnabled || busy === 'clear'}
            disabledReason={invalidReason}
            loading={busy === 'save'}
            onPress={save}
          >
            <Text>{t('settings:providers.inputWindow.save')}</Text>
          </Button>
        </>
      }
    >
      <FormRow label={t('settings:providers.inputWindow.label')} stacked error={invalidReason}>
        <Input
          nativeID={fieldId}
          aria-label={t('settings:providers.inputWindow.label')}
          value={draft}
          onChangeText={(next) => writer.edit(() => next)}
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
        <Text size="xs" variant="secondary">
          {t('settings:providers.inputWindow.note')}
        </Text>
        {/* Mounted before any write, so a screen reader announces the line when it appears. */}
        <View role="status" aria-live="polite" collapsable={false}>
          {failed ? (
            <Text size="xs" className="text-danger">
              {t('settings:providers.inputWindow.writeFailed')}
            </Text>
          ) : null}
        </View>
      </View>
    </RowEditor>
  )
}
