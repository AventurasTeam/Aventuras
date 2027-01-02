import { MoreVertical } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { View } from 'react-native'

import { SuggestionCategoriesEditor } from '@/components/compounds/suggestion-categories-editor'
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
import { IconAction } from '@/components/ui/icon-action'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Text } from '@/components/ui/text'
import {
  DEFAULT_SUGGESTION_CATEGORIES,
  isStoryMode,
  type StoryDefinition,
  type StoryMode,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { curatedAccentSwatches, NEUTRAL_ACCENT } from '@/lib/themes'

import { ComposerControls, type ComposerModeProblem } from './composer-controls'
import { changedComposerPrefs } from './composer-prefs'
import { flaggedFieldsFor } from './flagged-fields'
import { useStorySettingsSection } from './save-session'
import {
  sameStoredCategories,
  toDraft,
  toStored,
  validateDraft,
} from './suggestion-categories-draft'
import { pickKeys, useHeldEdits } from './use-held-edits'

type AidsPatch = Pick<
  StorySettings,
  | 'composerModesEnabled'
  | 'composerWrapPov'
  | 'suggestionsEnabled'
  | 'suggestionCount'
  | 'suggestionCategories'
>
type AidsDraft = Omit<AidsPatch, 'suggestionCategories'> & {
  suggestionCategories: ReturnType<typeof toDraft>
}

function aidsDraftOf(settings: StorySettings): AidsDraft {
  return {
    composerModesEnabled: settings.composerModesEnabled,
    composerWrapPov: settings.composerWrapPov,
    suggestionsEnabled: settings.suggestionsEnabled,
    suggestionCount: settings.suggestionCount,
    suggestionCategories: toDraft(settings.suggestionCategories),
  }
}

// A label's outer spaces aren't saved, so the palette alone can differ as typed and save the same.
function savesSame(key: keyof AidsDraft, edits: Partial<AidsDraft>, stored: AidsDraft): boolean {
  if (key !== 'suggestionCategories') return edits[key] === stored[key]
  const palette = edits.suggestionCategories
  return (
    palette !== undefined &&
    sameStoredCategories(toStored(palette), toStored(stored.suggestionCategories))
  )
}

/** Story palettes must keep one category; an empty one stops emission entirely. */
const MIN_CATEGORIES = 1

type AuthoringAidsPanelProps = {
  settings: StorySettings
  /** `stories.definition` is a separate nullable column; null disables Reset. */
  definition: StoryDefinition | null
  disabled?: boolean
  disabledReason?: string
}

export function AuthoringAidsPanel({
  settings,
  definition,
  disabled = false,
  disabledReason,
}: AuthoringAidsPanelProps) {
  const stored = useMemo(() => aidsDraftOf(settings), [settings])
  const { draft, edits, edit, reset } = useHeldEdits(stored, { savesSame })
  const {
    composerModesEnabled: modesEnabled,
    composerWrapPov: wrapPov,
    suggestionsEnabled: enabled,
    suggestionCount: count,
    suggestionCategories: categories,
  } = draft
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  // rn-primitives' Popover Root is uncontrolled; closing it is the trigger's
  // own imperative handle, not an `open` prop.
  const menuTriggerRef = useRef<ComponentRef<typeof PopoverTrigger>>(null)

  const appPalettes = appSettingsStore.useAppSettings((s) => s.defaultSuggestionCategories)

  // Against the normalized baseline, not the raw row: `toDraft` sorts by `order`
  // and `toStored` trims labels, so a row predating either normalization would
  // read as an edit the user never made — and Discard, which re-derives the same
  // draft, could not clear it. Normalizing lands with the next edited palette instead.
  const baseline = toStored(stored.suggestionCategories)
  const categoriesDirty = !sameStoredCategories(toStored(categories), baseline)

  const wrapPovDirty = wrapPov !== settings.composerWrapPov

  const dirtyFields: string[] = []
  if (modesEnabled !== settings.composerModesEnabled) {
    dirtyFields.push(t('storySettings:generation.field.composerModes'))
  }
  if (wrapPovDirty) {
    dirtyFields.push(t('storySettings:generation.field.composerWrapPov'))
  }
  if (enabled !== settings.suggestionsEnabled) {
    dirtyFields.push(t('storySettings:generation.field.suggestions'))
  }
  if (count !== settings.suggestionCount) {
    dirtyFields.push(t('storySettings:generation.field.suggestionCount'))
  }
  if (categoriesDirty) {
    dirtyFields.push(t('storySettings:generation.field.suggestionCategories'))
  }

  // Gated on the categories being dirty: a collision already sitting in stored
  // data must not refuse an unrelated toggle flip the user did author.
  const validity = validateDraft(categories)
  const invalidReason =
    categoriesDirty && !validity.ok
      ? t(`storySettings:generation.invalid.${validity.problem}`)
      : undefined

  useStorySettingsSection({
    id: 'authoring-aids',
    tab: 'generation',
    dirtyFields,
    invalidReason,
    flaggedFields: wrapPovDirty ? flaggedFieldsFor(['composerWrapPov']) : undefined,
    // The fields held, never a diff vs `settings`: it is re-read after the store refresh.
    getPatch: () =>
      pickKeys<AidsPatch>(
        { ...draft, suggestionCategories: toStored(categories) },
        Object.keys(edits) as (keyof AidsPatch)[],
      ),
    reset,
  })

  // Checked, not just typed: `definition` reaches the store as a `$type` cast
  // over stored JSON, so an off-enum mode would index the palettes to undefined
  // and throw on `.length` inside the confirm handler — where no error boundary
  // catches it and the user just sees the dialog close with nothing changed.
  const rawMode = definition?.mode
  const mode: StoryMode | ComposerModeProblem =
    definition == null ? 'missing' : isStoryMode(rawMode) ? rawMode : 'unrecognized'
  const storyMode = isStoryMode(mode) ? mode : null
  const modeProblem = isStoryMode(mode) ? null : mode

  useEffect(() => {
    if (modeProblem !== 'unrecognized') return
    logger.error('action_layer.unrecognized_story_mode', { mode: String(rawMode) })
  }, [modeProblem, rawMode])

  const confirmReset = () => {
    if (disabled) return
    setResetConfirmOpen(false)
    if (storyMode == null) return
    // Same resolution buildStorySettings uses at creation: an empty app-level
    // palette means "not configured", not "the user wants none".
    const appPalette = appPalettes[storyMode]
    const palette = appPalette.length > 0 ? appPalette : DEFAULT_SUGGESTION_CATEGORIES[storyMode]
    edit(() => ({ suggestionCategories: toDraft(palette) }))
  }

  const confirmDelete = () => {
    if (disabled) return
    const id = pendingDeleteId
    setPendingDeleteId(null)
    if (id == null) return
    edit((prev) => ({
      suggestionCategories: prev.suggestionCategories.filter((row) => row.id !== id),
    }))
  }

  const dialogOpen = pendingDeleteId != null || resetConfirmOpen

  return (
    <View testID="authoring-aids-panel" className="gap-4">
      <View className="flex-row items-center justify-between gap-2">
        <Heading level={3}>{t('storySettings:generation.authoringAids')}</Heading>
        <Popover ariaLabel={t('storySettings:generation.menu')}>
          <PopoverTrigger ref={menuTriggerRef} asChild>
            <IconAction
              icon={MoreVertical}
              label={t('storySettings:generation.menu')}
              size="sm"
              disabled={disabled || dialogOpen}
              disabledReason={disabled ? disabledReason : undefined}
            />
          </PopoverTrigger>
          <PopoverContent className="w-64 p-1">
            <Button
              variant="ghost"
              disabled={disabled || storyMode == null || !enabled}
              disabledReason={disabled ? disabledReason : undefined}
              onPress={() => {
                if (disabled) return
                menuTriggerRef.current?.close()
                setResetConfirmOpen(true)
              }}
            >
              <Text>{t('storySettings:generation.reset')}</Text>
            </Button>
            {modeProblem != null ? (
              <Text size="xs" variant="muted" className="px-row-x-md pb-2">
                {t(`storySettings:generation.resetUnavailable.${modeProblem}`)}
              </Text>
            ) : null}
          </PopoverContent>
        </Popover>
      </View>

      <ComposerControls
        value={draft}
        // Against the draft rendered: against the newest, a second change before a redraw would
        // undo the first.
        onChange={(next) =>
          edit(() => pickKeys<AidsDraft>(next, changedComposerPrefs(next, draft)))
        }
        mode={mode}
        disabled={disabled}
        disabledReason={disabledReason}
      />

      <View className="gap-2">
        <Text size="sm" variant="muted">
          {t('storySettings:generation.categories')}
        </Text>
        <SuggestionCategoriesEditor
          categories={categories}
          onChange={(suggestionCategories) => edit(() => ({ suggestionCategories }))}
          onRequestDelete={setPendingDeleteId}
          minRows={MIN_CATEGORIES}
          swatches={curatedAccentSwatches()}
          fallbackColor={NEUTRAL_ACCENT}
          disabled={disabled || !enabled}
          disabledReason={disabled ? disabledReason : undefined}
        />
      </View>

      <AlertDialog
        open={pendingDeleteId != null}
        onOpenChange={(next) => {
          if (!next) setPendingDeleteId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('storySettings:generation.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('storySettings:generation.deleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="secondary">
                <Text>{t('cancel')}</Text>
              </Button>
            </AlertDialogCancel>
            <Button
              testID="confirm-delete-category"
              variant="destructive"
              disabled={disabled}
              disabledReason={disabledReason}
              onPress={confirmDelete}
            >
              <Text>{t('storySettings:generation.deleteConfirm')}</Text>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('storySettings:generation.resetTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('storySettings:generation.resetBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="secondary">
                <Text>{t('cancel')}</Text>
              </Button>
            </AlertDialogCancel>
            <Button
              testID="confirm-reset-categories"
              variant="primary"
              disabled={disabled}
              disabledReason={disabledReason}
              onPress={confirmReset}
            >
              <Text>{t('storySettings:generation.resetConfirm')}</Text>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </View>
  )
}

export type { AuthoringAidsPanelProps }
