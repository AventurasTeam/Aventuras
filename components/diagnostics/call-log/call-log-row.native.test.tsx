// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'
import type { HttpCall } from '@/lib/diagnostics'

import { CallLogRow } from './call-log-row'

const layout = vi.hoisted(() => ({ tier: 'desktop' as Tier }))
const captured = vi.hoisted(() => ({ entering: undefined as unknown }))

// This project resolves react-native to RN Web, so the native branch needs its platform pinned. The
// View keeps what Android gets and a story can't see: RN Web drops these props before the DOM.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
    View: (props: {
      children?: ReactNode
      role?: string
      accessible?: boolean
      collapsable?: boolean
      accessibilityLabel?: string
    }) => (
      <div
        role={props.role}
        aria-label={props.accessibilityLabel}
        data-accessible={props.accessible}
        data-collapsable={props.collapsable}
      >
        {props.children}
      </div>
    ),
  }
})
vi.mock('react-native-reanimated', async () => {
  const { useState } = await import('react')
  return {
    default: {
      // Reanimated reads `entering` as the view mounts and never again.
      View: (props: { children?: ReactNode; entering?: unknown }) => {
        useState(() => {
          captured.entering = props.entering
        })
        return <div>{props.children}</div>
      },
    },
    FadeIn: { duration: (ms: number) => ({ fadeIn: ms }) },
  }
})
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => layout.tier }))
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
vi.mock('@/components/compounds/json-viewer', () => ({
  JSONViewer: ({ open }: { open: boolean }) => <div data-testid="viewer" data-open={open} />,
}))
vi.mock('./call-log-expansion', () => ({ CallLogExpansion: () => null }))

const REQUEST = {
  id: 'call-1',
  startedAt: 0,
  method: 'POST',
  url: 'https://api.anthropic.com/v1/messages',
  requestHeaders: {},
}
const END = { endedAt: 1840, durationMs: 1840 }
const IN_FLIGHT: HttpCall = { ...REQUEST, state: 'in_flight' }
const COMPLETED: HttpCall = {
  ...REQUEST,
  ...END,
  state: 'completed',
  status: 200,
  responseHeaders: {},
}
const FAILED: HttpCall = { ...REQUEST, ...END, state: 'failed', error: 'fetch failed' }

const row = (call: HttpCall, expanded = false) => (
  <CallLogRow call={call} expanded={expanded} onExpandedChange={() => {}} showActionChip={false} />
)

afterEach(() => {
  cleanup()
  layout.tier = 'desktop'
  captured.entering = undefined
})

describe('the status slot on Android', () => {
  // Flattened, the label is lost; a focus stop inside the trigger drops out of the trigger's name.
  it.each([
    ['a status code', COMPLETED, '200'],
    ['a failure', FAILED, 'Failed'],
  ])("keeps %s's label on a node that is no focus stop", (_, call, name) => {
    render(row(call))

    const mark = screen.getByRole('img', { name })
    expect(mark.dataset.collapsable).toBe('false')
    expect(mark.dataset.accessible).toBeUndefined()
  })

  it('fades a new mark in over 200 ms, and none on mount', () => {
    const { rerender } = render(row(IN_FLIGHT))
    expect(captured.entering).toBeUndefined()

    rerender(row(COMPLETED))
    expect(captured.entering).toEqual({ fadeIn: 200 })

    cleanup()
    render(row(COMPLETED))
    expect(captured.entering).toBeUndefined()
  })
})

describe("the phone row's viewer", () => {
  it('mounts on the first open and stays mounted, so a close animates out', () => {
    layout.tier = 'phone'
    const { rerender } = render(row(COMPLETED))
    expect(screen.queryByTestId('viewer')).toBeNull()

    rerender(row(COMPLETED, true))
    expect(screen.getByTestId('viewer').dataset.open).toBe('true')

    rerender(row(COMPLETED))
    expect(screen.getByTestId('viewer').dataset.open).toBe('false')
  })
})
