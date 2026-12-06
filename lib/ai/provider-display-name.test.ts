import { describe, expect, it } from 'vitest'

import { defaultProviderDisplayName } from './provider-display-name'

describe('defaultProviderDisplayName', () => {
  it('takes the base name while no provider uses it', () => {
    expect(defaultProviderDisplayName('Anthropic', [])).toBe('Anthropic')
    expect(defaultProviderDisplayName('Anthropic', ['Anthropic (2)'])).toBe('Anthropic')
    expect(defaultProviderDisplayName('Anthropic', ['OpenAI', 'Ollama (local)'])).toBe('Anthropic')
  })

  it('suffixes (2) when the base name is in use', () => {
    expect(defaultProviderDisplayName('Anthropic', ['Anthropic'])).toBe('Anthropic (2)')
  })

  it('counts past every suffix in use', () => {
    expect(defaultProviderDisplayName('Anthropic', ['Anthropic', 'Anthropic (2)'])).toBe(
      'Anthropic (3)',
    )
  })

  it('takes the lowest free suffix', () => {
    expect(defaultProviderDisplayName('Anthropic', ['Anthropic', 'Anthropic (3)'])).toBe(
      'Anthropic (2)',
    )
  })

  it('compares names trimmed and ignoring case', () => {
    expect(defaultProviderDisplayName('Anthropic', [' anthropic '])).toBe('Anthropic (2)')
    expect(defaultProviderDisplayName('Anthropic', ['ANTHROPIC', ' anthropic (2) '])).toBe(
      'Anthropic (3)',
    )
  })

  it('keeps the base name as given', () => {
    expect(defaultProviderDisplayName('OpenAI-compatible', ['openai-compatible'])).toBe(
      'OpenAI-compatible (2)',
    )
  })
})
