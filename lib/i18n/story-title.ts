import { t } from './i18n'

/** A story's title as a list or a sentence names it; a draft can be saved without one. */
export function shownStoryTitle(title: string): string {
  return title.trim() === '' ? t('untitledStory') : title
}
