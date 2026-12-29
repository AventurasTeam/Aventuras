// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createElement, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { contrastRatio, themes } from '@/lib/themes'

import { tinted } from './fixtures/tinted'
import { ProbeNotice } from './probe-notice'

// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ AlertCircle: 'circle', AlertTriangle: 'triangle' }))
vi.mock('@/components/ui/icon', async () => {
  const react = await import('react')
  return {
    Icon: ({ as, 'aria-hidden': hidden }: { as: string; 'aria-hidden'?: boolean }) =>
      react.createElement('i', { 'data-glyph': as, 'aria-hidden': hidden }),
  }
})
vi.mock('@/components/ui/text', async () => {
  const react = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) =>
      react.createElement('span', { 'data-testid': 'text' }, children),
    TextClassContext: react.createContext<string | undefined>(undefined),
  }
})

const MARK_SLOTS = { '--warning': '--warning-text', '--danger': '--danger-text' } as const

const PAIRS = themes.flatMap(({ id, colors }) =>
  (['--warning', '--danger'] as const).flatMap((fill) =>
    (['--bg-base', '--bg-raised'] as const).map((surface) => {
      const tint = tinted(colors[fill], colors[surface])
      return {
        theme: id,
        fill,
        surface,
        ratio: contrastRatio(colors['--fg-primary'], tint),
        mark: contrastRatio(colors[MARK_SLOTS[fill]], tint),
      }
    }),
  ),
)

describe("the notice's text on its tint", () => {
  it.each(PAIRS)('reads in $theme: $fill over $surface', ({ ratio }) => {
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })

  it.each(PAIRS)("carries the tone's mark in $theme: $fill over $surface", ({ mark }) => {
    expect(mark).toBeGreaterThanOrEqual(3)
  })
})

describe('ProbeNotice', () => {
  afterEach(cleanup)

  const draw = (tone: 'warning' | 'danger', children: string | ReactElement) => {
    // Named, since lint refuses `children` written into createElement's own props.
    const props = { tone, children }
    return render(createElement(ProbeNotice, props))
  }

  it.each([
    ['warning', 'triangle'],
    ['danger', 'circle'],
  ] as const)('tells %s apart by its glyph, not by colour alone', (tone, glyph) => {
    const { container } = draw(tone, 'The last capture failed.')
    const glyphs = Array.from(container.querySelectorAll('[data-glyph]'))
    expect(glyphs.map((drawn) => drawn.getAttribute('data-glyph'))).toEqual([glyph])
    expect(glyphs[0].getAttribute('aria-hidden')).toBe('true')
  })

  it('puts a bare string in Text, and leaves other content as it is', () => {
    draw('warning', 'The last capture failed.')
    expect(screen.getByTestId('text').textContent).toBe('The last capture failed.')
    cleanup()

    draw('danger', createElement('p', null, 'Its own content'))
    expect(screen.queryByTestId('text')).toBeNull()
    expect(screen.getByText('Its own content')).toBeDefined()
  })

  it('takes no loose text beside a value, which native would not draw', () => {
    // JSX's `Failed ({reason})`.
    // @ts-expect-error: the check is the typecheck's.
    const loose: ComponentProps<typeof ProbeNotice>['children'] = ['Failed (', 'init', ')']
    expect(loose).toHaveLength(3)
  })

  it('is no live region and has no control of its own', () => {
    const { container } = draw('danger', 'Retrieval failed at capture time.')
    for (const role of ['alert', 'status', 'button', 'link'])
      expect(screen.queryByRole(role)).toBeNull()
    // `aria-live` makes one without a role.
    expect(container.querySelector('[aria-live]')).toBeNull()
  })
})
