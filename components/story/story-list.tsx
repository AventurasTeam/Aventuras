import { type ReactNode } from 'react'
import { Platform, ScrollView, View } from 'react-native'

import { Toolbar } from '@/components/compounds/toolbar'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { EmptyState } from '@/components/ui/empty-state'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type {
  OpenFailureKind,
  StoryCardData,
  StoryFilter,
  StoryListQuery,
  StorySort,
} from '@/lib/stores'

import { StoryCard } from './story-card'

const SEARCH_SCOPE = ['title', 'description', 'genre', 'tags'] as const
function sortOptions() {
  return [
    { value: 'last-opened', label: t('landing:list.sortLastOpened') },
    { value: 'created', label: t('landing:list.sortCreated') },
    { value: 'title', label: t('landing:list.sortTitle') },
  ] as const
}

export type StoryCardHandlers = {
  onOpen: () => void
  onToggleFavorite: () => void
  onArchiveToggle: () => void
  /** Absent on drafts: there is no branch to boot, and the wizard owns their identity. */
  onEditInfo?: () => void
  /** Absent on drafts: drafts aren't duplicated. */
  onDuplicate?: () => void
  onDelete: () => void
}

type StoryListProps = {
  cards: StoryCardData[]
  totalCount: number
  openFailures: Readonly<Record<string, OpenFailureKind>>
  query: StoryListQuery
  onSearch: (v: string) => void
  onFilter: (f: StoryFilter) => void
  onSort: (s: StorySort) => void
  onNewStory: () => void
  cardHandlers: (storyId: string) => StoryCardHandlers
  banner?: ReactNode
}

export function StoryList({
  cards,
  totalCount,
  openFailures,
  query,
  onSearch,
  onFilter,
  onSort,
  onNewStory,
  cardHandlers,
  banner,
}: StoryListProps) {
  const isEmpty = totalCount === 0
  // flex-grow on contentContainer lets the empty-state's flex-1 centering fill the viewport.
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="flex-1"
      contentContainerClassName="flex-grow"
    >
      {banner}
      <View className={isEmpty ? 'flex-1 gap-3 p-4' : 'gap-3 p-4'}>
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="font-semibold">
            {`${t('landing:list.title')} · ${t('landing:list.total', { count: totalCount })}`}
          </Text>
          {!isEmpty ? (
            <Button variant="secondary" onPress={onNewStory}>
              <Text>{t('landing:list.newStory')}</Text>
            </Button>
          ) : null}
        </View>

        {isEmpty ? (
          <View className="flex-1 items-center justify-center gap-6 p-6">
            <EmptyState
              title={t('landing:list.welcomeTitle')}
              subtext={t('landing:list.welcomeBody')}
            />
            <Button onPress={onNewStory}>
              <Text>{t('landing:list.createFirst')}</Text>
            </Button>
          </View>
        ) : (
          <>
            <Toolbar>
              <Toolbar.Search
                value={query.search}
                onChange={onSearch}
                placeholder={t('landing:list.searchPlaceholder')}
                scope={SEARCH_SCOPE}
              />
              <Toolbar.FilterChips>
                <Chip selected={query.filter === 'all'} onPress={() => onFilter('all')}>
                  {t('landing:list.filterAll')}
                </Chip>
                <Chip selected={query.filter === 'favorited'} onPress={() => onFilter('favorited')}>
                  {t('landing:list.filterFavorited')}
                </Chip>
                <Chip selected={query.filter === 'archived'} onPress={() => onFilter('archived')}>
                  {t('landing:list.filterArchived')}
                </Chip>
              </Toolbar.FilterChips>
              <Toolbar.Sort
                value={query.sort}
                onChange={(v) => onSort(v as StorySort)}
                options={sortOptions()}
                label={t('landing:list.sortLabel')}
              />
            </Toolbar>

            {cards.length === 0 ? (
              <View className="items-center py-10">
                <Text variant="muted" size="sm">
                  {t('landing:list.noResults')}
                </Text>
              </View>
            ) : (
              <View
                // @ts-expect-error — web grid styling on RN-Web; native falls back to flex wrap.
                style={Platform.select({
                  web: {
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: 16,
                  },
                  default: undefined,
                })}
                className={Platform.OS === 'web' ? '' : 'flex-row flex-wrap gap-4'}
              >
                {cards.map((c) => {
                  const h = cardHandlers(c.id)
                  return <StoryCard key={c.id} story={c} openFailure={openFailures[c.id]} {...h} />
                })}
              </View>
            )}
          </>
        )}
      </View>
    </ScrollView>
  )
}

export type { StoryListProps }
