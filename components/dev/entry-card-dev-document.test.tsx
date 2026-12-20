// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import EntryCardDevDocument from './entry-card-dev-document'

vi.mock('expo/dom', () => ({}))
// The unit project can't load the gallery's chrome, and the cards have their own stories: this
// file pins what the document applies around them.
vi.mock('@/components/compounds/entry-card', () => ({ EntryCard: () => null }))
vi.mock('@/components/ui/heading', () => ({ Heading: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

function devDocument(hostIsWebView: boolean) {
  return (
    <EntryCardDevDocument
      themeId="default-dark"
      accentOverride="#16a34a"
      density="comfortable"
      readerFontScale="xl"
      hostIsWebView={hostIsWebView}
    />
  )
}

const rootStyle = () => document.documentElement.style
const density = () => document.body.getAttribute('data-density')

afterEach(() => {
  cleanup()
  document.body.removeAttribute('data-density')
})

describe('EntryCardDevDocument appearance', () => {
  it('applies the accent override, the density and the font scale it is handed inside a WebView', () => {
    render(devDocument(true))
    expect(rootStyle().getPropertyValue('--accent')).toBe('#16a34a')
    expect(density()).toBe('comfortable')
    expect(rootStyle().getPropertyValue('--reader-font-scale')).toBe('1.4')
  })

  it("mounts no provider inline on web, where the root's stored appearance must show through", () => {
    document.body.setAttribute('data-density', 'regular')
    const { unmount } = render(devDocument(false))
    expect(density()).toBe('regular')
    expect(rootStyle().getPropertyValue('--accent')).toBe('')
    expect(rootStyle().getPropertyValue('--reader-font-scale')).toBe('')

    unmount()

    expect(density()).toBe('regular')
  })
})
