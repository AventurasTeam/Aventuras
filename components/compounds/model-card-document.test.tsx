// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import ModelCardDocument from './model-card-document'

vi.mock('expo/dom', () => ({}))

function modelCard(hostIsWebView: boolean, accentOverride: string | null) {
  return (
    <ModelCardDocument
      markdown="A model card."
      themeId="default-dark"
      accentOverride={accentOverride}
      hostIsWebView={hostIsWebView}
      linkBase="https://huggingface.co/acme/tiny-embed/"
    />
  )
}

const inlineAccent = () => document.documentElement.style.getPropertyValue('--accent')

afterEach(() => {
  cleanup()
})

describe('ModelCardDocument accentOverride', () => {
  it('hands the override to its own ThemeProvider inside a WebView', () => {
    render(modelCard(true, '#16a34a'))
    expect(inlineAccent()).toBe('#16a34a')
  })

  it('clears the override on a null emission', () => {
    const { rerender } = render(modelCard(true, '#16a34a'))
    rerender(modelCard(true, null))
    expect(inlineAccent()).toBe('')
  })

  it('mounts no provider inline on web, where the root provider already owns the override', () => {
    render(modelCard(false, '#16a34a'))
    expect(inlineAccent()).toBe('')
  })
})
