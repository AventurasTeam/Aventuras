// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { SectionStrip } from './section-strip'

type BoxProps = { children?: ReactNode }

// Their modules ship JSX the unit bundler can't load.
vi.mock('@/components/ui/select', () => ({ Select: () => null }))
vi.mock('@/components/ui/tabs', () => ({
  Tabs: ({ children }: BoxProps) => <div>{children}</div>,
  TabsList: ({ children }: BoxProps) => <div>{children}</div>,
  TabsTrigger: ({ children }: BoxProps) => <button>{children}</button>,
}))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: BoxProps) => <span>{children}</span>,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('@/components/ui/android-label-slack', () => ({ LABEL_SLACK: '~' }))

afterEach(cleanup)

it('ends each label in the slack Android needs', () => {
  render(<SectionStrip value="selected" onValueChange={() => {}} panelId="panel" />)
  expect(screen.getAllByRole('button').map((tab) => tab.textContent)).toEqual([
    'Selected~',
    'Queries~',
    'Entities~',
    'Lore~',
    'Happenings~',
    'Threads~',
    'Chapter summaries~',
  ])
})
