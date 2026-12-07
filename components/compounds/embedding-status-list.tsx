import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { ProviderInstance, StoryEmbeddingStatusRow } from '@/lib/db'
import {
  resolveStoryEmbedderHealth,
  storyEmbedderModelLabel,
  storyEmbedderReasonText,
  type InstalledModelInfo,
  type StoryEmbedderHealth,
} from '@/lib/embedder'
import { t } from '@/lib/i18n'

export type EmbeddingStatusListProps = {
  /** Every non-draft story from the one-pass read; null until it lands. */
  rows: readonly StoryEmbeddingStatusRow[] | null
  /** The installed listing; null while loading or failed, which holds a local reason back. */
  installed: readonly InstalledModelInfo[] | null
  /** The listing failed: a local story that can't be judged says so instead of waiting forever. */
  installedFailed?: boolean
  /** The latest read failed: shown rows may be stale, and an empty list proves nothing. */
  readFailed?: boolean
  providers: readonly Pick<ProviderInstance, 'id' | 'type' | 'endpoint'>[]
  onOpenStory: (storyId: string) => void
}

type ListedStory = { row: StoryEmbeddingStatusRow; health: StoryEmbedderHealth | null }

// A story with stale rows, or one whose embedder is broken or unreadable with none yet (after a
// Remove its rows stay clean until the next write, while its banner already reads unavailable).
function listedStories(
  rows: readonly StoryEmbeddingStatusRow[],
  installed: EmbeddingStatusListProps['installed'],
  providers: EmbeddingStatusListProps['providers'],
): ListedStory[] {
  const listed: ListedStory[] = []
  for (const row of rows) {
    const health =
      row.settings === null ? null : resolveStoryEmbedderHealth(row.settings, installed, providers)
    if (row.staleTotal > 0 || row.settings === null || health?.kind === 'broken') {
      listed.push({ row, health })
    }
  }
  return listed
}

export function EmbeddingStatusList({
  rows,
  installed,
  installedFailed = false,
  readFailed = false,
  providers,
  onOpenStory,
}: EmbeddingStatusListProps) {
  const listed = rows === null ? null : listedStories(rows, installed, providers)
  return (
    <View className="gap-3">
      <Text className="font-semibold">{t('settings:embedding.status.heading')}</Text>
      {readFailed ? (
        <Text size="sm" variant="muted">
          {t('settings:embedding.status.readFailed')}
        </Text>
      ) : null}
      {listed?.length === 0 && !readFailed ? (
        <Text size="sm" variant="muted">
          {t('settings:embedding.status.empty')}
        </Text>
      ) : null}
      {listed?.map(({ row, health }) => (
        <StatusRow
          key={row.storyId}
          row={row}
          health={health}
          installedFailed={installedFailed}
          onOpenStory={onOpenStory}
        />
      ))}
    </View>
  )
}

function reasonLine(
  row: StoryEmbeddingStatusRow,
  health: StoryEmbedderHealth | null,
  installedFailed: boolean,
): string | null {
  if (row.settings === null) return t('settings:embedding.status.settingsUnreadable')
  if (health === null) return null
  if (health.kind === 'loading' && installedFailed) {
    return t('settings:embedding.status.listingFailed')
  }
  return storyEmbedderReasonText(health, row.settings?.embedding_swap_target != null)
}

function StatusRow({
  row,
  health,
  installedFailed,
  onOpenStory,
}: {
  row: StoryEmbeddingStatusRow
  health: StoryEmbedderHealth | null
  installedFailed: boolean
  onOpenStory: (storyId: string) => void
}) {
  const title = row.title.trim() === '' ? t('settings:embedding.remove.untitled') : row.title
  const label = row.settings === null ? null : storyEmbedderModelLabel(row.settings)
  const headline =
    row.staleTotal === 0
      ? t('settings:embedding.status.unavailable')
      : label === null
        ? t('settings:embedding.status.pendingNoModel', { count: row.staleTotal })
        : t('settings:embedding.status.pending', { count: row.staleTotal, model: label })
  const reason = reasonLine(row, health, installedFailed)
  return (
    <View
      testID={`embedding-status-row-${row.storyId}`}
      className="gap-1 rounded-md border border-border bg-bg-raised px-4 py-3"
    >
      <Text className="font-semibold">{title}</Text>
      <Text size="sm" variant="muted">
        {headline}
      </Text>
      {reason === null ? null : (
        <Text size="sm" variant="muted">
          {reason}
        </Text>
      )}
      <View className="flex-row pt-1">
        <Button
          variant="secondary"
          size="sm"
          accessibilityLabel={t('settings:embedding.status.openStorySettingsA11y', { title })}
          onPress={() => onOpenStory(row.storyId)}
        >
          <Text>{t('settings:embedding.status.openStorySettings')}</Text>
        </Button>
      </View>
    </View>
  )
}
