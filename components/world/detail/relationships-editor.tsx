import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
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
import { ListRow } from '@/components/compounds/list-row'
import { EntityKindIcon } from '@/components/entity/entity-kind-icon'
import { ENTITY_STATUS_TONE } from '@/components/entity/entity-row'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { Input } from '@/components/ui/input'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useCardList, type CardForm } from '@/hooks/use-card-list'
import type { Entity, EntityKind } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { generateId } from '@/lib/ids'
import { messageOf } from '@/lib/thrown'
import type { CharacterDraft } from '@/lib/world'

import { issueLabel, relationshipDescription } from '../world-copy'
import type { Gate } from './fields'

const CHARACTER: readonly EntityKind[] = ['character']

type RelationshipsEditorProps = Gate &
  CardForm<CharacterDraft> & {
    control: Control<CharacterDraft>
    trigger: UseFormTrigger<CharacterDraft>
    /** The pane's character; null while creating. */
    selfId: string | null
    entities: readonly Entity[]
  }

/** world.md → Relationships. Inline cards: the phone picker is a Sheet, and Sheets can't stack. */
export function RelationshipsEditor({
  control,
  trigger,
  getValues,
  setValue,
  selfId,
  entities,
  blocked,
  blockedReason,
}: RelationshipsEditorProps) {
  const { fields, append, remove } = useFieldArray({ control, name: 'relationships' })
  const rows = useWatch({ control, name: 'relationships' }) ?? []
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  // Both characters of a pair key its card by the row id, and a same-kind row switch keeps
  // this editor mounted, so the other character would open on the card left expanded.
  // A create's save only names the character: its cards stay as they are.
  const [openFor, setOpenFor] = useState(selfId)
  if (openFor !== selfId) {
    setOpenFor(selfId)
    if (openFor !== null) setOpen(new Set())
  }
  const revalidate = () => {
    trigger('relationships').catch((error: unknown) => {
      logger.error('app.world_relationships_revalidate_failed', {
        error: messageOf(error),
      })
    })
  }
  const { keys, placeOf, write } = useCardList({
    form: { getValues, setValue },
    list: 'relationships',
    slots: fields.map((field) => field.id),
    // Through `field` too: a just-added row may reach `rows` a render late.
    rows: fields.map((field, index) => rows[index] ?? field),
    identify: (row) => ({ id: row.cardKey, link: row.otherId }),
    revalidate,
  })
  // A key that left the draft (Delete, undo, classifier removal) may return, and must return
  // collapsed. Prune only keys seen before: the one Add just opened is not among them yet.
  const [seen, setSeen] = useState(keys)
  if (keys.length !== seen.length || keys.some((key, i) => key !== seen[i])) {
    setSeen(keys)
    const gone = seen.filter((key) => !keys.includes(key))
    if (gone.some((key) => open.has(key)))
      setOpen((prev) => new Set([...prev].filter((key) => !gone.includes(key))))
  }

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const taken = rows.map((r) => r.otherId).filter((id) => id !== '')
  const exclude = selfId == null ? taken : [selfId, ...taken]

  return (
    <View className="gap-2" testID="relationships">
      {fields.length === 0 ? (
        <Text size="sm" variant="muted">
          {t('world:relationships.empty')}
        </Text>
      ) : null}
      {fields.map((field, index) => {
        const row = rows[index]
        const other = entities.find((e) => e.id === row?.otherId)
        const name =
          other?.name ??
          (row?.otherId ? t('world:entityMissing') : t('world:relationships.unnamed'))
        const key = keys[index]!
        const expanded = open.has(key)
        const status =
          other != null && other.status !== 'active' ? t(`world:status.${other.status}`) : null
        return (
          <View key={key} className="gap-2" testID={`relationship-${index}`}>
            <ListRow
              label={name}
              // The row's name hides the badge from assistive tech, so the name carries it.
              accessibilityLabel={
                status == null
                  ? undefined
                  : t('world:relationships.rowNameWithStatus', { name, status })
              }
              description={relationshipDescription(row?.selfToOther, row?.otherToSelf)}
              leading={<EntityKindIcon kind="character" />}
              // data-model.md → Character-to-character relationships: retired participants are badged.
              meta={
                other != null && status != null ? (
                  <Tag tone={ENTITY_STATUS_TONE[other.status]}>{status}</Tag>
                ) : undefined
              }
              trailing={
                <Icon
                  as={expanded ? ChevronDown : ChevronRight}
                  aria-hidden
                  size="sm"
                  className="text-fg-muted"
                />
              }
              onPress={() => toggle(key)}
            />
            {expanded ? (
              <View className="gap-3 rounded-md border border-border p-3">
                <Controller
                  control={control}
                  name={`relationships.${index}.otherId`}
                  rules={{ deps: ['relationships'] }}
                  render={({ field: f, fieldState }) => (
                    <FormRow
                      label={t('world:relationships.character')}
                      error={issueLabel(fieldState.error?.message)}
                    >
                      <EntityPicker
                        value={f.value === '' ? null : f.value}
                        onChange={(id) =>
                          write(key, index, 'otherId', f.onChange, { whole: true })(id ?? '')
                        }
                        entities={entities}
                        kinds={CHARACTER}
                        excludeIds={exclude}
                        label={t('world:relationships.character')}
                        placeholder={t('world:relationships.characterPlaceholder')}
                        clearable={false}
                        disabled={blocked}
                        disabledReason={blockedReason}
                        aria-invalid={fieldState.error != null}
                      />
                    </FormRow>
                  )}
                />
                <Controller
                  control={control}
                  name={`relationships.${index}.selfToOther`}
                  rules={{ deps: ['relationships'] }}
                  render={({ field: f, fieldState }) => (
                    <FormRow
                      label={t('world:relationships.your')}
                      error={issueLabel(fieldState.error?.message)}
                    >
                      <Input
                        value={f.value}
                        onChangeText={write(key, index, 'selfToOther', f.onChange, { whole: true })}
                        onBlur={f.onBlur}
                        placeholder={t('world:relationships.yourPlaceholder')}
                        aria-label={t('world:relationships.your')}
                        editable={!blocked}
                        accessibilityHint={blocked ? blockedReason : undefined}
                        aria-invalid={fieldState.error != null}
                      />
                    </FormRow>
                  )}
                />
                <Controller
                  control={control}
                  name={`relationships.${index}.otherToSelf`}
                  rules={{ deps: ['relationships'] }}
                  render={({ field: f }) => (
                    <FormRow label={t('world:relationships.their')}>
                      <Input
                        value={f.value}
                        onChangeText={write(key, index, 'otherToSelf', f.onChange, { whole: true })}
                        onBlur={f.onBlur}
                        placeholder={t('world:relationships.theirPlaceholder')}
                        aria-label={t('world:relationships.their')}
                        editable={!blocked}
                        accessibilityHint={blocked ? blockedReason : undefined}
                      />
                    </FormRow>
                  )}
                />
                <View className="flex-row items-center justify-between">
                  <IconAction
                    icon={Trash2}
                    label={t('world:relationships.deleteNamed', { name })}
                    size="sm"
                    variant="destructive"
                    disabled={blocked}
                    disabledReason={blockedReason}
                    onPress={() => {
                      const at = placeOf(key)
                      if (at < 0) return
                      remove(at)
                      revalidate()
                    }}
                  />
                  <Button variant="secondary" size="sm" onPress={() => toggle(key)}>
                    <Text>{t('world:relationships.done')}</Text>
                  </Button>
                </View>
              </View>
            ) : null}
          </View>
        )
      })}
      <ListRow
        label={t('world:relationships.add')}
        leading={<Icon as={Plus} aria-hidden size="sm" />}
        disabled={blocked}
        disabledReason={blockedReason}
        onPress={() => {
          const cardKey = generateId('reldraft')
          setOpen((prev) => new Set(prev).add(cardKey))
          append({ cardKey, otherId: '', selfToOther: '', otherToSelf: '' })
        }}
      />
    </View>
  )
}
