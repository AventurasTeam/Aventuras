// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Chip } from './chip'

// RN Web drops hitSlop before the DOM, so this pins what Chip hands its Pressable.
const press = vi.hoisted(() => ({ props: undefined as Record<string, unknown> | undefined }))
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<object>()
  return {
    ...rn,
    Pressable: (props: Record<string, unknown>) => {
      press.props = props
      return null
    },
  }
})
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: 'compact' }) }))
// Stubbed: Text ships JSX the unit bundler can't load.
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => children,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})

afterEach(() => {
  cleanup()
  press.props = undefined
})

describe("a pressable Chip's tap target", () => {
  it.each(['neutral', 'success', 'info', 'warning', 'danger'] as const)(
    'takes the chip hit slop in tone %s',
    (tone) => {
      render(
        <Chip tone={tone} onPress={() => {}}>
          Filter
        </Chip>,
      )

      expect(press.props?.hitSlop).toEqual({ top: 6, bottom: 6, left: 4, right: 4 })
    },
  )
})
