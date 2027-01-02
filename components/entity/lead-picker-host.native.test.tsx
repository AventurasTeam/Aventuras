// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SearchableOverlayListProps } from '@/components/ui/searchable-overlay-list'
import { createQueryClient } from '@/lib/cache'
import type { Entity } from '@/lib/db'
import { generationStore, leadPickerStore, resetAllStores, type RunState } from '@/lib/stores'

import { LeadPickerHost } from './lead-picker-host'

const KAEL = { id: 'char_kael', kind: 'character', name: 'Kael', status: 'active' } as Entity

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})
// Stubbed: each ships native code or JSX the unit bundler can't load, and none is under test.
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('@/components/compounds/entity-picker', () => ({
  EntityPickerRow: ({ entity }: { entity: Entity }) => <span>{entity.name}</span>,
}))
vi.mock('@/components/ui/searchable-overlay-list', () => ({
  SearchableOverlayList: ({ sections, renderRow }: SearchableOverlayListProps<Entity>): ReactNode =>
    sections
      .flatMap((section) => section.rows)
      .map((row) => (
        <div key={row.id}>{renderRow(row, { highlighted: false, selected: false })}</div>
      )),
}))
vi.mock('@/hooks/use-branch-lead', () => ({
  useBranchLead: () => ({ status: 'ready', lead: null, characters: [KAEL], retry: () => {} }),
  refreshBranchLead: async () => {},
}))
vi.mock('./use-lead-write', () => ({
  useLeadWrite: () => ({ pending: false, set: async () => true, unset: async () => true }),
}))

const TURN: RunState = {
  runId: 'run_turn',
  kind: 'per-turn',
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId: 'act_turn',
  storyId: 'story_1',
  branchId: 'br_1',
  abortController: new AbortController(),
  currentPhase: 'narrative',
  intermediates: {},
  terminal: Promise.resolve(),
  resolveTerminal: () => {},
}
const REASON = 'Generation is in flight. Cancel to edit.'

beforeEach(() => resetAllStores())
afterEach(cleanup)

describe('a picker row on native, which has no tooltip', () => {
  it('says under the name why it is disabled, until the run ends', () => {
    generationStore.startRun(TURN)
    leadPickerStore.openLeadPicker({ branchId: 'br_1' })
    render(
      <QueryClientProvider client={createQueryClient()}>
        <LeadPickerHost />
      </QueryClientProvider>,
    )
    expect(screen.getByText('Kael')).toBeTruthy()
    expect(screen.getByText(REASON)).toBeTruthy()

    act(() => generationStore.finishRun(TURN.runId))
    expect(screen.getByText('Kael')).toBeTruthy()
    expect(screen.queryByText(REASON)).toBeNull()
  })
})
