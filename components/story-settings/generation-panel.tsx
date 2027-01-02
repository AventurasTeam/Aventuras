import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { PresetBrowser } from '@/components/compounds/preset-browser'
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
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { Textarea } from '@/components/ui/textarea'
import {
  useBranchLead,
  useRefetchBranchLeadOnFocus,
  type BranchLeadRead,
} from '@/hooks/use-branch-lead'
import { STORY_MODES, type StoryDefinition, type StoryInfo, type StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'
import { GENRE_PRESETS, presetValue, TONE_PRESETS, type WizardPreset } from '@/lib/wizard'
import { needsLead, startsNeedingLead } from '@/lib/world'

import { AuthoringAidsPanel } from './authoring-aids-panel'
import {
  definitionDirtyFields,
  definitionDirtyKeys,
  definitionFlaggedChanges,
  definitionPatch,
  leadSaveRefusal,
  pickReplacesTyping,
  savesSameDefinition,
  toDefinitionDraft,
  type DefinitionDraft,
  type DefinitionEdits,
} from './definition-draft'
import { flaggedFieldsFor } from './flagged-fields'
import { LeadField } from './lead-field'
import type { StoryDefinitionState } from './panel-data'
import { useStorySettingsSection } from './save-session'
import { useHeldEdits } from './use-held-edits'
import { useLeadlessBranchCount } from './use-leadless-branch-count'
import { WarnBox } from './warn-box'

export type GenerationPanelProps = {
  storyId: string
  /** The story's current branch, whose lead the tab edits; null when its row names none. */
  branchId: string | null
  settings: StorySettings
  definition: StoryDefinitionState
  storyStatus: StoryInfo['status']
  /** A turn has been taken on some branch; null while the read is pending or failed. */
  hasTurns: boolean | null
  /** The tab is shown on a focused screen; false closes its overlays, but for `ColorPicker`'s. */
  active: boolean
  disabled: boolean
  disabledReason: string | undefined
}

/** What the tab takes over a definition it can read, and over none. */
type SectionsProps = Pick<GenerationPanelProps, 'settings' | 'hasTurns' | 'active'> & {
  /** Read once, for the lead field and the save's reason alike. */
  read: BranchLeadRead
  /** Its definition and lead can't change here; its authoring aids can. */
  isDraftStory: boolean
  disabled: boolean
  /** The run gate's alone: a draft's line at the top of the tab says why its fields are locked. */
  disabledReason: string | undefined
}

/** Story Settings → Generation: the definition, the branch's lead and the authoring aids. */
export function GenerationPanel({
  storyId,
  branchId,
  settings,
  definition,
  storyStatus,
  hasTurns,
  active,
  disabled,
  disabledReason,
}: GenerationPanelProps): ReactElement {
  const read = useBranchLead(branchId)
  useRefetchBranchLeadOnFocus(branchId)
  const isDraftStory = storyStatus === 'draft'
  const shared: SectionsProps = {
    settings,
    hasTurns,
    active,
    read,
    isDraftStory,
    disabled,
    disabledReason: disabled ? disabledReason : undefined,
  }
  return (
    <View testID="generation-panel" className="gap-6">
      {isDraftStory ? (
        <Text testID="generation-draft-notice" size="sm" variant="muted">
          {t('storySettings:generation.draftNotice')}
        </Text>
      ) : null}
      {hasTurns !== false ? (
        <WarnBox
          testID="generation-flagged-notice"
          message={t('storySettings:generation.flaggedNotice')}
        />
      ) : null}
      {definition.status === 'ok' ? (
        <DefinitionSections {...shared} storyId={storyId} definition={definition.definition} />
      ) : (
        <UnreadableSections {...shared} definition={definition} />
      )}
    </View>
  )
}

/** No definition section: a patch built here would be over a definition nobody could read. */
function UnreadableSections({
  settings,
  definition,
  active,
  read,
  isDraftStory,
  disabled,
  disabledReason,
}: SectionsProps & { definition: Exclude<StoryDefinitionState, { status: 'ok' }> }) {
  const missing = definition.status === 'missing'
  return (
    <>
      <Group heading={t('storySettings:generation.axes')}>
        <Text testID="definition-state" size="sm" variant="muted">
          {missing
            ? t('storySettings:generation.definitionMissing')
            : t('storySettings:generation.definitionCorrupt')}
        </Text>
        <LeadField
          read={read}
          offersNone={false}
          needed={false}
          active={active}
          disabled={disabled || isDraftStory}
          disabledReason={disabledReason}
        />
      </Group>
      <AuthoringAidsPanel
        settings={settings}
        mode={missing ? 'missing' : (definition.mode ?? 'unrecognized')}
        active={active}
        disabled={disabled}
        disabledReason={disabledReason}
      />
    </>
  )
}

const NARRATIONS = [
  'first',
  'second',
  'third',
] as const satisfies readonly StoryDefinition['narration'][]

function withoutMode({ mode: _mode, ...rest }: DefinitionEdits): DefinitionEdits {
  return rest
}

function modeHint(locked: boolean): string {
  return locked ? t('storySettings:generation.modeLocked') : t('storySettings:generation.modeOpen')
}

function DefinitionSections({
  storyId,
  settings,
  definition,
  hasTurns,
  active,
  read,
  isDraftStory,
  disabled,
  disabledReason,
}: SectionsProps & { storyId: string; definition: StoryDefinition }) {
  const stored = useMemo(() => toDefinitionDraft(definition), [definition])
  const { draft, edits, edit, setEdits, reset } = useHeldEdits(stored, {
    savesSame: savesSameDefinition,
  })
  // A turn can land under an unsaved mode, which no save can write then. Not while the read is out:
  // the edit of a story that turns out to have none must survive it.
  const dropsMode = hasTurns === true && edits.mode !== undefined
  useEffect(() => {
    if (dropsMode) setEdits(withoutMode)
  }, [dropsMode, setEdits])
  const modeLocked = hasTurns !== false
  const dirtyKeys = definitionDirtyKeys(edits, stored)
  const leadless = useLeadlessBranchCount({
    storyId,
    branchId: read.branchId,
    enabled: startsNeedingLead(stored, draft),
  })

  useStorySettingsSection({
    id: 'definition',
    tab: 'generation',
    rank: -1,
    dirtyFields: definitionDirtyFields(dirtyKeys),
    invalidReason: leadSaveRefusal(stored, draft, read)
      ? t('storySettings:generation.leadRequired')
      : undefined,
    flaggedFields: flaggedFieldsFor(definitionFlaggedChanges(dirtyKeys)),
    confirmNote:
      leadless !== null && leadless > 0
        ? t('storySettings:confirm.otherBranchesNoLead', { count: leadless })
        : undefined,
    getPatch: () => ({}),
    getDefinitionPatch: () => definitionPatch(edits),
    reset,
  })

  const fieldsDisabled = disabled || isDraftStory
  return (
    <>
      <Group heading={t('storySettings:generation.axes')}>
        <SegmentField
          label={t('storySettings:generation.mode')}
          hint={isDraftStory ? undefined : modeHint(modeLocked)}
          values={STORY_MODES}
          labelOf={(mode) => t(`storySettings:generation.modeOption.${mode}`)}
          descriptionOf={(mode) => t(`wizard:frame.mode.${mode}.description`)}
          value={draft.mode}
          onChange={(mode) => edit(() => ({ mode }))}
          disabled={fieldsDisabled || modeLocked}
          // The lock outlasts a run, so its line is the reason that holds.
          disabledReason={modeLocked && !isDraftStory ? modeHint(true) : disabledReason}
        />
        <LeadField
          read={read}
          // The unset reads the stored definition, so the draft has no say in what is offered.
          offersNone={!needsLead(stored.mode, stored.narration)}
          needed={needsLead(draft.mode, draft.narration)}
          active={active}
          disabled={fieldsDisabled}
          disabledReason={disabledReason}
        />
        <SegmentField
          label={t('storySettings:generation.narration')}
          values={NARRATIONS}
          labelOf={(narration) => t(`storySettings:generation.narrationOption.${narration}`)}
          descriptionOf={(narration) => t(`wizard:frame.narration.${narration}.description`)}
          value={draft.narration}
          onChange={(narration) => edit(() => ({ narration }))}
          disabled={fieldsDisabled}
          disabledReason={disabledReason}
        />
      </Group>
      <StoryContent
        stored={stored}
        active={active}
        draft={draft}
        edit={edit}
        isDraftStory={isDraftStory}
        disabled={fieldsDisabled}
        disabledReason={disabledReason}
      />
      <AuthoringAidsPanel
        settings={settings}
        mode={draft.mode}
        active={active}
        disabled={disabled}
        disabledReason={disabledReason}
      />
    </>
  )
}

type Labeled = DefinitionDraft['genre']
type LabeledKey = 'genre' | 'tone'
type PresetPick = { field: LabeledKey; preset: WizardPreset }

const PRESETS: Record<LabeledKey, readonly WizardPreset[]> = {
  genre: GENRE_PRESETS,
  tone: TONE_PRESETS,
}
const BROWSE_KEY = {
  genre: 'wizard:world.browseGenrePresets',
  tone: 'wizard:world.browseTonePresets',
} as const satisfies Record<LabeledKey, string>

function labeledEdit(field: LabeledKey, value: Labeled): Partial<DefinitionDraft> {
  return field === 'genre' ? { genre: value } : { tone: value }
}

type StoryContentProps = {
  stored: DefinitionDraft
  draft: DefinitionDraft
  edit: (change: (draft: DefinitionDraft) => Partial<DefinitionDraft>) => void
  isDraftStory: boolean
  active: boolean
  disabled: boolean
  disabledReason: string | undefined
}

function StoryContent({
  stored,
  draft,
  edit,
  isDraftStory,
  active,
  disabled,
  disabledReason,
}: StoryContentProps) {
  const [pendingPick, setPendingPick] = useState<PresetPick | null>(null)
  // Every tab's panel stays mounted, so the confirm would stand over another tab and edit this one.
  useEffect(() => {
    if (!active) setPendingPick(null)
  }, [active])

  const applyPick = ({ field, preset }: PresetPick) =>
    edit(() => labeledEdit(field, presetValue(preset)))
  const requestPick = (pick: PresetPick) => {
    if (pickReplacesTyping(draft[pick.field], stored[pick.field], PRESETS[pick.field]))
      setPendingPick(pick)
    else applyPick(pick)
  }

  const labeledFields = (field: LabeledKey) => (
    <LabeledFields
      field={field}
      value={draft[field]}
      onChange={(change) => edit((prev) => labeledEdit(field, { ...prev[field], ...change }))}
      onPick={(preset) => requestPick({ field, preset })}
      active={active}
      disabled={disabled}
      disabledReason={disabledReason}
    />
  )

  return (
    // One element: the dialog root's View would take a gap of its own between the tab's groups.
    <View>
      <Group heading={t('storySettings:generation.content')}>
        {isDraftStory ? null : (
          <WarnBox
            testID="generation-content-notice"
            message={t('storySettings:generation.contentNotice')}
          />
        )}
        {labeledFields('genre')}
        {labeledFields('tone')}
        <FormRow label={t('storySettings:generation.setting')}>
          <Textarea
            testID="definition-setting"
            aria-label={t('storySettings:generation.setting')}
            value={draft.setting}
            onChangeText={(setting) => edit(() => ({ setting }))}
            editable={!disabled}
            accessibilityHint={disabledReason}
            rows={6}
          />
        </FormRow>
      </Group>
      <ReplaceConfirm
        pick={pendingPick}
        disabled={disabled}
        disabledReason={disabledReason}
        onCancel={() => setPendingPick(null)}
        onConfirm={() => {
          if (pendingPick !== null) applyPick(pendingPick)
          setPendingPick(null)
        }}
      />
    </View>
  )
}

function LabeledFields({
  field,
  value,
  onChange,
  onPick,
  active,
  disabled,
  disabledReason,
}: {
  field: LabeledKey
  value: Labeled
  onChange: (change: Partial<Labeled>) => void
  onPick: (preset: WizardPreset) => void
  active: boolean
  disabled: boolean
  disabledReason: string | undefined
}) {
  const label = t(`storySettings:generation.${field}`)
  return (
    <FormRow label={label}>
      <View className="gap-2">
        <View className="flex-row items-center gap-2">
          <View className="min-w-0 flex-1">
            <Input
              testID={`definition-${field}-label`}
              aria-label={label}
              value={value.label}
              onChangeText={(next) => onChange({ label: next })}
              editable={!disabled}
              accessibilityHint={disabledReason}
            />
          </View>
          <PresetBrowser
            presets={PRESETS[field]}
            ariaLabel={t(BROWSE_KEY[field])}
            onPick={onPick}
            disabled={disabled || !active}
            disabledReason={disabledReason}
          />
        </View>
        <Textarea
          testID={`definition-${field}-body`}
          aria-label={t(`storySettings:generation.${field}Body`)}
          value={value.promptBody}
          onChangeText={(promptBody) => onChange({ promptBody })}
          editable={!disabled}
          accessibilityHint={disabledReason}
          rows={6}
        />
      </View>
    </FormRow>
  )
}

// One sentence a field, as the wizard's confirm has it: the noun inflects with the verb.
function replaceTitle({ field, preset }: PresetPick): string {
  const name = preset.displayName
  return field === 'genre'
    ? t('wizard:world.replaceConfirm.titleGenre', { name })
    : t('wizard:world.replaceConfirm.titleTone', { name })
}

function ReplaceConfirm({
  pick,
  disabled,
  disabledReason,
  onCancel,
  onConfirm,
}: {
  pick: PresetPick | null
  disabled: boolean
  disabledReason: string | undefined
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <AlertDialog
      open={pick !== null}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent busy={disabled}>
        <AlertDialogHeader>
          <AlertDialogTitle>{pick === null ? '' : replaceTitle(pick)}</AlertDialogTitle>
          <AlertDialogDescription>{t('wizard:world.replaceConfirm.body')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary">
              <Text>{t('wizard:world.replaceConfirm.cancel')}</Text>
            </Button>
          </AlertDialogCancel>
          {/* Plain button: an AlertDialogAction would also request close, firing onCancel. */}
          <Button
            testID="confirm-replace-preset"
            disabled={disabled}
            disabledReason={disabledReason}
            onPress={onConfirm}
          >
            <Text>{t('wizard:world.replaceConfirm.confirm')}</Text>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Group({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <View className="gap-4">
      <Heading level={3}>{heading}</Heading>
      {children}
    </View>
  )
}

function SegmentField<T extends string>({
  label,
  hint,
  values,
  labelOf,
  descriptionOf,
  value,
  onChange,
  disabled,
  disabledReason,
}: {
  label: string
  hint?: string
  values: readonly T[]
  labelOf: (value: T) => string
  descriptionOf: (value: T) => string
  value: T
  onChange: (value: T) => void
  disabled: boolean
  disabledReason: string | undefined
}) {
  return (
    <FormRow label={label} hint={hint}>
      <Select
        mode="segment"
        label={label}
        options={values.map((option) => ({
          value: option,
          label: labelOf(option),
          description: descriptionOf(option),
        }))}
        value={value}
        onValueChange={(next) => {
          const picked = values.find((option) => option === next)
          if (picked !== undefined) onChange(picked)
        }}
        disabled={disabled}
        disabledReason={disabledReason}
      />
    </FormRow>
  )
}
