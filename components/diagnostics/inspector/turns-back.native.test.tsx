// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { diagnosticsHubStore } from '@/lib/stores'

import { turnsBack } from './turns-back'

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})
// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <output>{children}</output>,
}))

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
})

// Android can cut the last letters of a text sized to its content.
it('gives the subtitle a hair of slack', () => {
  const { Subtitle } = turnsBack
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Subtitle />
    </QueryClientProvider>,
  )
  expect(screen.getByRole('status').textContent).toBe('nothing selected\u200A')
})
