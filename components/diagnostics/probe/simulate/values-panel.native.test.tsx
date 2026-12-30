// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useImperativeHandle, type ReactNode, type Ref } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { ValuesPanel } from './values-panel'
import { CAPTURES } from '../fixtures/captures'

const focus = vi.hoisted(() => vi.fn<() => void>())

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})
// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and the field stands in to
// hear a focus.
vi.mock('lucide-react-native', () => ({ Undo2: null }))
vi.mock('@/components/ui/icon-action', () => ({
  IconAction: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button aria-label={label} onClick={onPress} />
  ),
}))
vi.mock('@/components/compounds/number-input', () => ({
  NumberInput: ({ ref }: { ref?: Ref<{ focus: () => void }> }) => {
    useImperativeHandle(ref, () => ({ focus }))
    return null
  },
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/heading', () => ({ Heading: () => null }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: 'compact' }) }))

afterEach(cleanup)

// A focused field would raise the keyboard over the Sheet.
it('leaves the input alone as `↶` is pressed', () => {
  const { capture_mode: mode, params } = CAPTURES.deep()
  const onRestore = vi.fn<(leaf: string) => void>()
  render(
    <ValuesPanel
      mode={mode}
      params={params}
      draft={{ 'retrievalBudgets.entities': 700 }}
      problems={{}}
      deepOffered
      onSet={() => {}}
      onRestore={onRestore}
      onUseCurrentBudgets={null}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /^Back to the captured/ }))
  expect(onRestore).toHaveBeenCalledExactlyOnceWith('retrievalBudgets.entities')
  expect(focus).not.toHaveBeenCalled()
})
