import { BookMarked } from 'lucide-react-native'
import { useEffect, useMemo, useState, type Ref } from 'react'
import { View } from 'react-native'

import { IconAction } from '@/components/ui/icon-action'
import {
  SearchableOverlayList,
  type Row,
  type Section,
  type TriggerProps,
} from '@/components/ui/searchable-overlay-list'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { oneLine } from '@/lib/text'
import { type WizardPreset } from '@/lib/wizard'

export type PresetBrowserProps = {
  presets: readonly WizardPreset[]
  /** Accessible name for the trigger and the overlay heading. */
  ariaLabel: string
  onPick: (preset: WizardPreset) => void
  /** Turning true closes an open list. */
  disabled?: boolean
  disabledReason?: string
}

// Bodies are multi-paragraph, and the row renders them with the paragraph breaks
// collapsed to single spaces — so a phrase the user reads as one line is two lines
// in the source. Match what is rendered, not what is stored.
function normalize(text: string): string {
  return oneLine(text).toLowerCase()
}

function matches(preset: WizardPreset, query: string): boolean {
  const needle = normalize(query)
  if (needle === '') return true
  return (
    preset.displayName.toLowerCase().includes(needle) ||
    preset.tagline.toLowerCase().includes(needle) ||
    // The row renders a clamped promptBody, so a phrase the user can read there
    // has to be findable — otherwise typing it empties the list.
    normalize(preset.promptBody).includes(needle)
  )
}

export function PresetBrowser({
  presets,
  ariaLabel,
  onPick,
  disabled = false,
  disabledReason,
}: PresetBrowserProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const sections = useMemo<Section<WizardPreset>[]>(
    () => [
      {
        id: 'presets',
        rows: presets.filter((p) => matches(p, query)).map((p) => ({ id: p.id, data: p })),
      },
    ],
    [presets, query],
  )

  function renderTrigger(p: TriggerProps) {
    return (
      <IconAction
        ref={p.ref as Ref<View>}
        icon={BookMarked}
        label={ariaLabel}
        onPress={p.onPress}
        disabled={disabled}
        disabledReason={disabledReason}
      />
    )
  }

  function renderRow(row: Row<WizardPreset>) {
    return (
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="font-medium" numberOfLines={1}>
          {row.data.displayName}
        </Text>
        <Text variant="muted" size="sm" numberOfLines={2}>
          {row.data.tagline}
        </Text>
        {/* The clamp is visual only, so without this the row's accessible name —
            it is a role="option" named by its contents — carries the whole body. */}
        <Text variant="muted" size="xs" numberOfLines={1} aria-hidden>
          {row.data.promptBody}
        </Text>
      </View>
    )
  }

  return (
    <SearchableOverlayList<WizardPreset>
      searchPlacement="in-overlay"
      open={open}
      onOpenChange={setOpen}
      ariaLabel={ariaLabel}
      searchPlaceholder={t('wizard:world.presets.search')}
      sections={sections}
      onQueryChange={setQuery}
      renderTrigger={renderTrigger}
      renderRow={renderRow}
      onActivate={(row) => onPick(row.data)}
      // Phone keyboards cover a short sheet the moment search focuses; the
      // substrate's tall detent is the one that shrinks instead of sliding under.
      sheetSize="tall"
      autofocusSearch="web-only"
    />
  )
}
