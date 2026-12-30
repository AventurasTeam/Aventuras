// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import type { HistoryRowView } from '@/lib/history'

import { HistoryTabView } from './history-tab-view'

const drawn = vi.hoisted(() => [] as string[])
vi.mock('@/components/compounds/delta-log-row', () => ({
  DeltaLogRow: ({ delta }: { delta: { id: string; createdAtRelative: string } }) => {
    drawn.push(`${delta.id} ${delta.createdAtRelative}`)
    return null
  },
}))
// Stubbed: each reaches native code, which the rows don't need.
vi.mock('@/components/compounds/toolbar', () => ({ Toolbar: () => null }))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/chip', () => ({ Chip: () => null }))
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }))
vi.mock('@/components/ui/spinner', () => ({ Spinner: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

afterEach(cleanup)

const row = (id: string, createdAtRelative: string): HistoryRowView => ({
  id,
  op: 'create',
  source: 'user_edit',
  targetTable: 'entities',
  targetDisplayName: 'Kael',
  fieldPath: null,
  summary: 'Created',
  entry: { label: 'entry #4', id: 'entry_4' },
  createdAtRelative,
  actionId: 'act_1',
})

const ignore = () => {}
const tab = (rows: readonly HistoryRowView[]) => (
  <HistoryTabView
    rows={rows}
    status="ready"
    hasMore={false}
    filtered={false}
    search=""
    onSearchChange={ignore}
    op={null}
    onOpChange={ignore}
    sort="newest"
    onSortChange={ignore}
    onLoadMore={ignore}
    onRetry={ignore}
    onOpenEntry={ignore}
  />
)

// The list isn't virtualized, and a time moves on every minute.
it('draws again only the row that changed', () => {
  const kept = row('d_old', '3h ago')
  const { rerender } = render(tab([row('d_new', '2m ago'), kept]))
  expect(drawn).toEqual(['d_new 2m ago', 'd_old 3h ago'])
  drawn.length = 0

  rerender(tab([row('d_new', '3m ago'), kept]))

  expect(drawn).toEqual(['d_new 3m ago'])
})
