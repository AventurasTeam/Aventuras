import type { ReactElement } from 'react'

import { Select } from '@/components/ui/select'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'

import { EMPTY_MARK } from './format'

/** The hub's branch Select over the ready selection: disabled, with no branch shown, until a story is ready. */
export function HubBranchPicker({ size = 'sm' }: { size?: 'xs' | 'sm' | 'md' }): ReactElement {
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  const ready = selection.status === 'ready' ? selection : null
  return (
    <Select
      mode="dropdown"
      size={size}
      label={t('diagnostics:selector.branch')}
      placeholder={EMPTY_MARK}
      options={ready?.branches.map((branch) => ({ value: branch.id, label: branch.name })) ?? []}
      value={ready?.branchId}
      onValueChange={(branchId) => diagnosticsHubStore.pickBranch(branchId)}
      disabled={ready == null}
    />
  )
}
