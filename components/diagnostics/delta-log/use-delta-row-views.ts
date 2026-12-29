import { useMemo } from 'react'

import { useDiffOutcomes } from '@/components/history/use-diff-outcomes'
import { warnMistyped } from '@/components/history/use-mistyped-warnings'
import { useMinuteNow } from '@/hooks/use-minute-now'
import type { Delta } from '@/lib/db'
import {
  deltaRowKey,
  hubRefIds,
  humanizeHubDelta,
  type DeltaRowKey,
  type HubDeltaContext,
  type HubDeltaRow,
} from '@/lib/history'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type BranchRow } from '@/lib/stores'

import { useDeltaLookups } from './use-delta-lookups'
import { useEntryLink } from './use-entry-link'

export type DeltaRowView = {
  key: DeltaRowKey
  delta: Delta
  row: HubDeltaRow
  /** The Raw JSON viewer's title. */
  sheetTitle: string
  /** Null: no anchor, or its label didn't resolve. */
  entry: { label: string; open: (() => void) | null } | null
}

const NO_BRANCHES: readonly BranchRow[] = []
const TITLE_BRANCH_MAX = 20

/** A branch name has no length cap, and a long one pushes the time out of the two-line title. */
function titleBranch(name: string): string {
  // Code points, so the cut never leaves half a surrogate pair.
  const points = Array.from(name)
  if (points.length <= TITLE_BRANCH_MAX) return name
  return `${points.slice(0, TITLE_BRANCH_MAX).join('').trimEnd()}…`
}

function sheetTitleOf(row: HubDeltaRow): string {
  const parts = {
    op: t(`history:op.${row.op}`),
    target: row.targetDisplayName,
    time: row.createdAtRelative,
  }
  return row.branchLabel === null
    ? t('diagnostics:deltas.viewerTitle', parts)
    : t('diagnostics:deltas.viewerTitleWithBranch', {
        ...parts,
        branch: titleBranch(row.branchLabel),
      })
}

/** Words the row when it is first drawn: a list mounts a few of its hundreds, and wording is slow. */
function viewOf(
  delta: Delta,
  context: Omit<HubDeltaContext, 'onMistyped'>,
  entry: DeltaRowView['entry'],
): DeltaRowView {
  const { outcome } = context
  const onMistyped = (path: string) => {
    if (outcome?.kind !== 'entry') return
    const found = { entry: outcome.entry, delta, path }
    queueMicrotask(() => warnMistyped(found))
  }
  let worded: HubDeltaRow | undefined
  const rowOf = () => (worded ??= humanizeHubDelta(delta, { ...context, onMistyped }))
  return {
    key: deltaRowKey(delta),
    delta,
    get row() {
      return rowOf()
    },
    get sheetTitle() {
      return sheetTitleOf(rowOf())
    },
    entry,
  }
}

/**
 * One view per delta, in order: at once, then again as its branch's lookups and its diff land.
 * `branchLabels` in a list that spans branches. Memoize `deltas`.
 */
export function useDeltaRowViews(
  deltas: readonly Delta[],
  { branchLabels = false }: { branchLabels?: boolean } = {},
): readonly DeltaRowView[] {
  const outcomes = useDiffOutcomes(deltas)
  const refs = useMemo(() => hubRefIds(deltas, outcomes), [deltas, outcomes])
  const lookups = useDeltaLookups(refs)
  const entryLink = useEntryLink()
  const nowMs = useMinuteNow()
  const branches = diagnosticsHubStore.useHub(({ selection }) =>
    branchLabels && selection.status === 'ready' ? selection.branches : NO_BRANCHES,
  )
  return useMemo(() => {
    const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]))
    return deltas.map((delta) => {
      const { branchId, entryId } = delta
      const held = lookups.get(branchId)
      const context = {
        lookups: held,
        outcome: outcomes.get(deltaRowKey(delta)),
        branchLabel: branchNames.get(branchId) ?? null,
        nowMs,
      }
      const label = entryId === null ? null : (held?.entryLabels.get(entryId) ?? null)
      return viewOf(
        delta,
        context,
        entryId === null || label === null ? null : { label, open: entryLink(branchId, entryId) },
      )
    })
  }, [deltas, outcomes, lookups, entryLink, branches, nowMs])
}
