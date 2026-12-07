import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import type { CatalogModelEntry } from '@/lib/embedder'
import { t } from '@/lib/i18n'

function formatModelSize(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`
  return `${Math.round(bytes / 1_000_000)} MB`
}

export type CuratedModelPickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The catalog entries not installed on this device, in catalog order. */
  entries: readonly CatalogModelEntry[]
  /** True while no install may start: the listing isn't ready, or a refresh is pending. */
  getDisabled: boolean
  onGet: (entry: CatalogModelEntry) => void
}

export function CuratedModelPicker({
  open,
  onOpenChange,
  entries,
  getDisabled,
  onGet,
}: CuratedModelPickerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{t('settings:embedding.curatedTitle')}</DialogTitle>
        </DialogHeader>
        {entries.length === 0 ? (
          <Text size="sm" variant="muted">
            {t('settings:embedding.curatedNone')}
          </Text>
        ) : (
          entries.map((entry) => (
            <CatalogCard key={entry.id} entry={entry} getDisabled={getDisabled} onGet={onGet} />
          ))
        )}
      </DialogContent>
    </Dialog>
  )
}

function CatalogCard({
  entry,
  getDisabled,
  onGet,
}: {
  entry: CatalogModelEntry
  getDisabled: boolean
  onGet: (entry: CatalogModelEntry) => void
}) {
  return (
    <View className="flex-row items-center gap-3 rounded-md border border-border bg-bg-raised px-4 py-3">
      <View className="min-w-0 flex-1 gap-1">
        <Text className="font-semibold">{entry.displayName}</Text>
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text size="xs" variant="muted">
            {t('settings:embedding.sizeDim', {
              size: formatModelSize(entry.size_bytes),
              dim: entry.dim,
            })}
          </Text>
          <Text size="xs" variant="muted">
            {t('settings:embedding.inputWindow', { count: entry.maxInputTokens })}
          </Text>
          {entry.tags.map((tag) => (
            <Tag key={tag} tone="soft">
              {tag}
            </Tag>
          ))}
        </View>
        <Text size="sm" variant="muted">
          {entry.shortDescription}
        </Text>
      </View>
      <Button
        size="sm"
        disabled={getDisabled}
        accessibilityLabel={t('settings:embedding.getA11y', { model: entry.displayName })}
        onPress={() => onGet(entry)}
      >
        <Text>{t('settings:embedding.get')}</Text>
      </Button>
    </View>
  )
}
