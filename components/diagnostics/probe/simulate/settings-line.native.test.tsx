// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { SettingsDrift } from './settings-drift'
import { SettingsLine } from './settings-line'

type BoxProps = {
  role?: string
  accessibilityRole?: string
  accessible?: boolean
  accessibilityLabel?: string
  'aria-label'?: string
  importantForAccessibility?: string
  accessibilityElementsHidden?: boolean
  children?: ReactNode
}

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  const Box = (props: BoxProps) => (
    <div
      role={props.role ?? props.accessibilityRole}
      aria-label={props['aria-label'] ?? props.accessibilityLabel}
      data-accessible={props.accessible}
      data-spoken={props.importantForAccessibility}
      data-hidden={props.accessibilityElementsHidden}
    >
      {props.children}
    </div>
  )
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android' },
    View: Box,
    Pressable: Box,
    ScrollView: Box,
  }
})
// Stubbed: the chrome ships JSX or Flow the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ ChevronDown: null, ChevronRight: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))

const DRIFT: SettingsDrift = {
  rows: [
    { key: 'protectedBuffer', name: 'Protected buffer', captured: '10', current: '12' },
    {
      key: 'model',
      name: 'Embedding model',
      captured: 'Xenova/mini',
      current: 'accounts/fireworks/qwen3',
    },
  ],
  storyUnreadable: false,
}

beforeEach(() => {
  render(<SettingsLine drift={DRIFT} open onToggle={() => {}} />)
})
afterEach(cleanup)

const stops = () => Array.from(document.querySelectorAll('[data-accessible="true"]'))

it('is one stop a row, which says which value was captured and which is now', () => {
  expect(stops().map((row) => row.getAttribute('aria-label'))).toEqual([
    'Protected buffer: captured 10, now 12',
    'Embedding model: captured Xenova/mini, now accounts/fireworks/qwen3',
  ])
})

it('gives nothing in the table a role', () => {
  // The toggle's alone.
  expect(Array.from(document.querySelectorAll('[role]'), (el) => el.getAttribute('role'))).toEqual([
    'button',
  ])
})

it('passes over the headings, which each row says for itself', () => {
  const heading = screen.getByText('Setting').closest('[data-spoken="no-hide-descendants"]')
  expect(heading?.textContent).toBe('SettingCapturedNow')
  expect(heading?.getAttribute('data-hidden')).toBe('true')
  expect(heading?.getAttribute('data-accessible')).toBeNull()
})
