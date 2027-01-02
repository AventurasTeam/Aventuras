import { useMemo, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Heading } from '@/components/ui/heading'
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
import { needsLead, startsNeedingLead } from '@/lib/world'

import { AuthoringAidsPanel } from './authoring-aids-panel'
import {
  definitionDirtyFields,
  definitionDirtyKeys,
  definitionFlaggedChanges,
  definitionPatch,
  leadSaveRefusal,
  savesSameDefinition,
  toDefinitionDraft,
  type DefinitionDraft,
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
  /** A turn has been taken on some branch, or the read is pending or failed. */
  hasTurns: boolean
  /** The tab is shown and the screen focused; every overlay the tab opened closes when it turns false. */
  active: boolean
  disabled?: boolean
  disabledReason?: string
}

/** What the tab takes over a definition it can read, and over none. */
type SectionsProps = Pick<GenerationPanelProps, 'branchId' | 'settings' | 'active'> & {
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
  disabled = false,
  disabledReason,
}: GenerationPanelProps): ReactElement {
  const read = useBranchLead(branchId)
  useRefetchBranchLeadOnFocus(branchId)
  const isDraftStory = storyStatus === 'draft'
  const shared: SectionsProps = {
    branchId,
    settings,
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
      {hasTurns ? (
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
  branchId,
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
          branchId={branchId}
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

function DefinitionSections({
  storyId,
  branchId,
  settings,
  definition,
  active,
  read,
  isDraftStory,
  disabled,
  disabledReason,
}: SectionsProps & { storyId: string; definition: StoryDefinition }) {
  const stored = useMemo(() => toDefinitionDraft(definition), [definition])
  const { draft, edits, edit, reset } = useHeldEdits(stored, { savesSame: savesSameDefinition })
  const dirtyKeys = definitionDirtyKeys(edits, stored)
  const leadless = useLeadlessBranchCount({
    storyId,
    branchId,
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
    flaggedFields: flaggedFieldsFor(definitionFlaggedChanges(dirtyKeys, draft)),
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
          values={STORY_MODES}
          labelOf={(mode) => t(`storySettings:generation.modeOption.${mode}`)}
          value={draft.mode}
          onChange={(mode) => edit(() => ({ mode }))}
          disabled={fieldsDisabled}
          disabledReason={disabledReason}
        />
        <LeadField
          branchId={branchId}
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
          value={draft.narration}
          onChange={(narration) => edit(() => ({ narration }))}
          disabled={fieldsDisabled}
          disabledReason={disabledReason}
        />
      </Group>
      <StoryContent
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

type StoryContentProps = {
  draft: DefinitionDraft
  edit: (change: (draft: DefinitionDraft) => Partial<DefinitionDraft>) => void
  isDraftStory: boolean
  disabled: boolean
  disabledReason: string | undefined
}

function StoryContent({ draft, edit, isDraftStory, disabled, disabledReason }: StoryContentProps) {
  return (
    <Group heading={t('storySettings:generation.content')}>
      {isDraftStory ? null : (
        <WarnBox
          testID="generation-content-notice"
          message={t('storySettings:generation.contentNotice')}
        />
      )}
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
  values,
  labelOf,
  value,
  onChange,
  disabled,
  disabledReason,
}: {
  label: string
  values: readonly T[]
  labelOf: (value: T) => string
  value: T
  onChange: (value: T) => void
  disabled: boolean
  disabledReason: string | undefined
}) {
  return (
    <FormRow label={label}>
      <Select
        mode="segment"
        label={label}
        options={values.map((option) => ({ value: option, label: labelOf(option) }))}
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
