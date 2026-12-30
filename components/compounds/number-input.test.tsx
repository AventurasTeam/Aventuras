// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NumberInput } from './number-input'

afterEach(cleanup)

describe("NumberInput's opening text", () => {
  // JavaScript writes a number under 0.000001 with an exponent, which the field refuses to read.
  it.each([
    [1e-7, '0.0000001'],
    [1.5e-7, '0.00000015'],
    [-1e-7, '-0.0000001'],
    [0.000001, '0.000001'],
    [0.25, '0.25'],
    [12, '12'],
  ])('writes %f out in digits it can read back', (value, text) => {
    render(<NumberInput value={value} onChange={vi.fn()} label="Decay" integer={false} />)
    const field = screen.getByLabelText<HTMLInputElement>('Decay')
    expect(field.value).toBe(text)
    expect(field.getAttribute('aria-invalid')).not.toBe('true')
  })
})
