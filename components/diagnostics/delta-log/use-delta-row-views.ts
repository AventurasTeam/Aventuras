import { useMemo } from 'react'

import { useDiffOutcomes } from '@/components/history/use-diff-outcomes'
import { useMistypedWarnings, type MistypedRow } from '@/components/history/use-mistyped-warnings'
import type { Delta } from '@/lib/db'
import { deltaRowKey, hubRefIds, humanizeHubDelta, type HubDeltaRow } from '@/lib/history'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type BranchRow } from '@/lib/stores'

import { useDeltaLookups } from './use-delta-lookups'
import { useEntryLink } from './use-entry-link'

export type DeltaRowView = {
  /** `deltaRowKey`. */
  key: string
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
  const branches = diagnosticsHubStore.useHub(({ selection }) =>
    branchLabels && selection.status === 'ready' ? selection.branches : NO_BRANCHES,
  )
  const { views, mistyped } = useMemo(() => {
    const nowMs = Date.now()
    const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]))
    const found: MistypedRow[] = []
    const shown = deltas.map((delta): DeltaRowView => {
      const key = deltaRowKey(delta)
      const held = lookups.get(delta.branchId)
      const outcome = outcomes.get(key)
      const row = humanizeHubDelta(delta, {
        lookups: held,
        outcome,
        branchLabel: branchNames.get(delta.branchId) ?? null,
        nowMs,
        onMistyped: (path) => {
          if (outcome?.kind === 'entry') found.push({ entry: outcome.entry, delta, path })
        },
      })
      const { branchId, entryId } = delta
      const label = entryId === null ? null : (held?.entryLabels.get(entryId) ?? null)
      return {
        key,
        delta,
        row,
        sheetTitle: sheetTitleOf(row),
        entry:
          entryId === null || label === null ? null : { label, open: entryLink(branchId, entryId) },
      }
    })
    return { views: shown, mistyped: found }
  }, [deltas, outcomes, lookups, entryLink, branches])
  useMistypedWarnings(mistyped)
  return views
}
