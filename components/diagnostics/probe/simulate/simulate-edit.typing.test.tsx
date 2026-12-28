// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NumberInput } from '@/components/compounds/number-input'
import { EMPTY_SIMULATION, type ProbeSimulation } from '@/lib/stores'

import { draftProblems, shownValue, withLeafSet } from './simulate-edit'
import { CAPTURES } from '../fixtures/captures'

vi.mock('@/lib/density', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDensity: () => ({ resolved: 'regular' }),
}))

afterEach(() => {
  cleanup()
})

const LEAF = 'ranker.kwBoost'

describe('a negative fraction typed into a panel field', () => {
  it('keeps every key, is marked, and applies no positive value', () => {
    const payload = CAPTURES.deep()
    let step: ProbeSimulation = EMPTY_SIMULATION
    function Field() {
      const [held, setHeld] = useState(step)
      return (
        <NumberInput
          label="Keyword boost"
          integer={false}
          value={shownValue(payload.params, held.draft, LEAF)}
          onChange={(value) => {
            step = withLeafSet(step, payload, LEAF, value)
            setHeld(step)
          }}
        />
      )
    }
    render(<Field />)
    const field = screen.getByLabelText<HTMLInputElement>('Keyword boost')
    expect(field.value).toBe('0.1')

    fireEvent.change(field, { target: { value: '' } })
    // One key at a time onto what the field holds, so a rewritten field carries on rewritten.
    for (const [key, text] of [
      ['-', '-'],
      ['0', '-0'],
      ['.', '-0.'],
      ['5', '-0.5'],
    ]) {
      fireEvent.change(field, { target: { value: field.value + key } })
      expect(field.value).toBe(text)
      expect(step.applied.ranker?.kwBoost).not.toBe(0.5)
    }
    expect(draftProblems(payload, step.draft)).toEqual({ [LEAF]: 'range' })
  })
})
