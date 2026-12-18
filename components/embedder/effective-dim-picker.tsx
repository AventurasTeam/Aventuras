import { useEffect, useState, type ReactElement } from 'react'
import { Pressable, View } from 'react-native'

import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import {
  PROJECTED_CHAPTERS,
  clampEffectiveDim,
  dimLadder,
  storagePreviewBytes,
  validateCustomDim,
  type CustomDimResult,
  type DisclosureCaps,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export type EffectiveDimPickerProps = {
  /** Narrowed by `disclosureVisible`, which also requires a non-empty ladder. */
  capabilities: DisclosureCaps
  /** The model the dim is for; a change starts the picker afresh, with no draft or pending pick. */
  modelKey: string
  /** null = native; a dim at or above native reads as native, as Finish stores it. */
  value: number | null
  suggestion: number | null
  /** Receives only valid dims (or null); an unparseable custom draft calls nothing. */
  onChange: (dim: number | null) => void
  /**
   * When a typed `Custom…` dim reaches `onChange`: `change` on every valid keystroke, `blur` once
   * the field loses focus (Enter blurs it). Picking `Custom…` hands over a valid draft in both.
   */
  commitCustomOn: 'change' | 'blur'
  /** Whether the `Custom…` draft is unparseable while it is the active choice. */
  onCustomInvalidChange?: (invalid: boolean) => void
  testID?: string
}

function formatStorage(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`
  return `${Math.round(bytes / 1_000_000)} MB`
}

function previewLabel(dim: number): string {
  return t('wizard:memoryCost.storagePreview', {
    size: formatStorage(storagePreviewBytes(dim)),
    chapters: PROJECTED_CHAPTERS,
  })
}

function customErrorText(
  failure: Extract<CustomDimResult, { ok: false }>,
  nativeDim: number,
): string {
  return failure.reason === 'not-below-native'
    ? t('wizard:memoryCost.customErrorTooLarge', { native: nativeDim })
    : t('wizard:memoryCost.customError')
}

type RadioRowProps = {
  label: string
  selected: boolean
  suggested: boolean
  preview?: string
  onSelect: () => void
}

function RadioRow({ label, selected, suggested, preview, onSelect }: RadioRowProps) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      // RN-Web drops accessibilityState from the DOM; aria-checked is what web reads.
      aria-checked={selected}
      onPress={onSelect}
      className="flex-row items-center gap-3 py-row-y-sm"
    >
      <View
        className={cn(
          'h-4 w-4 items-center justify-center rounded-full border',
          selected ? 'border-accent' : 'border-border-strong',
        )}
      >
        {selected ? <View className="h-2 w-2 rounded-full bg-accent" /> : null}
      </View>
      <Text className="flex-1 text-sm text-fg-primary">{label}</Text>
      {preview != null ? (
        <Text size="xs" variant="muted">
          {preview}
        </Text>
      ) : null}
      {suggested ? (
        <Text size="xs" className="text-accent">
          {t('wizard:memoryCost.suggested')}
        </Text>
      ) : null}
    </Pressable>
  )
}

export function EffectiveDimPicker({
  capabilities,
  modelKey,
  value: hostValue,
  suggestion,
  onChange,
  commitCustomOn,
  onCustomInvalidChange,
  testID,
}: EffectiveDimPickerProps): ReactElement {
  const ladder = dimLadder(capabilities)
  const nativeDim = capabilities.embeddingDim
  const value = clampEffectiveDim(hostValue, nativeDim)
  const isOffLadder = (dim: number | null): dim is number => dim != null && !ladder.includes(dim)

  const [customOpen, setCustomOpen] = useState(false)
  const [customRaw, setCustomRaw] = useState(() => (isOffLadder(value) ? String(value) : ''))
  // Picks handed to onChange whose `value` hasn't come back yet: a host may write asynchronously.
  const [pending, setPending] = useState<readonly (number | null)[]>([])
  const intended = pending.length > 0 ? pending[pending.length - 1] : value
  // What the last pick replaced, under which capabilities, and whether a draft was typed since: a
  // failed write falling back to it keeps that newer draft; a model change resets as any host change.
  const [fallback, setFallback] = useState<{
    to: number | null
    caps: string
    typed: boolean
  } | null>(null)
  // Synced during render, as NumberInput does.
  const [syncedValue, setSyncedValue] = useState(value)
  const [syncedModelKey, setSyncedModelKey] = useState(modelKey)
  // A new model takes the host's value as it stands: picks queued for the old one never land.
  const modelChanged = modelKey !== syncedModelKey
  if (modelChanged) {
    setSyncedModelKey(modelKey)
    setSyncedValue(value)
    setPending([])
    setFallback(null)
    setCustomOpen(false)
    setCustomRaw(isOffLadder(value) ? String(value) : '')
  }
  // A capabilities change can put the retained dim off the ladder: the field shows it, unless
  // Custom… is open with a draft typed. Ahead of the value sync, so a host reset there wins.
  const ladderKey = ladder.join(',')
  const capsKey = `${ladderKey}|${nativeDim}`
  const [syncedLadderKey, setSyncedLadderKey] = useState(ladderKey)
  if (ladderKey !== syncedLadderKey) {
    setSyncedLadderKey(ladderKey)
    if (!modelChanged && isOffLadder(intended) && (!customOpen || customRaw === '')) {
      setCustomRaw(String(intended))
    }
  }
  // A `value` that isn't a pending pick landing came from the host (a pre-selection, a reset), so
  // the draft follows it instead of going stale.
  if (!modelChanged && value !== syncedValue) {
    setSyncedValue(value)
    const landed = pending.indexOf(value)
    if (landed >= 0) {
      setPending(pending.slice(landed + 1))
    } else if (
      fallback !== null &&
      fallback.typed &&
      fallback.caps === capsKey &&
      value === fallback.to
    ) {
      setPending([])
      setFallback(null)
    } else {
      setPending([])
      setFallback(null)
      setCustomOpen(false)
      setCustomRaw(isOffLadder(value) ? String(value) : '')
    }
  }

  const customActive = customOpen || isOffLadder(value)
  const draft = validateCustomDim(customRaw, nativeDim)
  const customInvalid = customActive && !draft.ok

  useEffect(() => {
    onCustomInvalidChange?.(customInvalid)
  }, [customInvalid, onCustomInvalidChange])
  useEffect(() => () => onCustomInvalidChange?.(false), [onCustomInvalidChange])

  const emit = (dim: number | null) => {
    if (dim === intended) return
    setFallback({ to: intended, caps: capsKey, typed: false })
    setPending((prev) => [...prev, dim])
    onChange(dim)
  }

  const selectDim = (dim: number | null) => {
    setCustomOpen(false)
    emit(dim)
  }

  const applyDraft = (raw: string) => {
    const result = validateCustomDim(raw, nativeDim)
    if (result.ok) emit(result.dim)
  }

  const openCustom = () => {
    setCustomOpen(true)
    applyDraft(customRaw)
  }

  const onCustomChange = (raw: string) => {
    setCustomRaw(raw)
    if (fallback !== null && !fallback.typed) setFallback({ ...fallback, typed: true })
    if (commitCustomOn === 'change') applyDraft(raw)
  }

  const onCustomBlur = () => {
    if (commitCustomOn === 'blur') applyDraft(customRaw)
  }

  const customError = customInvalid ? customErrorText(draft, nativeDim) : null

  return (
    <View testID={testID} className="gap-3">
      <View accessibilityRole="radiogroup" aria-label={t('wizard:memoryCost.effectiveDimLabel')}>
        {ladder.map((dim) => (
          <RadioRow
            key={dim}
            label={t('wizard:memoryCost.dimOption', { dim })}
            selected={!customActive && value === dim}
            suggested={suggestion === dim}
            preview={previewLabel(dim)}
            onSelect={() => selectDim(dim)}
          />
        ))}
        <RadioRow
          label={t('wizard:memoryCost.nativeOption', { dim: nativeDim })}
          selected={!customActive && value == null}
          suggested={suggestion == null}
          preview={previewLabel(nativeDim)}
          onSelect={() => selectDim(null)}
        />
        <RadioRow
          label={t('wizard:memoryCost.customOption')}
          selected={customActive}
          suggested={false}
          preview={customActive && draft.ok ? previewLabel(draft.dim) : undefined}
          onSelect={openCustom}
        />
      </View>

      {customActive ? (
        <View className="gap-1">
          <Input
            testID="memory-cost-custom"
            value={customRaw}
            onChangeText={onCustomChange}
            onFocus={() => setCustomOpen(true)}
            onBlur={onCustomBlur}
            keyboardType="number-pad"
            placeholder={t('wizard:memoryCost.customPlaceholder')}
            aria-label={t('wizard:memoryCost.customOption')}
            aria-invalid={customError != null}
          />
          {customError != null ? (
            <Text size="xs" className="text-danger">
              {customError}
            </Text>
          ) : null}
          <Text size="xs" variant="muted">
            {t('wizard:memoryCost.customCaveat')}
          </Text>
        </View>
      ) : null}
    </View>
  )
}
