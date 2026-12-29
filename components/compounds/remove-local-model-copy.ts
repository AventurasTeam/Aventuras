import type {
  BusyLocalModelUser,
  LocalModelActivity,
  LocalModelUser,
  RemoveLocalModelRefusal,
} from '@/lib/embedder-swap'
import { shownStoryTitle, t } from '@/lib/i18n'

// model-management.md → Removal: up to three titles, then `+<K> more`.
const MAX_TITLES = 3

const ACTIVITY_KEY = {
  generating: 'settings:embedding.remove.activity.generating',
  'updating-memory': 'settings:embedding.remove.activity.updatingMemory',
  're-indexing': 'settings:embedding.remove.activity.reindexing',
} as const satisfies Record<LocalModelActivity, string>

function capped(entries: readonly string[]): string {
  const rest = entries.length - MAX_TITLES
  const shown = entries.slice(0, MAX_TITLES)
  return (
    rest > 0 ? [...shown, t('settings:embedding.remove.moreTitles', { count: rest })] : shown
  ).join(', ')
}

function storyActivity(story: BusyLocalModelUser): string {
  return t('settings:embedding.remove.storyActivity', {
    title: shownStoryTitle(story.title),
    activity: t(ACTIVITY_KEY[story.activity]),
  })
}

/** The stories that use a model, quoted, for the warn-and-confirm body. */
export function formatUsersList(users: readonly LocalModelUser[]): string {
  return capped(
    users.map((user) =>
      t('settings:embedding.remove.quotedTitle', { title: shownStoryTitle(user.title) }),
    ),
  )
}

/** Canon's refusal line: each story with what it runs, or the test line. */
export function formatRemoveRefusal(modelLabel: string, refusal: RemoveLocalModelRefusal): string {
  if (refusal.kind === 'held') {
    return t('settings:embedding.remove.inUseTest', { model: modelLabel })
  }
  if (refusal.stories.length === 1) {
    const [story] = refusal.stories
    return t('settings:embedding.remove.inUseStory', {
      model: modelLabel,
      title: shownStoryTitle(story.title),
      activity: t(ACTIVITY_KEY[story.activity]),
    })
  }
  return t('settings:embedding.remove.inUseStories', {
    model: modelLabel,
    titles: capped(refusal.stories.map(storyActivity)),
  })
}
