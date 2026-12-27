// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { contrastRatio, themes } from '@/lib/themes'
import { srgbComposite } from '@/lib/themes/core/oklab'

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

const TINT = 0.12
const TONES = [
  { tone: 'warning', fill: '--warning', markSlot: '--warning-text' },
  { tone: 'danger', fill: '--danger', markSlot: '--danger-text' },
] as const
const SURFACES = ['--bg-base', '--bg-raised'] as const

/** `fill` laid over `surface` at the notice's opacity, as the opaque hex contrastRatio takes. */
function tinted(fill: string, surface: string): string {
  const channels = srgbComposite(fill, surface, TINT).map((channel) =>
    Math.round(channel * 255)
      .toString(16)
      .padStart(2, '0'),
  )
  return `#${channels.join('')}`
}

const PAIRS = themes.flatMap(({ id, colors }) =>
  TONES.flatMap(({ tone, fill, markSlot }) =>
    SURFACES.map((surface) => {
      const tint = tinted(colors[fill], colors[surface])
      return {
        theme: id,
        tone,
        surface,
        text: contrastRatio(colors['--fg-primary'], tint),
        mark: contrastRatio(colors[markSlot], tint),
      }
    }),
  ),
)

describe('the 12% tints', () => {
  it.each(PAIRS)('carry primary text in $theme: $tone over $surface', ({ text }) => {
    expect(text).toBeGreaterThanOrEqual(4.5)
  })

  it.each(PAIRS)("carry the tone's mark in $theme: $tone over $surface", ({ mark }) => {
    expect(mark).toBeGreaterThanOrEqual(3)
  })
})

describe('ProbeNotice', () => {
  afterEach(cleanup)

  const draw = (tone: 'warning' | 'danger', children: ReactNode) =>
    render(createElement(ProbeNotice, { tone } as ComponentProps<typeof ProbeNotice>, children))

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

  it('is no live region and has no control of its own', () => {
    const { container } = draw('danger', 'Retrieval failed at capture time.')
    for (const role of ['alert', 'status', 'button', 'link'])
      expect(screen.queryByRole(role)).toBeNull()
    // `aria-live` makes one without a role.
    expect(container.querySelector('[aria-live]')).toBeNull()
  })
})
