// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { contrastRatio, themes } from '@/lib/themes'

import { ProbeNotice } from './probe-notice'

// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ AlertCircle: 'circle', AlertTriangle: 'triangle' }))
vi.mock('@/components/ui/icon', async () => {
  const react = await import('react')
  return { Icon: ({ as }: { as: string }) => react.createElement('i', { 'data-glyph': as }) }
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

const channelsOf = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** `fill` laid over `surface` at the notice's opacity. */
function tinted(fill: string, surface: string): string {
  const under = channelsOf(surface)
  const mixed = channelsOf(fill).map((channel, i) =>
    Math.round(channel * TINT + under[i] * (1 - TINT)),
  )
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

const PAIRS = themes.flatMap(({ id, colors }) =>
  (['--warning', '--danger'] as const).flatMap((fill) =>
    (['--bg-base', '--bg-raised'] as const).map((surface) => ({
      theme: id,
      fill,
      surface,
      ratio: contrastRatio(colors['--fg-primary'], tinted(colors[fill], colors[surface])),
    })),
  ),
)

describe("the notice's text on its tint", () => {
  it.each(PAIRS)('reads in $theme: $fill over $surface', ({ ratio }) => {
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })
})

describe('ProbeNotice', () => {
  afterEach(cleanup)

  const draw = (tone: 'warning' | 'danger', children: ReactNode) => {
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
  })

  it('puts a bare string in Text, and leaves other content as it is', () => {
    draw('warning', 'The last capture failed.')
    expect(screen.getByTestId('text').textContent).toBe('The last capture failed.')
    cleanup()

    draw('danger', createElement('p', null, 'Its own content'))
    expect(screen.queryByTestId('text')).toBeNull()
    expect(screen.getByText('Its own content')).toBeDefined()
  })
})
