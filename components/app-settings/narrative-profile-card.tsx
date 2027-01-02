import { type ReactElement } from 'react'
import { View } from 'react-native'

import { ModelSettingsForm } from '@/components/compounds/model-settings-form'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import { Heading } from '@/components/ui/heading'
import type { ModelSettingsOwner, ProfileProblem } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { ProfileProblemLine } from './agent-profile-card'
import {
  profileFormChange,
  type ProfileCardDraft,
  type ProfileDraftFields,
} from './profiles-panel-state'

type NarrativeProfileCardProps = {
  draft: ProfileCardDraft
  /** The changed field alone. */
  onDraftChange: (change: Partial<ProfileDraftFields>) => void
  /** The stored profile's first problem; the picker's own tag follows the draft. */
  problem: ProfileProblem | null
  onOpenProviders: () => void
  onSetWindow: (ref: ModelRef) => void
}

const NARRATIVE_OWNER: ModelSettingsOwner = { kind: 'narrative-profile' }

/** The narrative profile, always present and always open; no ⋯, so nothing can delete it. */
export function NarrativeProfileCard({
  draft,
  onDraftChange,
  problem,
  onOpenProviders,
  onSetWindow,
}: NarrativeProfileCardProps): ReactElement {
  return (
    <View
      testID="narrative-profile-card"
      className={cn(
        'gap-4 rounded-md border bg-bg-raised p-3',
        problem === null ? 'border-border' : 'border-danger',
      )}
    >
      <View className="gap-1">
        <Heading level={3} size="sm">
          {t('settings:profiles.narrative.title')}
        </Heading>
        {problem === null ? null : (
          <ProfileProblemLine problem={problem} onOpenProviders={onOpenProviders} />
        )}
      </View>
      <ModelSettingsForm
        owner={NARRATIVE_OWNER}
        value={draft.form}
        onChange={(form, field) => onDraftChange(profileFormChange(form, field))}
        onSetWindow={onSetWindow}
        testID="narrative-profile-form"
      />
    </View>
  )
}
