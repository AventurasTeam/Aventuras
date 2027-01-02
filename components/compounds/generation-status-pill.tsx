import { useRef, type ComponentRef } from 'react'
import { Platform, useWindowDimensions } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { Tag, TAG_HIT_SLOP, type TagTone } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import type { ThemeColorSlots } from '@/lib/themes'
import { cn } from '@/lib/utils'

type GenerationPhase =
  | 'reasoning'
  | 'recalling-memory'
  | 'generating-narrative'
  | 'classifying'
  | 'updating-memory'
  | 'closing-chapter'
  | 'regenerating-summary'
  | 'refreshing-suggestions'

// `blocking`: the user waits, so it owns the cancel and outranks an error; a background
// phase yields, as the error may await the user. None in v1: the pass holds the gate too.
const PHASE_APPEARANCE: Record<
  GenerationPhase,
  { blocking: boolean; tone: TagTone; spinnerSlot: keyof ThemeColorSlots }
> = {
  reasoning: { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  'recalling-memory': { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  'generating-narrative': { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  classifying: { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  'updating-memory': { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  'closing-chapter': { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  'regenerating-summary': { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
  'refreshing-suggestions': { blocking: true, tone: 'accent', spinnerSlot: '--accent-fg' },
}

// `memory-incomplete` names the observable state, not a cause: the pill fires
// off a non-zero stale-row count, which an available embedder can produce too
// (a crash-recovered same-model cancel re-flags the whole story).
//
// `swap-paused` is a separate code rather than more of the same, because staging
// CLEARS embedding_stale as it goes: a half-finished swap drives the stale count
// toward zero, so the story most in need of a signal is the one least likely to
// raise one. Its cause is the marker, and its remedy is a decision, not waiting.
type ErrorState = { code: 'memory-incomplete'; pendingRows: number } | { code: 'swap-paused' }

type GenerationStatusPillProps = {
  activePhase?: GenerationPhase
  /** `updating-memory` or `closing-chapter` as Send's owed work, before the turn; else ignored. */
  beforeTurn?: boolean
  error?: ErrorState
  // Absent, the tag renders bare with no popover: omit it while the run can't be cancelled.
  onCancel?: () => void
  onErrorTap: (code: ErrorState['code']) => void
}

function phaseCopy(phase: GenerationPhase, beforeTurn: boolean): string {
  switch (phase) {
    case 'reasoning':
      return t('chrome.generationStatusPill.phase.reasoning')
    case 'recalling-memory':
      return t('chrome.generationStatusPill.phase.recallingMemory')
    case 'generating-narrative':
      return t('chrome.generationStatusPill.phase.generatingNarrative')
    case 'classifying':
      return t('chrome.generationStatusPill.phase.classifying')
    case 'updating-memory':
      return beforeTurn
        ? t('chrome.generationStatusPill.phase.updatingMemoryBeforeTurn')
        : t('chrome.generationStatusPill.phase.updatingMemory')
    case 'closing-chapter':
      return beforeTurn
        ? t('chrome.generationStatusPill.phase.closingChapterBeforeTurn')
        : t('chrome.generationStatusPill.phase.closingChapter')
    case 'regenerating-summary':
      return t('chrome.generationStatusPill.phase.regeneratingSummary')
    case 'refreshing-suggestions':
      return t('chrome.generationStatusPill.phase.refreshingSuggestions')
  }
}

// Under it an error's sentence (~250 px) leaves the reader's title and chips no room beside it.
const ERROR_SENTENCE_MIN_WIDTH = 800

// `short` is the label under `ERROR_SENTENCE_MIN_WIDTH`.
function errorCopy(error: ErrorState): { full: string; short: string } {
  switch (error.code) {
    case 'memory-incomplete':
      return {
        full: t('chrome.generationStatusPill.error.memoryIncomplete', { count: error.pendingRows }),
        short: t('chrome.generationStatusPill.error.memoryIncompleteShort'),
      }
    case 'swap-paused':
      return {
        full: t('chrome.generationStatusPill.error.swapPaused'),
        short: t('chrome.generationStatusPill.error.swapPausedShort'),
      }
  }
}

// Exhaustive switch rather than a default-carrying ternary: a new phase must
// fail the build here instead of silently inheriting "Cancel generation".
function cancelCopy(phase: GenerationPhase): string {
  switch (phase) {
    case 'reasoning':
    case 'recalling-memory':
    case 'generating-narrative':
    case 'classifying':
      return t('chrome.generationStatusPill.cancelGeneration')
    case 'updating-memory':
      return t('chrome.generationStatusPill.cancelMemoryUpdate')
    case 'closing-chapter':
      return t('chrome.generationStatusPill.cancelChapterClose')
    case 'regenerating-summary':
      return t('chrome.generationStatusPill.cancelSummaryRegen')
    case 'refreshing-suggestions':
      return t('chrome.generationStatusPill.cancelSuggestionRefresh')
  }
}

export function GenerationStatusPill({
  activePhase,
  beforeTurn = false,
  error,
  onCancel,
  onErrorTap,
}: GenerationStatusPillProps) {
  const isPhone = useTier() === 'phone'
  const { width } = useWindowDimensions()
  const triggerRef = useRef<ComponentRef<typeof PopoverTrigger>>(null)

  // Priority: blocking phase > error state > background phase > hidden.
  if (activePhase != null && (PHASE_APPEARANCE[activePhase].blocking || error == null)) {
    const appearance = PHASE_APPEARANCE[activePhase]
    const phase = phaseCopy(activePhase, beforeTurn)
    const tag = (
      <Tag
        tone={appearance.tone}
        leading={
          <Spinner
            size="sm"
            colorSlot={appearance.spinnerSlot}
            // Phone drops the phase text, leaving the spinner as the pill's only name.
            accessibilityLabel={isPhone ? phase : undefined}
          />
        }
      >
        {isPhone ? null : phase}
      </Tag>
    )
    if (onCancel == null) return tag
    return (
      <Popover ariaLabel={phase}>
        <PopoverTrigger
          ref={triggerRef}
          accessibilityLabel={phase}
          hitSlop={TAG_HIT_SLOP}
          className={cn(
            'rounded-full',
            Platform.select({
              web: 'outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
            }),
          )}
        >
          {tag}
        </PopoverTrigger>
        <PopoverContent>
          <Button
            variant="secondary"
            onPress={() => {
              triggerRef.current?.close()
              onCancel()
            }}
          >
            <Text>{cancelCopy(activePhase)}</Text>
          </Button>
        </PopoverContent>
      </Popover>
    )
  }

  if (error != null) {
    const { full, short } = errorCopy(error)
    return (
      <Tag
        tone="warning"
        accessibilityLabel={full}
        className="min-w-0 shrink"
        onPress={() => onErrorTap(error.code)}
      >
        {/* Its own Text, not a string label: one line that ends in an ellipsis as the bar runs out. */}
        <Text size="xs" numberOfLines={1} className="shrink">
          {`${width < ERROR_SENTENCE_MIN_WIDTH ? short : full}${LABEL_SLACK}`}
        </Text>
      </Tag>
    )
  }

  return null
}

export type { ErrorState, GenerationPhase, GenerationStatusPillProps }
