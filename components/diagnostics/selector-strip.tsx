import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Select } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { db } from '@/lib/db'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, storiesStore, type HubState } from '@/lib/stores'

import { HubBranchPicker } from './branch-picker'

export type HubStoryOption = { id: string; title: string }

function selectedStoryId(state: HubState): string | null {
  return state.selection.status === 'none' ? null : state.selection.storyId
}

/** Story and Branch; on phone Story alone, so story-anchored tabs place `HubBranchPicker`. */
export function HubSelectorStripView({
  stories,
  onPickStory,
}: {
  stories: readonly HubStoryOption[]
  onPickStory: (storyId: string) => void
}): ReactElement {
  const isPhone = useTier() === 'phone'
  const storyId = diagnosticsHubStore.useHub(selectedStoryId)
  const storySelect = (
    <Select
      mode="dropdown"
      size="sm"
      label={t('diagnostics:selector.story')}
      placeholder={
        stories.length > 0
          ? t('diagnostics:selector.pickStory')
          : t('diagnostics:selector.noStories')
      }
      disabled={stories.length === 0}
      options={stories.map((story) => ({ value: story.id, label: story.title }))}
      value={storyId ?? undefined}
      onValueChange={onPickStory}
    />
  )
  if (isPhone) return <View className="border-b border-border px-3 py-2">{storySelect}</View>
  return (
    <View className="flex-row flex-wrap items-center gap-x-6 gap-y-2 border-b border-border px-3 py-2">
      <View className="flex-row items-center gap-2">
        <Text size="sm" variant="muted">
          {t('diagnostics:selector.story')}
        </Text>
        <View className="w-64">{storySelect}</View>
      </View>
      <View className="flex-row items-center gap-2">
        <Text size="sm" variant="muted">
          {t('diagnostics:selector.branch')}
        </Text>
        <View className="w-48">
          <HubBranchPicker />
        </View>
      </View>
    </View>
  )
}

// A story with no current branch can't be picked.
const isPickable = (row: { currentBranchId: string | null }) => row.currentBranchId != null

/** Whether the strip's Story picker has anything to offer. */
export function useHasPickableStory(): boolean {
  return storiesStore.useStories((s) => s.rows.some(isPickable))
}

/** The strip over the stories store's rows. */
export function HubSelectorStrip(): ReactElement {
  const rows = storiesStore.useStories((s) => s.rows)
  const stories = rows
    .filter(isPickable)
    .map((row) => ({ id: row.id, title: row.title }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  return (
    <HubSelectorStripView
      stories={stories}
      onPickStory={(storyId) => void diagnosticsHubStore.pickStory(storyId, db)}
    />
  )
}
