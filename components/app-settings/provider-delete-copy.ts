import type {
  ProviderDeletionBlockers,
  ProviderDeletionImpact,
  ProviderDeletionStory,
} from '@/lib/actions'
import { t } from '@/lib/i18n'

export type ProviderDeleteCopy =
  | { kind: 'blocker'; title: string; lines: readonly string[] }
  | { kind: 'confirm'; title: string; lines: readonly string[] }

// app-settings.md → Provider menu (⋯): up to three titles, then `+<K> more`.
const MAX_TITLES = 3

function shownTitle(title: string): string {
  return title.trim().length > 0 ? title : t('settings:providers.delete.untitled')
}

function titlesOf(stories: readonly ProviderDeletionStory[]): string {
  const quoted = stories
    .slice(0, MAX_TITLES)
    .map((story) => t('settings:providers.delete.quotedTitle', { title: shownTitle(story.title) }))
  const rest = stories.length - MAX_TITLES
  return (
    rest > 0 ? [...quoted, t('settings:providers.delete.moreTitles', { count: rest })] : quoted
  ).join(', ')
}

function blockerLines({ isDefault, appEmbedder, stories }: ProviderDeletionBlockers): string[] {
  const lines: string[] = []
  if (isDefault) lines.push(t('settings:providers.delete.blockerDefault'))
  if (appEmbedder) lines.push(t('settings:providers.delete.blockerAppEmbedder'))
  if (stories.length > 0) {
    lines.push(
      t('settings:providers.delete.blockerStories', {
        count: stories.length,
        titles: titlesOf(stories),
      }),
    )
  }
  return lines
}

function impactLines({ profileIds, stories }: ProviderDeletionImpact): string[] {
  const lines: string[] = []
  if (profileIds.length > 0) {
    lines.push(t('settings:providers.delete.profiles', { count: profileIds.length }))
  }
  if (stories.length > 0) {
    lines.push(
      t('settings:providers.delete.stories', { count: stories.length, titles: titlesOf(stories) }),
    )
  }
  return lines.length > 0 ? lines : [t('settings:providers.delete.noImpact')]
}

/** app-settings.md → Provider menu (⋯) → Remove: the blocker, or the confirm with its impact. */
export function providerDeleteCopy(
  displayName: string,
  input:
    | { status: 'blocked'; blockers: ProviderDeletionBlockers }
    | { status: 'clear'; impact: ProviderDeletionImpact },
): ProviderDeleteCopy {
  if (input.status === 'blocked') {
    return {
      kind: 'blocker',
      title: t('settings:providers.delete.blockerTitle', { name: displayName }),
      lines: blockerLines(input.blockers),
    }
  }
  return {
    kind: 'confirm',
    title: t('settings:providers.delete.confirmTitle', { name: displayName }),
    lines: impactLines(input.impact),
  }
}
