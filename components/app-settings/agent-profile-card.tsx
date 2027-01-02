import { CircleAlert } from 'lucide-react-native'
import { useEffect, useId, useState, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { ModelSettingsForm } from '@/components/compounds/model-settings-form'
import { OverflowMenu } from '@/components/compounds/overflow-menu'
import type { OverflowMenuEntry } from '@/components/compounds/overflow-menu-entry'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import { AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { ModelSettingsOwner, ProfileProblem } from '@/lib/ai'
import type { ModelProfile } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { profileFaultReason } from './profile-draft-section'
import {
  profileDraftFault,
  profileFormChange,
  type ProfileCardDraft,
  type ProfileDraftFault,
  type ProfileDraftFields,
} from './profiles-panel-state'

type AgentProfileCardProps = {
  profile: ModelProfile
  draft: ProfileCardDraft
  /** The changed field alone. */
  onDraftChange: (change: Partial<ProfileDraftFields>) => void
  /** The stored profile's first problem; the picker's own tag follows the draft. */
  problem: ProfileProblem | null
  /** `profilesAsDrafted`: the names the draft's name must not clash with. */
  draftedProfiles: readonly ModelProfile[]
  /** The ⋯ entries; none renders no ⋯. */
  menu: readonly OverflowMenuEntry[]
  /** Bumped by the panel to focus the name field; 0 means none yet. */
  focusNameRequest: number
  onOpenProviders: () => void
  onSetWindow: (ref: ModelRef) => void
}

const AGENT_OWNER: ModelSettingsOwner = { kind: 'agent-profile' }

function problemText(problem: ProfileProblem): string {
  switch (problem.kind) {
    case 'no-model':
      return t('settings:profiles.problem.noModel')
    case 'provider-missing':
      return t('settings:profiles.problem.providerMissing')
    case 'key-missing':
      return t('settings:profiles.problem.keyMissing')
    case 'model-not-in-catalog':
      return t('settings:profiles.problem.modelNotInCatalog', { model: problem.modelId })
  }
}

/** A profile card's error line: icon and text, with `open Providers` for a missing key. */
export function ProfileProblemLine({
  problem,
  onOpenProviders,
}: {
  problem: ProfileProblem
  onOpenProviders: () => void
}): ReactElement {
  return (
    <View testID="profile-problem" className="flex-row flex-wrap items-center gap-1.5">
      <Icon as={CircleAlert} size="sm" aria-hidden className="text-danger" />
      <Text size="sm" className="text-danger">
        {problemText(problem)}
      </Text>
      {problem.kind === 'key-missing' ? (
        <Button variant="ghost" size="sm" onPress={onOpenProviders}>
          <Text>{t('settings:profiles.problem.openProviders')}</Text>
        </Button>
      ) : null}
    </View>
  )
}

function nameErrorOf(fault: ProfileDraftFault | null): string | undefined {
  if (fault === null || (fault.kind !== 'name-empty' && fault.kind !== 'name-taken')) {
    return undefined
  }
  return profileFaultReason(fault)
}

/** One agent profile's `AccordionItem`: render it inside an `Accordion` (its `value` = open). */
export function AgentProfileCard({
  profile,
  draft,
  onDraftChange,
  problem,
  draftedProfiles,
  menu,
  focusNameRequest,
  onOpenProviders,
  onSetWindow,
}: AgentProfileCardProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const nameFieldId = useId()

  // Synced during render, so a Rename mounts a fresh name field that takes focus.
  const [nameFocus, setNameFocus] = useState({
    seen: focusNameRequest,
    mountKey: 0,
    pending: false,
  })
  if (focusNameRequest !== nameFocus.seen) {
    setNameFocus(
      focusNameRequest === 0
        ? { ...nameFocus, seen: 0, pending: false }
        : { seen: focusNameRequest, mountKey: nameFocus.mountKey + 1, pending: true },
    )
  }

  // On web the menu the same press closed hands focus back to its trigger a tick later.
  useEffect(() => {
    if (!nameFocus.pending || Platform.OS !== 'web') return
    const timer = setTimeout(() => {
      document.getElementById(nameFieldId)?.focus()
      setNameFocus((current) => ({ ...current, pending: false }))
    }, 0)
    return () => clearTimeout(timer)
  }, [nameFocus.pending, nameFieldId])

  const settleNameFocus = () => {
    if (Platform.OS !== 'web' && nameFocus.pending) setNameFocus({ ...nameFocus, pending: false })
  }

  const nameError = nameErrorOf(
    profileDraftFault(profile, draft, { profiles: draftedProfiles, providers }),
  )

  return (
    <AccordionItem
      testID={`profile-card-${profile.id}`}
      value={profile.id}
      className={cn(
        'mb-3.5 rounded-md border bg-bg-raised',
        problem === null ? 'border-border' : 'border-danger',
      )}
    >
      {/* The menu is the trigger's sibling: the trigger is a button on web, and a control
          nested inside it is invalid markup. */}
      <View className="flex-row items-center gap-2 px-3">
        <View className="min-w-0 flex-1">
          <AccordionTrigger
            aria-label={t('settings:profiles.card.headerLabel', { name: profile.name })}
            className={cn('items-center py-2', isPhone ? 'min-h-touch' : 'min-h-control-md')}
          >
            <View className="min-w-0 flex-1 gap-0.5">
              <Text size="sm" className="font-medium">
                {profile.name}
              </Text>
              {profile.description ? (
                <Text size="xs" variant="muted" numberOfLines={1}>
                  {profile.description}
                </Text>
              ) : null}
            </View>
          </AccordionTrigger>
        </View>
        {menu.length === 0 ? null : (
          <OverflowMenu
            label={t('settings:profiles.card.menuLabel', { name: profile.name })}
            entries={menu}
          />
        )}
      </View>
      {problem === null ? null : (
        <View className="px-3 pb-2">
          <ProfileProblemLine problem={problem} onOpenProviders={onOpenProviders} />
        </View>
      )}

      <AccordionContent className="gap-4 border-t border-border px-3 pt-3">
        <FormRow label={t('settings:profiles.card.name')} required error={nameError}>
          <Input
            key={`name-${nameFocus.mountKey}`}
            nativeID={nameFieldId}
            value={draft.name}
            onChangeText={(name) => onDraftChange({ name })}
            autoFocus={nameFocus.pending}
            onFocus={settleNameFocus}
            accessibilityLabel={t('settings:profiles.card.name')}
            aria-invalid={nameError !== undefined}
          />
        </FormRow>
        <FormRow label={t('settings:profiles.card.description')}>
          <Input
            value={draft.description}
            onChangeText={(description) => onDraftChange({ description })}
            placeholder={t('settings:profiles.card.descriptionPlaceholder')}
            accessibilityLabel={t('settings:profiles.card.description')}
          />
        </FormRow>
        <ModelSettingsForm
          owner={AGENT_OWNER}
          value={draft.form}
          onChange={(form, field) => onDraftChange(profileFormChange(form, field))}
          onSetWindow={onSetWindow}
          testID={`profile-form-${profile.id}`}
        />
      </AccordionContent>
    </AccordionItem>
  )
}
