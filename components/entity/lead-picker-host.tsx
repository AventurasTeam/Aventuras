import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { EntityPickerRow } from '@/components/compounds/entity-picker'
import { generationGateReason } from '@/components/story-settings/generation-run'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import {
  SearchableOverlayList,
  type Row,
  type Section,
} from '@/components/ui/searchable-overlay-list'
import { Text } from '@/components/ui/text'
import { refreshBranchLead, useBranchLead, type BranchLeadRead } from '@/hooks/use-branch-lead'
import { useOncePerOpening } from '@/hooks/use-once-per-opening'
import type { Entity } from '@/lib/db'
import { t } from '@/lib/i18n'
import { searchTerm } from '@/lib/keyword-terms'
import {
  generationStore,
  isBranchHeld,
  isUserEditBlocked,
  leadPickerStore,
  RERUN_HELD,
} from '@/lib/stores'
import { toast } from '@/lib/toast'
import { byName } from '@/lib/world'

import { useLeadWrite } from './use-lead-write'

/** The root host of the Actions menu's lead picker. Any story's branch will do, open or not. */
export function LeadPickerHost(): ReactElement | null {
  const requested = leadPickerStore.useRequest((request) => request?.branchId ?? null)
  // Kept past the close: the phone's Sheet leaves with its list, which unmounting would drop.
  const [branchId, setBranchId] = useState(requested)
  if (requested !== null && requested !== branchId) setBranchId(requested)
  if (branchId === null) return null
  return <LeadPicker key={branchId} branchId={branchId} open={requested === branchId} />
}

// Every read resolves here, above the overlay: a gorhom Sheet's content sees no outer provider.
function LeadPicker({ branchId, open }: { branchId: string; open: boolean }): ReactElement {
  const client = useQueryClient()
  const { lead, characters, status } = useBranchLead(branchId)
  const { pending, set } = useLeadWrite(branchId)
  const blocked = generationStore.useGeneration((s) => isUserEditBlocked(s.txState, branchId))
  const held = generationStore.useGeneration((s) => isBranchHeld(s.txState, branchId))
  const reason = generationGateReason(blocked, held ? RERUN_HELD : null)
  const claimPick = useOncePerOpening(open)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (open) void refreshBranchLead(client, branchId)
  }, [open, client, branchId])

  // A write still out too: it would drop the press without a word. Only while open: the pick's own
  // write would dim a phone Sheet on its way out.
  const inert = blocked || (pending && open)
  const sections = useMemo((): Section<Entity>[] => {
    const needle = searchTerm(query)
    const rows = characters
      .filter((row) => row.status === 'active' || row.id === lead?.id)
      .filter((row) => needle === '' || searchTerm(row.name).includes(needle))
      .sort(byName)
      .map((row): Row<Entity> => ({ id: row.id, disabled: inert, data: row }))
    return rows.length === 0 ? [] : [{ id: 'characters', rows }]
  }, [characters, lead, query, inert])

  const pick = async ({ data }: Row<Entity>): Promise<void> => {
    if (!claimPick() || data.id === lead?.id) return
    if (await set(data.id)) toast.success(t('world:lead.set', { name: data.name }))
  }

  return (
    <SearchableOverlayList<Entity>
      searchPlacement="in-overlay"
      centered
      open={open}
      onOpenChange={(next) => {
        if (!next) leadPickerStore.closeLeadPicker()
      }}
      ariaLabel={t('world:lead.pickerTitle')}
      searchPlaceholder={t('picker.entitySearch')}
      onQueryChange={setQuery}
      sections={sections}
      selectedRowIds={lead === null ? [] : [lead.id]}
      initialScrollRowId={lead?.id}
      sheetSize="medium"
      autofocusSearch="web-only"
      renderRow={(row) => <LeadPickerRow entity={row.data} reason={reason} />}
      renderEmpty={(activeQuery) => (
        <Text size="sm" variant="muted" className="p-3">
          {emptyCopy(status, activeQuery)}
        </Text>
      )}
      onActivate={(row) => void pick(row)}
    />
  )
}

function LeadPickerRow({ entity, reason }: { entity: Entity; reason: string | undefined }) {
  return (
    // The root grows and the tooltip's box stays inside it: a full-width one would push the list's
    // check past the row's edge.
    <View className="min-w-0 flex-1">
      <ReasonTooltip reason={reason}>
        <View className="w-full gap-0.5">
          <View className="flex-row">
            <EntityPickerRow entity={entity} />
          </View>
          {reason !== undefined && Platform.OS !== 'web' ? (
            <Text size="xs" variant="muted">
              {reason}
            </Text>
          ) : null}
        </View>
      </ReasonTooltip>
    </View>
  )
}

function emptyCopy(status: BranchLeadRead['status'], query: string): string {
  if (status === 'pending') return t('storySettings:generation.leadLoading')
  if (status === 'failed') return t('storySettings:generation.leadFailed')
  return query === '' ? t('world:lead.noneActive') : t('picker.entityNoResults')
}
