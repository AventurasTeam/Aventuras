import { useMemo, useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { DetailTabs } from '@/components/compounds/detail-tabs'
import { OverflowMenu } from '@/components/compounds/overflow-menu'
import {
  SuggestionCategoriesEditor,
  type SuggestionCategory as DraftCategory,
} from '@/components/compounds/suggestion-categories-editor'
import type { HeldEditsRules } from '@/components/settings/use-held-edits'
import {
  sameStoredCategories,
  toDraft,
  toStored,
  validateDraft,
  type DraftValidity,
} from '@/components/story-settings/suggestion-categories-draft'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { Text } from '@/components/ui/text'
import { DEFAULT_SUGGESTION_CATEGORIES, isStoryMode, type StoryMode } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { curatedAccentSwatches, NEUTRAL_ACCENT } from '@/lib/themes'

import { useAppSettingsSection } from './save-session'
import { useHeldEdits } from './use-held-edits'

type PaletteDraft = { categories: DraftCategory[] }

const MODES = ['adventure', 'creative'] as const satisfies readonly StoryMode[]

// A label's outer spaces aren't saved, so a palette can differ as typed and save the same.
const PALETTE_RULES: HeldEditsRules<PaletteDraft> = {
  savesSame: (_key, { categories }, stored) =>
    categories !== undefined &&
    sameStoredCategories(toStored(categories), toStored(stored.categories)),
}

type ModePalette = {
  categories: DraftCategory[]
  change: (next: (rows: DraftCategory[]) => DraftCategory[]) => void
}

/** One mode's default palette, with its save section. */
function useDefaultPalette(mode: StoryMode, rank: number): ModePalette {
  const rows = appSettingsStore.useAppSettings((s) => s.defaultSuggestionCategories[mode])
  const stored = useMemo<PaletteDraft>(() => ({ categories: toDraft(rows) }), [rows])
  const { draft, edits, edit, reset } = useHeldEdits(stored, PALETTE_RULES)
  const { categories } = draft
  const dirty = !sameStoredCategories(toStored(categories), toStored(stored.categories))
  // Empty reads as not configured here; only a story must keep a category.
  const validity: DraftValidity = categories.length === 0 ? { ok: true } : validateDraft(categories)

  useAppSettingsSection({
    id: `story-defaults-categories-${mode}`,
    tab: 'composer',
    rank,
    dirtyFields: dirty ? [t(`settings:storyDefaults.categories.field.${mode}`)] : [],
    invalidReason: validity.ok
      ? undefined
      : t('settings:storyDefaults.categories.invalid', {
          mode: t(`settings:storyDefaults.categories.mode.${mode}`),
          reason: t(`storySettings:generation.invalid.${validity.problem}`),
        }),
    getOps: () => [
      { kind: 'set-default-suggestion-categories', mode, categories: toStored(categories) },
    ],
    getDraftSnapshot: () => edits,
    reset,
  })

  return {
    categories,
    change: (next) => edit((prev) => ({ categories: next(prev.categories) })),
  }
}

/** Story Defaults · Suggestion categories: a palette per mode, each a save section of its own. */
export function DefaultCategoriesSection({
  rank,
}: {
  /** Adventure's place among the tab's save sections; Creative takes the next. */
  rank: number
}): ReactElement {
  // Held above the tabs: the hidden mode's pane unmounts, and its edits must not go with it.
  const palettes: Record<StoryMode, ModePalette> = {
    adventure: useDefaultPalette('adventure', rank),
    creative: useDefaultPalette('creative', rank + 1),
  }
  const [shown, setShown] = useState<StoryMode>('adventure')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const { categories, change } = palettes[shown]
  // Read live: the dialog unmounts in the render that closes it, so never shows the shorter list.
  const deleteBody = categories.length === 1 ? 'deleteLastBody' : 'deleteBody'

  const showMode = (next: string) => {
    if (isStoryMode(next)) setShown(next)
  }
  const confirmDelete = () => {
    setPendingDelete(null)
    change((rows) => rows.filter((row) => row.id !== pendingDelete))
  }
  const confirmReset = () => {
    setResetOpen(false)
    change(() => toDraft(DEFAULT_SUGGESTION_CATEGORIES[shown]))
  }

  return (
    <View testID="default-categories" className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Heading level={3}>{t('settings:storyDefaults.categories.heading')}</Heading>
        <OverflowMenu
          label={t('settings:storyDefaults.categories.menu')}
          entries={[
            {
              key: 'reset',
              label: t('settings:storyDefaults.categories.reset'),
              opensSheet: true,
              onPress: () => setResetOpen(true),
            },
          ]}
        />
      </View>

      <Tabs value={shown} onValueChange={showMode}>
        <DetailTabs
          tabs={MODES.map((mode) => ({
            value: mode,
            label: t(`settings:storyDefaults.categories.mode.${mode}`),
          }))}
          value={shown}
          onValueChange={showMode}
          selectLabel={t('settings:storyDefaults.categories.heading')}
        />
        {MODES.map((mode) => (
          <TabsContent key={mode} value={mode} testID={`default-categories-${mode}`}>
            <View className="gap-2">
              {palettes[mode].categories.length === 0 ? (
                <Text size="sm" variant="muted">
                  {t(`settings:storyDefaults.categories.empty.${mode}`)}
                </Text>
              ) : null}
              <SuggestionCategoriesEditor
                categories={palettes[mode].categories}
                onChange={(next) => palettes[mode].change(() => next)}
                onRequestDelete={setPendingDelete}
                minRows={0}
                swatches={curatedAccentSwatches()}
                fallbackColor={NEUTRAL_ACCENT}
              />
            </View>
          </TabsContent>
        ))}
      </Tabs>

      <AlertDialog
        open={pendingDelete != null}
        onOpenChange={(next) => {
          if (!next) setPendingDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('storySettings:generation.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(`settings:storyDefaults.categories.${deleteBody}.${shown}`)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="secondary">
                <Text>{t('cancel')}</Text>
              </Button>
            </AlertDialogCancel>
            <Button testID="confirm-delete-category" variant="destructive" onPress={confirmDelete}>
              <Text>{t('storySettings:generation.deleteConfirm')}</Text>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(`settings:storyDefaults.categories.resetTitle.${shown}`)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings:storyDefaults.categories.resetBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="secondary">
                <Text>{t('cancel')}</Text>
              </Button>
            </AlertDialogCancel>
            <Button testID="confirm-reset-categories" variant="primary" onPress={confirmReset}>
              <Text>{t('settings:storyDefaults.categories.resetConfirm')}</Text>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  )
}
