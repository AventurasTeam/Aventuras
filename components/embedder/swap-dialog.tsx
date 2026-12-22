import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, View } from 'react-native'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { embeddingTargetKey, type EmbeddingTarget } from '@/lib/db'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { ProbeFailureText, type ProbeFailure } from './probe-failure-text'

/**
 * The whole target travels with the candidate and comes back out whole: a bare
 * model id would force the host to re-resolve which embedder was meant, and that
 * lookup cannot succeed when one id names both a local and a provider copy.
 */
type SwapCandidate = {
  target: EmbeddingTarget
  /** Model display name. */
  label: string
  /** Where this copy is served from — what tells two same-id rows apart. */
  sourceLabel: string
  isCurrent: boolean
}

/** The installed local models' listing, which the local candidates come from. */
export type SwapLocalModels = 'ready' | 'loading' | 'failed'

export type SwapTargetProbe =
  | { status: 'probing' }
  | { status: 'ready' }
  | { status: 'failed'; failure: ProbeFailure }

type SwapDialogProps = {
  open: boolean
  candidates: readonly SwapCandidate[]
  /** Loading or failed: `candidates` holds no local rows, and the pick list says why. */
  localModels: SwapLocalModels
  /**
   * Opens on the options pane for this candidate; ignored until a non-current one matches,
   * and dropped once the user picks a row.
   */
  initialTargetKey?: string
  onReindex: (target: EmbeddingTarget) => void
  onTargetSelected?: (target: EmbeddingTarget) => void
  onKeep: () => void
  onRelabel: (target: EmbeddingTarget) => void
  onDismiss: () => void
  disabled?: boolean
  disabledReason?: string
  /** By embeddingTargetKey; a provider target with no entry reads as probing. */
  targetProbes: ReadonlyMap<string, SwapTargetProbe>
}

type Stage = 'pick' | 'options'

export const SWAP_TARGET_PROBING: SwapTargetProbe = { status: 'probing' }

function probeOf(
  target: EmbeddingTarget,
  probes: ReadonlyMap<string, SwapTargetProbe>,
): SwapTargetProbe | null {
  if (target.backend !== 'provider') return null
  return probes.get(embeddingTargetKey(target)) ?? SWAP_TARGET_PROBING
}

export function SwapDialog({
  open,
  candidates,
  localModels,
  initialTargetKey,
  onReindex,
  onTargetSelected,
  onKeep,
  onRelabel,
  onDismiss,
  disabled = false,
  disabledReason,
  targetProbes,
}: SwapDialogProps) {
  const [stage, setStage] = useState<Stage>('pick')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  // One pre-seat per open, retried until its target lands (candidates can arrive late).
  // Armed by the seat or by the user's own pick, so a later refresh overrides neither.
  const seatedRef = useRef(false)

  // Reopening must not resurrect a selection from a prior pass at the
  // dialog — the caller may reuse one `open` state across candidates.
  useEffect(() => {
    if (open) {
      // Cleared with the reset, not on close: a re-run mount effect must be free to re-seat.
      seatedRef.current = false
      setStage('pick')
      setSelectedKey(null)
    }
  }, [open])

  useEffect(() => {
    if (!open || seatedRef.current || initialTargetKey == null) return
    const initial = candidates.find(
      (candidate) =>
        embeddingTargetKey(candidate.target) === initialTargetKey && !candidate.isCurrent,
    )
    if (initial == null) return
    seatedRef.current = true
    setSelectedKey(initialTargetKey)
    setStage('options')
    onTargetSelected?.(initial.target)
  }, [open, initialTargetKey, candidates, onTargetSelected])

  function handleOpenChange(next: boolean) {
    if (!next) onDismiss()
  }

  const selected = candidates.find((c) => embeddingTargetKey(c.target) === selectedKey) ?? null
  const selectTarget = (key: string) => {
    seatedRef.current = true
    setSelectedKey(key)
    const candidate = candidates.find((item) => embeddingTargetKey(item.target) === key)
    if (candidate != null) onTargetSelected?.(candidate.target)
  }

  const showOptions = stage === 'options' && selected != null

  // Body and actions are siblings, never wrapped together: AlertDialogContent pins
  // the footer only among its own direct children, and a stage pane returning both
  // would hide it (alert-dialog.md -> Rich content via composition).
  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        {showOptions && selected != null ? (
          <OptionsPane
            target={selected}
            probe={probeOf(selected.target, targetProbes)}
            onReindex={() => onReindex(selected.target)}
            onKeep={onKeep}
            onRelabel={() => onRelabel(selected.target)}
            disabled={disabled}
            disabledReason={disabledReason}
          />
        ) : (
          <PickPane
            candidates={candidates}
            localModels={localModels}
            selectedKey={selectedKey}
            onSelect={selectTarget}
            disabled={disabled}
            disabledReason={disabledReason}
          />
        )}
        <AlertDialogFooter>
          {showOptions ? (
            <Button variant="ghost" onPress={() => setStage('pick')}>
              <Text>{t('storySettings:swap.back')}</Text>
            </Button>
          ) : null}
          <AlertDialogCancel asChild>
            <Button variant="secondary">
              <Text>{t('storySettings:swap.cancel')}</Text>
            </Button>
          </AlertDialogCancel>
          {showOptions ? null : (
            <Button
              variant="primary"
              onPress={() => setStage('options')}
              disabled={disabled || selectedKey == null}
              disabledReason={disabled ? disabledReason : undefined}
            >
              <Text>{t('storySettings:swap.next')}</Text>
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

type PickPaneProps = {
  candidates: readonly SwapCandidate[]
  localModels: SwapLocalModels
  selectedKey: string | null
  onSelect: (key: string) => void
  disabled: boolean
  disabledReason?: string
}

function PickPane({
  candidates,
  localModels,
  selectedKey,
  onSelect,
  disabled,
  disabledReason,
}: PickPaneProps) {
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{t('storySettings:swap.title')}</AlertDialogTitle>
        <AlertDialogDescription>{t('storySettings:swap.pickBody')}</AlertDialogDescription>
      </AlertDialogHeader>

      <View role="radiogroup" className="gap-2">
        {candidates.map((candidate) => {
          const key = embeddingTargetKey(candidate.target)
          return (
            <CandidateRow
              key={key}
              candidate={candidate}
              selected={key === selectedKey}
              onPress={() => onSelect(key)}
              blocked={disabled}
              disabledReason={disabledReason}
            />
          )
        })}
      </View>
      {localModels === 'ready' ? null : (
        <Text testID="swap-local-models" size="sm" variant="muted">
          {localModels === 'loading'
            ? t('storySettings:swap.localModelsLoading')
            : t('storySettings:swap.localModelsFailed')}
        </Text>
      )}
    </>
  )
}

type CandidateRowProps = {
  candidate: SwapCandidate
  selected: boolean
  onPress: () => void
  blocked: boolean
  disabledReason?: string
}

function CandidateRow({
  candidate,
  selected,
  onPress,
  blocked,
  disabledReason,
}: CandidateRowProps) {
  const disabled = blocked || candidate.isCurrent
  return (
    <ReasonTooltip reason={blocked ? disabledReason : undefined}>
      <Pressable
        testID={`swap-candidate-${embeddingTargetKey(candidate.target)}`}
        role="radio"
        accessibilityRole="radio"
        aria-checked={selected}
        accessibilityState={{ selected, disabled }}
        accessibilityHint={blocked ? disabledReason : undefined}
        disabled={disabled}
        onPress={disabled ? undefined : onPress}
        className={cn(
          'flex-row items-center gap-3 rounded-md border bg-bg-base px-row-x-md py-row-y-md',
          selected ? 'border-accent' : 'border-border',
          !disabled && 'active:bg-tint-press',
          Platform.select({
            web: cn(
              !disabled && !selected && 'hover:bg-tint-hover',
              'outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring',
            ),
          }),
          disabled && 'opacity-50',
        )}
      >
        <View
          className={cn(
            'size-4 items-center justify-center rounded-full border-2',
            selected ? 'border-accent bg-accent' : 'border-border-strong bg-bg-base',
          )}
        >
          {selected ? <View className="size-1.5 rounded-full bg-accent-fg" /> : null}
        </View>
        <View className="flex-1 gap-0.5">
          <Text size="sm" className="font-medium">
            {candidate.label}
          </Text>
          {/* Load-bearing, not decoration: two rows can share a model id, and this
              is the only thing distinguishing which embedder they mean. */}
          <Text size="xs" variant="muted">
            {candidate.sourceLabel}
          </Text>
        </View>
        {candidate.isCurrent ? (
          <Text size="xs" variant="muted">
            {t('storySettings:swap.current')}
          </Text>
        ) : null}
      </Pressable>
    </ReasonTooltip>
  )
}

type OptionsPaneProps = {
  target: SwapCandidate
  /** Null for a local target, which is never probed. */
  probe: SwapTargetProbe | null
  onReindex: () => void
  onKeep: () => void
  onRelabel: () => void
  disabled: boolean
  disabledReason?: string
}

function OptionsPane({
  target,
  probe,
  onReindex,
  onKeep,
  onRelabel,
  disabled,
  disabledReason,
}: OptionsPaneProps) {
  // Keep lands nothing, so only the two actions that commit the target wait on its probe.
  const gated = probe !== null && probe.status !== 'ready'
  const commitDisabled = disabled || gated
  const probing = probe !== null && probe.status === 'probing'
  const failed = probe !== null && probe.status === 'failed'
  const commitReason = disabled
    ? disabledReason
    : probing
      ? t('storySettings:swap.probing')
      : failed
        ? t('storySettings:swap.probeFailed')
        : undefined
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {t('storySettings:swap.optionsTitle', { model: target.label })}
        </AlertDialogTitle>
        <AlertDialogDescription>{t('storySettings:swap.optionsBody')}</AlertDialogDescription>
      </AlertDialogHeader>

      <View className="gap-3">
        {probing ? (
          <Text size="sm" variant="muted">
            {t('storySettings:swap.probing')}
          </Text>
        ) : null}
        {failed ? <ProbeFailureText failure={probe.failure} /> : null}

        <View className="gap-1">
          <Button
            testID="swap-reindex"
            variant="primary"
            className="w-full"
            disabled={commitDisabled}
            disabledReason={commitReason}
            onPress={onReindex}
          >
            <Text>{t('storySettings:swap.reindex')}</Text>
          </Button>
          <Text size="xs" variant="muted" className="px-1">
            {t('storySettings:swap.reindexHint')}
          </Text>
        </View>

        <View className="gap-1">
          <Button testID="swap-keep" variant="secondary" className="w-full" onPress={onKeep}>
            <Text>{t('storySettings:swap.keep')}</Text>
          </Button>
          <Text size="xs" variant="muted" className="px-1">
            {t('storySettings:swap.keepHint')}
          </Text>
        </View>

        <View className="gap-1">
          <Button
            testID="swap-relabel"
            variant="secondary"
            className="w-full"
            disabled={commitDisabled}
            disabledReason={commitReason}
            onPress={onRelabel}
          >
            <Text>{t('storySettings:swap.relabel')}</Text>
          </Button>
          <Text size="xs" variant="muted" className="px-1">
            {t('storySettings:swap.relabelHint')}
          </Text>
          <Text size="xs" variant="muted" className="px-1">
            {t('storySettings:swap.relabelDisclaimer')}
          </Text>
        </View>
      </View>
    </>
  )
}

export type { SwapCandidate, SwapDialogProps }
