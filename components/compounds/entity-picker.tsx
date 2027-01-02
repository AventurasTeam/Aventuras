import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { EntityKindIcon } from '@/components/entity/entity-kind-icon'
import { ENTITY_STATUS_TONE } from '@/components/entity/entity-row'
import {
  SearchableOverlayList,
  type Row,
  type Section,
} from '@/components/ui/searchable-overlay-list'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import type { Entity, EntityKind } from '@/lib/db'
import { t } from '@/lib/i18n'
import { searchTerm } from '@/lib/keyword-terms'
import { collate, compareAge } from '@/lib/list-modules'

import { PickerField } from './picker-field'

type EntityPickerProps = {
  value: string | null
  onChange: (id: string | null) => void
  /** The branch's entities; the surface passes them so the picker reads no store. */
  entities: readonly Entity[]
  kinds: readonly EntityKind[]
  /** Hidden from the list unless one is the current value. */
  excludeIds?: readonly string[]
  label: string
  placeholder: string
  disabled?: boolean
  disabledReason?: string
  clearable?: boolean
  /**
   * Adds a row of this name, which picks null and reads selected while the value is null. It is
   * first, and last once anything is typed, so that Enter takes what was searched for.
   */
  noneLabel?: string
  /** Shown when there is nothing to pick. */
  emptyLabel?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  testID?: string
  /** A muted note after a row's name — an item's current whereabouts, say. */
  rowHint?: (entity: Entity) => string | undefined
  /** Adds a `↗` that opens the picked entity; hidden while the value is empty or dangling. */
  onOpen?: (id: string) => void
}

type PickerRow = { kind: 'none'; label: string } | { kind: 'entity'; entity: Entity }

// Beside entity ids in one list: no `char_<uuid>` id reads like this.
const NONE_ROW_ID = 'entity-picker:none'

const KIND_ORDER: readonly EntityKind[] = ['character', 'location', 'item', 'faction']

function compareEntityRows(a: Entity, b: Entity): number {
  return collate(a.name, b.name) || compareAge(a, b)
}

/** One entity in a picker's list: kind, name, an optional note, and a tag unless it is active. */
export function EntityPickerRow({ entity, hint }: { entity: Entity; hint?: string }): ReactElement {
  return (
    <View className="min-w-0 flex-1 flex-row items-center gap-2">
      <View className="shrink-0">
        <EntityKindIcon kind={entity.kind} />
      </View>
      <View className="min-w-0 flex-1">
        <Text size="sm" className="shrink" numberOfLines={1}>
          {entity.name}
        </Text>
      </View>
      {/* Capped so a long "held by A, B, C" truncates itself, not the name. */}
      {hint ? (
        <View className="min-w-0 max-w-[50%] shrink">
          <Text size="xs" variant="muted" numberOfLines={1}>
            {hint}
          </Text>
        </View>
      ) : null}
      {entity.status !== 'active' ? (
        <View className="shrink-0">
          <Tag tone={ENTITY_STATUS_TONE[entity.status]}>{t(`world:status.${entity.status}`)}</Tag>
        </View>
      ) : null}
    </View>
  )
}

/**
 * Returns an entity id, not a name — two rows can share a name. A `value` absent from
 * `entities` (no FK on the link tables) renders a missing-entity warning, not a placeholder.
 */
export function EntityPicker({
  value,
  onChange,
  entities,
  kinds,
  excludeIds,
  label,
  placeholder,
  disabled,
  disabledReason,
  clearable = true,
  noneLabel,
  emptyLabel,
  'aria-invalid': ariaInvalid,
  testID,
  rowHint,
  onOpen,
}: EntityPickerProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const selected = useMemo(() => entities.find((e) => e.id === value) ?? null, [entities, value])
  const hasValue = value != null
  const missing = hasValue && selected == null

  const sections = useMemo<Section<PickerRow>[]>(() => {
    const needle = searchTerm(query)
    const matches = (name: string) => needle === '' || searchTerm(name).includes(needle)
    const excluded = new Set(excludeIds ?? [])
    const eligible = entities.filter(
      (e) => kinds.includes(e.kind) && (!excluded.has(e.id) || e.id === value) && matches(e.name),
    )
    const byKind = KIND_ORDER.filter((kind) => kinds.includes(kind)).map(
      (kind): Section<PickerRow> => {
        const rows = eligible
          .filter((e) => e.kind === kind)
          .sort(compareEntityRows)
          .map<Row<PickerRow>>((e) => ({ id: e.id, data: { kind: 'entity', entity: e } }))
        if (kinds.length <= 1) return { id: kind, rows }
        const label = t(`world:categories.${kind}`)
        return {
          id: kind,
          header: (
            <Text
              size="xs"
              variant="muted"
              // The section's group carries the label as its name on web; read once.
              aria-hidden={Platform.OS === 'web' ? true : undefined}
              className="px-3 py-1 font-medium uppercase"
            >
              {label}
            </Text>
          ),
          headerLabel: label,
          rows,
        }
      },
    )
    const none: Section<PickerRow>[] =
      noneLabel !== undefined && matches(noneLabel)
        ? [{ id: 'none', rows: [{ id: NONE_ROW_ID, data: { kind: 'none', label: noneLabel } }] }]
        : []
    // Anything typed highlights the first row, which is the one Enter takes.
    const ordered = query === '' ? [...none, ...byKind] : [...byKind, ...none]
    return ordered.filter((section) => section.rows.length > 0)
  }, [entities, kinds, excludeIds, query, value, noneLabel])

  const handleActivate = useCallback(
    (row: Row<PickerRow>) => onChange(row.data.kind === 'none' ? null : row.data.entity.id),
    [onChange],
  )
  const selectedRowId = value ?? (noneLabel === undefined ? undefined : NONE_ROW_ID)

  return (
    <SearchableOverlayList<PickerRow>
      searchPlacement="in-overlay"
      searchPlaceholder={t('picker.entitySearch')}
      onQueryChange={setQuery}
      sections={sections}
      open={open}
      onOpenChange={setOpen}
      selectedRowIds={selectedRowId === undefined ? undefined : [selectedRowId]}
      initialScrollRowId={selectedRowId}
      sheetSize="medium"
      matchTriggerWidth
      ariaLabel={label}
      renderTrigger={(trigger) => (
        <PickerField
          {...trigger}
          hasValue={hasValue}
          valueText={selected?.name ?? (missing ? t('picker.entityMissing') : undefined)}
          placeholder={placeholder}
          label={label}
          disabled={disabled}
          disabledReason={disabledReason}
          aria-invalid={ariaInvalid}
          testID={testID}
          onClear={clearable ? () => onChange(null) : undefined}
          openLabel={
            onOpen == null ? undefined : t('picker.open', { name: selected?.name ?? label })
          }
          onOpen={onOpen == null || selected == null ? undefined : () => onOpen(selected.id)}
        >
          {!hasValue ? null : selected != null ? (
            <View className="min-w-0 flex-1 flex-row items-center gap-2">
              <View className="shrink-0">
                <EntityKindIcon kind={selected.kind} className="h-4 w-4" />
              </View>
              <Text size="sm" numberOfLines={1} className="shrink">
                {selected.name}
              </Text>
              {/* data-model.md → Lifecycle on retirement: UI badges retired participants. */}
              {selected.status !== 'active' ? (
                <View className="shrink-0">
                  <Tag tone={ENTITY_STATUS_TONE[selected.status]}>
                    {t(`world:status.${selected.status}`)}
                  </Tag>
                </View>
              ) : null}
            </View>
          ) : (
            <View className="min-w-0 flex-1 flex-row items-center">
              <Tag tone="warning">
                <Text size="xs">⚠ {t('picker.entityMissing')}</Text>
              </Tag>
            </View>
          )}
        </PickerField>
      )}
      renderRow={(row) =>
        row.data.kind === 'none' ? (
          <View className="min-w-0 flex-1 flex-row items-center">
            <Text size="sm" numberOfLines={1}>
              {row.data.label}
            </Text>
          </View>
        ) : (
          <EntityPickerRow entity={row.data.entity} hint={rowHint?.(row.data.entity)} />
        )
      }
      renderEmpty={(activeQuery) => (
        <Text size="sm" variant="muted" className="p-3">
          {activeQuery ? t('picker.entityNoResults') : (emptyLabel ?? t('picker.entityNone'))}
        </Text>
      )}
      onActivate={handleActivate}
    />
  )
}

export type { EntityPickerProps }
