// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Ref } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { useUndoOfTypedTextOnly } from './undo-steps'

afterEach(cleanup)

function Field({ text, type }: { text: string; type: string | undefined }) {
  const ref = useUndoOfTypedTextOnly(text) as unknown as Ref<HTMLInputElement>
  return <input aria-label="field" ref={ref} type={type} value={text} onChange={() => {}} />
}

describe('dropping an input’s undo steps', () => {
  it.each(['text', 'search', 'email', 'password', undefined])(
    'puts its type %s back itself, with no render to do it',
    (type) => {
      const { rerender } = render(<Field text="1800" type={type} />)
      const field = screen.getByLabelText<HTMLInputElement>('field')
      fireEvent.input(field, { target: { value: '700' } })
      const seen: (string | null)[] = []
      const observer = new MutationObserver((records) => {
        seen.push(...records.map(({ oldValue }) => oldValue))
      })
      observer.observe(field, { attributeFilter: ['type'], attributeOldValue: true })
      // One render: React writes the type with the next, and would hide a lost one.
      rerender(<Field text="90" type={type} />)
      seen.push(...observer.takeRecords().map(({ oldValue }) => oldValue))
      const away = type === 'search' ? 'text' : 'search'
      expect(seen.filter((old) => old === away)).toHaveLength(1)
      expect(field.getAttribute('type')).toBe(type ?? null)
    },
  )
})
