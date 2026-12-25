import type { DeltaLogScope } from '@/lib/history'
import type { DeltaLogSlot, HubSelection } from '@/lib/stores'

/** What the tab reads, null while no story is ready. */
export function deltaLogScopeOf(
  scope: DeltaLogSlot['scope'],
  selection: HubSelection,
): DeltaLogScope | null {
  if (selection.status !== 'ready') return null
  return scope === 'all'
    ? { kind: 'story', branchIds: selection.branches.map((branch) => branch.id) }
    : { kind: 'branch', branchId: selection.branchId }
}

export function branchIdsOf(scope: DeltaLogScope): readonly string[] {
  return scope.kind === 'branch' ? [scope.branchId] : scope.branchIds
}
