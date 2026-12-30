import {
  Controller,
  useFieldArray,
  useWatch,
  type Control,
  type UseFormTrigger,
} from 'react-hook-form'
import { View } from 'react-native'

import { EntityPicker } from '@/components/compounds/entity-picker'
import { FormRow } from '@/components/compounds/form-row'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { useCardList, type CardForm } from '@/hooks/use-card-list'
import type { Entity, EntityKind } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { HappeningDraft } from '@/lib/plot'

import { LinkCard, revalidateLinks } from './link-card'
import { issueLabel } from './plot-copy'

const ALL_KINDS: readonly EntityKind[] = ['character', 'location', 'item', 'faction']

export type InvolvementsEditorProps = CardForm<HappeningDraft> & {
  control: Control<HappeningDraft>
  trigger: UseFormTrigger<HappeningDraft>
  entities: readonly Entity[]
  blocked: boolean
  blockedReason?: string
  /** The row's entity opens in World. */
  onOpenEntity: (entity: Entity) => void
}

// plot.md → Happenings side → Involvements: kind-aware entity picker plus free-form role.
export function InvolvementsEditor({
  control,
  trigger,
  getValues,
  setValue,
  entities,
  blocked,
  blockedReason,
  onOpenEntity,
}: InvolvementsEditorProps) {
  const { fields, append, remove } = useFieldArray({ control, name: 'involvements' })
  const rows = useWatch({ control, name: 'involvements' }) ?? []
  const taken = rows.map((r) => r.entityId).filter((id) => id !== '')
  const revalidate = () => revalidateLinks(trigger, 'involvements')
  const { keys, placeOf, write } = useCardList({
    form: { getValues, setValue },
    list: 'involvements',
    slots: fields.map((field) => field.id),
    // `field.id` is the form's own, so a row not yet in `rows` has no stored one.
    rows: fields.map((field, index) => rows[index] ?? { ...field, id: null }),
    identify: (row) => ({ id: row.id, link: row.entityId }),
    revalidate,
  })

  return (
    <View className="gap-4">
      {fields.length === 0 ? (
        <EmptyState
          title={t('plot:involvements.empty')}
          subtext={t('plot:involvements.emptyBody')}
        />
      ) : null}
      {fields.map((field, index) => {
        const entity = entities.find((e) => e.id === rows[index]?.entityId)
        const key = keys[index]!
        return (
          <LinkCard
            key={key}
            list="involvements"
            testID={`involvement-${index}`}
            entity={entity}
            blocked={blocked}
            blockedReason={blockedReason}
            onOpenEntity={onOpenEntity}
            onRemove={() => {
              const at = placeOf(key)
              if (at < 0) return
              remove(at)
              revalidate()
            }}
          >
            <Controller
              control={control}
              name={`involvements.${index}.entityId`}
              // Cross-row duplicates are whole-array; plain onChange revalidates only this
              // leaf, leaving another row's stale `duplicateEntity` error in place.
              rules={{ deps: ['involvements'] }}
              render={({ field: f, fieldState }) => (
                <FormRow
                  label={t('plot:fields.entity')}
                  error={issueLabel(fieldState.error?.message)}
                >
                  <EntityPicker
                    value={f.value === '' ? null : f.value}
                    onChange={(id) =>
                      write(key, index, 'entityId', f.onChange, { whole: true })(id ?? '')
                    }
                    entities={entities}
                    kinds={ALL_KINDS}
                    excludeIds={taken.filter((id) => id !== f.value)}
                    label={t('plot:fields.entity')}
                    placeholder={t('plot:fields.entityPlaceholder')}
                    disabled={blocked}
                    disabledReason={blockedReason}
                    clearable={false}
                    aria-invalid={fieldState.invalid}
                  />
                </FormRow>
              )}
            />
            <Controller
              control={control}
              name={`involvements.${index}.role`}
              render={({ field: f }) => (
                <FormRow label={t('plot:fields.role')}>
                  <Input
                    value={f.value}
                    onChangeText={write(key, index, 'role', f.onChange)}
                    placeholder={t('plot:fields.rolePlaceholder')}
                    editable={!blocked}
                    accessibilityHint={blocked ? blockedReason : undefined}
                    aria-label={t('plot:fields.role')}
                  />
                </FormRow>
              )}
            />
          </LinkCard>
        )
      })}
      <Button
        variant="secondary"
        size="sm"
        disabled={blocked}
        disabledReason={blockedReason}
        onPress={() => append({ id: null, entityId: '', role: '' })}
      >
        <Text>{t('plot:involvements.add')}</Text>
      </Button>
    </View>
  )
}
