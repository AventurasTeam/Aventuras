import type { ReactElement } from 'react'
import { View } from 'react-native'

import { EntityPicker } from '@/components/compounds/entity-picker'
import { FormRow } from '@/components/compounds/form-row'
import { useLeadWrite } from '@/components/entity/use-lead-write'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { BranchLeadRead } from '@/hooks/use-branch-lead'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

const CHARACTER_ONLY = ['character'] as const

export type LeadFieldProps = {
  /** The branch the field writes, and its lead and characters, read once for the section too. */
  read: BranchLeadRead
  /** The stored definition needs no lead, so the field may clear it. */
  offersNone: boolean
  /** The draft needs a lead: with none on the branch, a line under the field says so. */
  needed: boolean
  /** The tab is shown and the screen focused; an open list closes when it turns false. */
  active: boolean
  disabled: boolean
  disabledReason: string | undefined
}

/** The branch's lead, written as it is picked: it joins no save session. */
export function LeadField({
  read,
  offersNone,
  needed,
  active,
  disabled,
  disabledReason,
}: LeadFieldProps): ReactElement {
  const { status, branchId, lead, characters, retry } = read
  const { pending, set, unset } = useLeadWrite(branchId)
  const leadId = lead?.id ?? null
  const pickable = characters.filter((row) => row.status === 'active' || row.id === leadId)
  const label = t('storySettings:generation.lead')

  if (status === 'failed')
    return (
      <FormRow label={label}>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text size="sm" className="text-danger">
            {t('storySettings:generation.leadFailed')}
          </Text>
          <Button size="sm" variant="secondary" onPress={retry}>
            <Text>{t('storySettings:generation.leadRetry')}</Text>
          </Button>
        </View>
      </FormRow>
    )

  const pick = (id: string | null) => {
    if (id === leadId) return
    void (id === null ? unset() : set(id))
  }

  return (
    <FormRow label={label} hint={t('storySettings:generation.leadHint')}>
      {/* Dimmed, not disabled, while it writes: the closing list hands the trigger its focus back,
          and a disabled one drops it on web. */}
      <View aria-busy={pending} className={cn('gap-1', pending && 'opacity-50')}>
        <EntityPicker
          testID="story-lead"
          label={label}
          value={leadId}
          onChange={pick}
          entities={pickable}
          kinds={CHARACTER_ONLY}
          clearable={false}
          noneLabel={offersNone ? t('storySettings:generation.leadNone') : undefined}
          emptyLabel={t('world:lead.noneActive')}
          placeholder={
            status === 'pending'
              ? t('storySettings:generation.leadLoading')
              : t('storySettings:generation.leadNone')
          }
          // The picker closes an open list as it turns disabled.
          disabled={disabled || status === 'pending' || !active}
          disabledReason={disabled ? disabledReason : undefined}
        />
        {needed && lead === null ? (
          <Text size="sm" className="text-danger">
            {pickable.length === 0
              ? t('storySettings:generation.leadNeededNoneActive')
              : t('storySettings:generation.leadNeeded')}
          </Text>
        ) : null}
      </View>
    </FormRow>
  )
}
