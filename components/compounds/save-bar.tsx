import { AlertTriangle } from 'lucide-react-native'
import { useCallback, useMemo } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { useTapTooltipTrigger } from '@/components/compounds/truncated-text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useGlobalHotkey } from '@/hooks/use-global-hotkey'
import { t } from '@/lib/i18n'
import { blockingOverlaysStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

export function matchesSaveShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')
}

type SaveBarProps = {
  /**
   * Field labels in user-recognizable copy — comma-separated in
   * the dirty-note. e.g. `['description', 'visual.hair', 'traits']`.
   * Empty array hides the field listing but still shows the count.
   */
  dirtyFields: readonly string[]
  /**
   * Total dirty change count. Defaults to `dirtyFields.length`.
   * Override when a single field accumulates multiple distinct
   * changes that should count individually.
   */
  dirtyCount?: number
  /**
   * Optional informational note. Renders as a `⚠` icon after the
   * field list: a web hover tooltip, and a tap or click opens the text in a popover.
   */
  notice?: string
  onSave: () => void
  onDiscard: () => void
  /**
   * Saving in flight — disables both actions and suppresses the
   * keyboard shortcut.
   */
  saving?: boolean
  /**
   * A section's draft cannot be written. Disables Save and the keyboard
   * shortcut; Discard stays live so the session is never a dead end. Pair with
   * `notice` to say why. Gates the handler body, not hotkey registration, so
   * Ctrl-S stays claimed instead of reaching the browser's own save dialog. An open
   * blocking overlay gates the shortcut the same way.
   */
  saveDisabled?: boolean
  /** Explains a disabled Save action through accessibility hint and web tooltip. */
  saveDisabledReason?: string
  /**
   * The host screen's focus state. A pushed-under expo-router screen stays
   * mounted, so leaving this unset lets its Cmd-S fire from behind whatever
   * screen is on top. Defaults to `true` for hosts that never push.
   */
  enabled?: boolean
  className?: string
}

export function SaveBar({
  dirtyFields,
  dirtyCount,
  notice,
  onSave,
  onDiscard,
  saving = false,
  saveDisabled = false,
  saveDisabledReason,
  enabled = true,
  className,
}: SaveBarProps) {
  const count = dirtyCount ?? dirtyFields.length
  const fieldList = dirtyFields.length > 0 ? dirtyFields.join(', ') : null

  const handleSaveShortcut = useCallback(() => {
    // A blocking overlay owns the key; the unsaved-changes guard answers it itself.
    if (!saving && !saveDisabled && !blockingOverlaysStore.isBlocked()) onSave()
  }, [onSave, saving, saveDisabled])
  useGlobalHotkey(matchesSaveShortcut, handleSaveShortcut, {
    capture: true,
    stopPropagation: true,
    enabled,
  })

  const shortcutHint = useMemo(() => {
    if (Platform.OS !== 'web') return null
    const isMac =
      typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent ?? '')
    return isMac ? '⌘S' : 'Ctrl+S'
  }, [])

  return (
    <View
      testID="save-bar"
      className={cn(
        'relative flex-row items-center justify-between gap-3 border-t border-border px-row-x-md py-row-y-sm',
        className,
      )}
    >
      <View
        className="absolute inset-0 bg-warning opacity-[.12]"
        aria-hidden
        style={POINTER_EVENTS_NONE}
      />

      <View className="min-w-0 shrink flex-row items-center gap-2">
        {/* Scoped to the message: role="status" implies aria-atomic, so a region
            spanning the bar would re-announce every button label per keystroke. Android
            flattens a layout-only View, region and all
            (lessons-learned/android-flattens-live-regions.md). */}
        <View
          role="status"
          aria-live="polite"
          collapsable={false}
          className="min-w-0 shrink flex-row items-center gap-2"
        >
          <View className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
          <Text size="xs" numberOfLines={1} className="shrink">
            <Text size="xs" className="font-semibold text-fg-primary">
              {t('saveBar.unsavedChanges', { count })}
            </Text>
            {fieldList != null ? (
              <Text size="xs" variant="secondary">
                {' — '}
                {fieldList}
              </Text>
            ) : null}
          </Text>
        </View>
        {notice != null ? <Notice notice={notice} /> : null}
      </View>

      <View className="shrink-0 flex-row items-center gap-2">
        <Button variant="secondary" size="sm" onPress={onDiscard} disabled={saving}>
          <Text>{t('saveBar.discard')}</Text>
        </Button>
        <Button
          variant="primary"
          size="sm"
          onPress={onSave}
          disabled={saving || saveDisabled}
          disabledReason={saveDisabled ? saveDisabledReason : undefined}
        >
          <Text>
            {t('saveBar.save')}
            {shortcutHint != null ? ` ${shortcutHint}` : ''}
          </Text>
        </Button>
      </View>
    </View>
  )
}

export type { SaveBarProps }

// touch.md → Tap-to-tooltip: a hover tooltip never reaches a phone, so a tap opens the note.
function Notice({ notice }: { notice: string }) {
  const { trigger, onOpenChange } = useTapTooltipTrigger()
  return (
    <Popover onOpenChange={onOpenChange} ariaLabel={t('saveBar.note')}>
      <ReasonTooltip reason={notice}>
        <PopoverTrigger ref={trigger} asChild>
          {/* 16px glyph + 2·14 slop = the 44px phone floor. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={notice}
            hitSlop={14}
            className={cn(
              'rounded-sm',
              Platform.select({
                web: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
              }),
            )}
          >
            <Icon as={AlertTriangle} size="sm" className="text-warning" />
          </Pressable>
        </PopoverTrigger>
      </ReasonTooltip>
      <PopoverContent side="top" align="start" className="w-auto max-w-72 px-3 py-2">
        <Text size="sm">{notice}</Text>
      </PopoverContent>
    </Popover>
  )
}
