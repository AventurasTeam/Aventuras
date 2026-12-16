import { X } from 'lucide-react-native'
import { useRef, type ReactElement, type ReactNode, type Ref } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { useChipHitSlop, useIconActionHitSlop } from '@/components/ui/hit-slop'
import { IconAction } from '@/components/ui/icon-action'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { CapabilityOverrideChange } from '@/lib/actions'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import {
  BADGE_GLYPH,
  badgeVisual,
  nextBadgeChange,
  TEXT_BADGES,
  type BadgeCapability,
  type BadgeVisual,
} from './capability-badge'
import type { ModelRowData } from './model-sections'
import type { RowEditorHandle } from './row-editor'
import type { RowWindow, WindowSecondaryAction } from './window-chip'
import { WindowEditor, type WindowWriteOutcome } from './window-editor'

type ModelRowShared = {
  row: ModelRowData
  onToggleFavorite: () => Promise<void>
  /** Draws `×`; the section passes it for custom rows and no other (R23). */
  onRemove?: () => Promise<void>
}

type TextModelRowProps = ModelRowShared & {
  section: 'text'
  rowWindow: RowWindow
  onBadgeChange: (change: CapabilityOverrideChange) => Promise<void>
  onSaveWindow: (tokens: number) => Promise<WindowWriteOutcome>
  onWindowSecondary: (action: WindowSecondaryAction) => Promise<WindowWriteOutcome>
  editorRef?: Ref<RowEditorHandle>
  onEditorOpenChange?: (open: boolean) => void
  embeddingSlot?: never
}

type EmbeddingModelRowProps = ModelRowShared & {
  section: 'embedding'
  /** After the id: the Matryoshka badge and input-window chip (M7). */
  embeddingSlot?: ReactNode
  rowWindow?: never
  onBadgeChange?: never
  onSaveWindow?: never
  onWindowSecondary?: never
  editorRef?: never
  onEditorOpenChange?: never
}

export type ModelRowProps = TextModelRowProps | EmbeddingModelRowProps

/** Drops a press while the last one's write runs, so the next press reads the store it left. */
function useOneAtATime(): (run: () => Promise<void>) => void {
  const running = useRef(false)
  return (run) => {
    if (running.current) return
    running.current = true
    void run().finally(() => {
      running.current = false
    })
  }
}

const BADGE_CLASS = cn(
  'h-control-xs w-control-xs items-center justify-center rounded-sm border',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)
const FILLED = cn(
  'border-border-strong bg-bg-sunken active:opacity-90',
  Platform.select({ web: 'hover:opacity-90' }),
)
const OUTLINE = cn(
  'border-border active:bg-tint-press',
  Platform.select({ web: 'hover:bg-tint-hover' }),
)

const BADGE_SURFACE: Readonly<Record<BadgeVisual, string>> = {
  'detected-on': FILLED,
  'user-on': FILLED,
  off: OUTLINE,
  'user-off': OUTLINE,
  unknown: cn(OUTLINE, 'border-dashed border-border-strong'),
}

const GLYPH_TONE: Readonly<Record<BadgeVisual, string>> = {
  'detected-on': '',
  'user-on': '',
  off: 'opacity-40',
  'user-off': 'opacity-40',
  unknown: 'opacity-60',
}

function CapabilityBadge({
  capability,
  detected,
  override,
  onChange,
}: {
  capability: BadgeCapability
  detected: boolean | undefined
  override: boolean | undefined
  onChange: (change: CapabilityOverrideChange) => Promise<void>
}) {
  const hitSlop = useChipHitSlop()
  const once = useOneAtATime()
  const visual = badgeVisual(capability, detected, override)
  const name = t(`settings:providers.models.badgeState.${visual}`, {
    capability: t(`settings:providers.models.badges.${capability}`),
  })
  return (
    <ReasonTooltip reason={name}>
      <Pressable
        testID={`model-badge-${capability}`}
        accessibilityRole="button"
        aria-label={name}
        hitSlop={hitSlop}
        onPress={() => once(() => onChange(nextBadgeChange(capability, detected, override)))}
        className={cn(BADGE_CLASS, BADGE_SURFACE[visual])}
      >
        <Text size="sm" className={GLYPH_TONE[visual]}>
          {BADGE_GLYPH[capability]}
        </Text>
        {override !== undefined ? (
          <View
            testID="badge-mark"
            aria-hidden
            className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-accent"
          />
        ) : null}
      </Pressable>
    </ReasonTooltip>
  )
}

function FavoriteStar({
  modelId,
  favorite,
  onPress,
}: {
  modelId: string
  favorite: boolean
  onPress: () => void
}) {
  const hitSlop = useIconActionHitSlop('sm')
  return (
    <Pressable
      accessibilityRole="button"
      aria-label={t(
        favorite
          ? 'settings:providers.models.row.unfavorite'
          : 'settings:providers.models.row.favorite',
        { model: modelId },
      )}
      hitSlop={hitSlop}
      onPress={onPress}
      className={cn(
        'h-icon-action-sm w-icon-action-sm shrink-0 items-center justify-center rounded-sm active:bg-tint-press',
        Platform.select({
          web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
      )}
    >
      <Text size="base" className={favorite ? 'text-accent' : 'text-fg-muted'}>
        {favorite ? '★' : '☆'}
      </Text>
    </Pressable>
  )
}

/**
 * One model on a provider card (app-settings.md → Provider list); writes are the caller's. The id
 * truncates first, keeping every control reachable on a narrow phone.
 */
export function ModelRow({
  row,
  section,
  rowWindow,
  onToggleFavorite,
  onBadgeChange,
  onSaveWindow,
  onWindowSecondary,
  onRemove,
  embeddingSlot,
  editorRef,
  onEditorOpenChange,
}: ModelRowProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const favoriteOnce = useOneAtATime()
  const removeOnce = useOneAtATime()
  return (
    <View
      testID={`model-row-${section}-${row.id}`}
      className={cn('flex-row items-center gap-2', isPhone ? 'min-h-touch' : 'min-h-control-md')}
    >
      <FavoriteStar
        modelId={row.id}
        favorite={row.favorite}
        onPress={() => favoriteOnce(onToggleFavorite)}
      />
      <Text size="sm" numberOfLines={1} className="min-w-0 flex-1 web:font-mono">
        {row.id}
      </Text>
      {section === 'text' ? (
        // The row's full height: Android clips a child's hitSlop to its parent's bounds.
        <View className="shrink-0 flex-row items-center gap-2 self-stretch">
          {TEXT_BADGES.map((capability) => (
            <CapabilityBadge
              key={capability}
              capability={capability}
              detected={row.detected?.[capability]}
              override={row.override?.[capability]}
              onChange={onBadgeChange}
            />
          ))}
        </View>
      ) : null}
      {section === 'text' ? (
        <WindowEditor
          ref={editorRef}
          modelId={row.id}
          rowWindow={rowWindow}
          onSave={onSaveWindow}
          onSecondary={onWindowSecondary}
          onOpenChange={onEditorOpenChange}
        />
      ) : null}
      {section === 'embedding' && embeddingSlot !== undefined ? (
        <View className="shrink-0 flex-row items-center gap-2 self-stretch">{embeddingSlot}</View>
      ) : null}
      {onRemove !== undefined ? (
        // hit-slop.ts: its 10 side slop and the chip's 4 need 14 dp, which native's 14 px rem makes
        // gap-2 plus ml-2.
        <IconAction
          icon={X}
          size="sm"
          className="ml-2"
          label={t('settings:providers.models.row.remove', { model: row.id })}
          onPress={() => removeOnce(onRemove)}
        />
      ) : null}
    </View>
  )
}
