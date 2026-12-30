import { Trash2 } from 'lucide-react-native'
import {
  Controller,
  useFieldArray,
  useWatch,
  type Control,
  type UseFormTrigger,
} from 'react-hook-form'
import { View } from 'react-native'

import { NumberInput } from '@/components/compounds/number-input'
import { Button } from '@/components/ui/button'
import { IconAction } from '@/components/ui/icon-action'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { useCardList, type CardForm } from '@/hooks/use-card-list'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { normalizeTerm } from '@/lib/keyword-terms'
import { messageOf } from '@/lib/thrown'
import type { CharacterDraft } from '@/lib/world'

import { issueLabel } from '../world-copy'
import type { Gate } from './fields'

type StackablesEditorProps = Gate &
  CardForm<CharacterDraft> & {
    control: Control<CharacterDraft>
    trigger: UseFormTrigger<CharacterDraft>
  }

/** Quantities as editable rows: counts need direct entry (world.md → Carrying). */
export function StackablesEditor({
  control,
  trigger,
  getValues,
  setValue,
  blocked,
  blockedReason,
}: StackablesEditorProps) {
  const { fields, append, remove } = useFieldArray({ control, name: 'stackables' })
  const rows = useWatch({ control, name: 'stackables' }) ?? []
  const revalidate = () => {
    trigger('stackables').catch((error: unknown) => {
      logger.error('app.world_stackables_revalidate_failed', {
        error: messageOf(error),
      })
    })
  }
  // A save drops an emptied row, so the rows are told apart by their key as stored.
  const { keys, placeOf, write } = useCardList({
    form: { getValues, setValue },
    list: 'stackables',
    slots: fields.map((field) => field.id),
    rows: fields.map((field, index) => rows[index] ?? field),
    identify: (row) => ({ id: null, link: normalizeTerm(row.key) }),
    revalidate,
  })
  return (
    <View className="gap-2" testID="stackables">
      {fields.map((_, index) => {
        const key = rows[index]?.key.trim() ?? ''
        const card = keys[index]!
        return (
          <View key={card} className="flex-row items-start gap-2" testID={`stackable-${index}`}>
            <Controller
              control={control}
              name={`stackables.${index}.key`}
              // Duplicates are whole-array; revalidate every row, not just this leaf.
              rules={{ deps: ['stackables'] }}
              render={({ field: f, fieldState }) => (
                <View className="min-w-0 flex-1 gap-1">
                  <Input
                    value={f.value}
                    onChangeText={write(card, index, 'key', f.onChange, { whole: true })}
                    onBlur={f.onBlur}
                    placeholder={t('world:carrying.stackableKeyPlaceholder')}
                    aria-label={t('world:carrying.stackableKey')}
                    maxLength={40}
                    editable={!blocked}
                    accessibilityHint={blocked ? blockedReason : undefined}
                    aria-invalid={fieldState.error != null}
                  />
                  {fieldState.error != null ? (
                    <Text size="xs" className="text-danger">
                      {issueLabel(fieldState.error.message)}
                    </Text>
                  ) : null}
                </View>
              )}
            />
            <Controller
              control={control}
              name={`stackables.${index}.count`}
              render={({ field: f, fieldState }) => (
                <View className="w-28">
                  <NumberInput
                    value={f.value}
                    onChange={write(card, index, 'count', f.onChange)}
                    label={t('world:carrying.stackableCount')}
                    disabled={blocked}
                    disabledReason={blockedReason}
                    invalid={fieldState.error != null}
                  />
                </View>
              )}
            />
            {/* Centered on the inputs, not on an error line; square so the phone hit slop stays
                inside the parent, where Android can reach it. */}
            <View className="h-control-md w-control-md items-center justify-center">
              <IconAction
                icon={Trash2}
                label={
                  key === ''
                    ? t('world:carrying.removeStackable')
                    : t('world:carrying.removeStackableNamed', { key })
                }
                size="sm"
                variant="destructive"
                disabled={blocked}
                disabledReason={blockedReason}
                onPress={() => {
                  const at = placeOf(card)
                  if (at < 0) return
                  remove(at)
                  revalidate()
                }}
              />
            </View>
          </View>
        )
      })}
      <View className="flex-row">
        <Button
          variant="secondary"
          size="sm"
          disabled={blocked}
          disabledReason={blockedReason}
          onPress={() => append({ key: '', count: 1 })}
        >
          <Text>{t('world:carrying.addStackable')}</Text>
        </Button>
      </View>
    </View>
  )
}
