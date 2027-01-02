import { useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { pickKeys } from '@/components/settings/use-held-edits'
import { ComposerControls } from '@/components/story-settings/composer-controls'
import {
  changedComposerPrefs,
  type ComposerPrefs,
} from '@/components/story-settings/composer-prefs'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { DefaultCategoriesSection } from './default-categories-section'
import { useAppSettingsSection } from './save-session'
import { composerDefaultsOf, composerDefaultsOps } from './story-defaults-draft'
import { useHeldEdits } from './use-held-edits'

/** Each pref's name in the save bar, under `storySettings:generation.field`. */
const PREF_FIELD = {
  composerModesEnabled: 'composerModes',
  composerWrapPov: 'composerWrapPov',
  suggestionsEnabled: 'suggestions',
  suggestionCount: 'suggestionCount',
} as const satisfies Record<keyof ComposerPrefs, string>

/** Story Defaults · Composer: the Composer prefs, and each mode's suggestion categories. */
export function StoryDefaultsComposerPanel(): ReactElement {
  const defaults = appSettingsStore.useAppSettings((s) => s.defaultStorySettings)
  const stored = useMemo(() => composerDefaultsOf(defaults), [defaults])
  const { draft, edits, edit, reset } = useHeldEdits(stored)

  useAppSettingsSection({
    id: 'story-defaults-composer',
    tab: 'composer',
    rank: 0,
    dirtyFields: changedComposerPrefs(draft, stored).map((key) =>
      t(`storySettings:generation.field.${PREF_FIELD[key]}`),
    ),
    getOps: () => composerDefaultsOps(draft, stored),
    getDraftSnapshot: () => edits,
    reset,
  })

  return (
    <View testID="story-defaults-composer" className="gap-6">
      <Text size="sm" variant="muted">
        {t('settings:storyDefaults.intro')}
      </Text>
      <View className="gap-4">
        <Heading level={3}>{t('settings:storyDefaults.composer.heading')}</Heading>
        <ComposerControls
          value={draft}
          // What differs from the draft drawn here, or a second change before a redraw would put
          // the first one back.
          onChange={(next) => edit(() => pickKeys(next, changedComposerPrefs(next, draft)))}
        />
      </View>
      <DefaultCategoriesSection rank={1} />
    </View>
  )
}
