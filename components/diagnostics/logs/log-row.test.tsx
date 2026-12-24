// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { LogEntry } from '@/lib/diagnostics'

import { LogRow } from './log-row'

vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
// Stubbed: these ship JSX or Flow the unit bundler can't load, and only the viewer's mount matters.
vi.mock('lucide-react-native', () => ({ ChevronDown: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/chip', () => ({
  Chip: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => children,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('@/components/ui/json-block', () => ({ JSONBlock: () => null }))
vi.mock('@/components/compounds/json-viewer', () => ({
  JSONViewer: ({ open }: { open: boolean }) => <div data-testid="viewer" data-open={open} />,
}))

const ENTRY: LogEntry = {
  id: 'log-1',
  emittedAt: 0,
  level: 'warn',
  kind: 'provider.reply_cut_off',
  fields: {},
}

const row = (expanded: boolean) => (
  <LogRow entry={ENTRY} expanded={expanded} onExpandedChange={() => {}} showActionChip={false} />
)

afterEach(cleanup)

describe("the phone row's viewer", () => {
  // A story can't tell a closed Sheet from none at all.
  it('mounts on the first open and stays mounted, so a close animates out', () => {
    const { rerender } = render(row(false))
    expect(screen.queryByTestId('viewer')).toBeNull()

    rerender(row(true))
    expect(screen.getByTestId('viewer').dataset.open).toBe('true')

    rerender(row(false))
    expect(screen.getByTestId('viewer').dataset.open).toBe('false')
  })
})
