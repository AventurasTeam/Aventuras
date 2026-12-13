// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { useEffect, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { __addTestUiLanguage, __resetUiLanguages, appliedUiLanguage, i18n, t } from '@/lib/i18n'

import { ReaderLanguageGate } from './reader-language-gate'

const events: string[] = []

// The first render is what sticks: nothing re-renders the reader's chrome on a language change.
function Chrome(): null {
  events.push(`render ${i18n.language} ${t('common:languageName')}`)
  return null
}

// Stands in for ReaderDocument, whose first-paint signal is an effect of the gate's parent.
function Host({ uiLanguage }: { uiLanguage: string }): ReactElement {
  useEffect(() => {
    events.push('first paint')
  }, [])
  return (
    <ReaderLanguageGate uiLanguage={uiLanguage}>
      <Chrome />
    </ReaderLanguageGate>
  )
}

beforeEach(() => {
  events.length = 0
  __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
})

afterEach(() => {
  cleanup()
  __resetUiLanguages()
})

describe('ReaderLanguageGate', () => {
  it("renders its children in the host's language from their first render", () => {
    expect(appliedUiLanguage()).toBe('en')

    render(<Host uiLanguage="de" />)

    expect(events[0]).toBe('render de Deutsch')
    expect(appliedUiLanguage()).toBe('de')
  })

  it('lets the first-paint effect fire only after the children have rendered', () => {
    render(<Host uiLanguage="de" />)

    expect(events).toEqual(['render de Deutsch', 'first paint'])
  })

  it('applies a later language the host hands it', () => {
    const { rerender } = render(<Host uiLanguage="de" />)

    rerender(<Host uiLanguage="en" />)

    expect(appliedUiLanguage()).toBe('en')
    expect(i18n.language).toBe('en')
  })

  it('runs a code no bundle has in English', () => {
    const { rerender } = render(<Host uiLanguage="de" />)

    rerender(<Host uiLanguage="zz" />)

    expect(appliedUiLanguage()).toBe('en')
    expect(i18n.language).toBe('en')
  })
})
