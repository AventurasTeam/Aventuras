// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NumberInput } from '@/components/compounds/number-input'
import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulationEdit } from '@/lib/probe'
import { EMPTY_SIMULATION, type PanelLeaf, type ProbeSimulation } from '@/lib/stores'

import { draftProblems, shownValue, withLeafSet } from './simulate-edit'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

vi.mock('@/lib/density', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDensity: () => ({ resolved: 'regular' }),
}))

afterEach(() => {
  cleanup()
})

type TypedCase = {
  over: string
  leaf: PanelLeaf
  integer: boolean
  payload: () => ProbeCapturePayload
  /** What the field reads before anything is typed. */
  shown: string
  typed: string
  applied: (edit: SimulationEdit) => number | undefined
}

const kwBoost = (edit: SimulationEdit) => edit.ranker?.kwBoost

const CASES: TypedCase[] = [
  {
    over: 'a captured 0.1',
    leaf: 'ranker.kwBoost',
    integer: false,
    payload: CAPTURES.deep,
    shown: '0.1',
    typed: '-0.5',
    applied: kwBoost,
  },
  {
    over: 'a captured 0',
    leaf: 'ranker.kwBoost',
    integer: false,
    payload: () => buildFixtureCapture({ mode: 'deep', ranker: { kwBoost: 0 } }),
    shown: '0',
    typed: '-0.5',
    applied: kwBoost,
  },
  {
    over: 'a captured budget of 0',
    leaf: 'retrievalBudgets.lore',
    integer: true,
    payload: () => buildFixtureCapture({ mode: 'deep', budgets: { lore: 0 } }),
    shown: '0',
    typed: '-05',
    applied: (edit) => edit.budgets?.lore,
  },
]

describe('a negative number typed into a panel field', () => {
  it.each(CASES)(
    'keeps every key of $typed over $over, is marked, and applies no positive value',
    ({ leaf, integer, payload: build, shown, typed, applied }) => {
      const payload = build()
      let step: ProbeSimulation = EMPTY_SIMULATION
      function Field() {
        const [held, setHeld] = useState(step)
        return (
          <NumberInput
            label="Panel field"
            integer={integer}
            value={shownValue(payload.params, held.draft, leaf)}
            onChange={(value) => {
              step = withLeafSet(step, payload, leaf, value)
              setHeld(step)
            }}
          />
        )
      }
      render(<Field />)
      const field = screen.getByLabelText<HTMLInputElement>('Panel field')
      expect(field.value).toBe(shown)

      fireEvent.change(field, { target: { value: '' } })
      // One key at a time onto what the field holds, so a rewritten field carries on rewritten.
      for (const [i, key] of [...typed].entries()) {
        fireEvent.change(field, { target: { value: field.value + key } })
        expect(field.value).toBe(typed.slice(0, i + 1))
        // Nothing applied yet, or the 0 of "-0" without its sign.
        expect(applied(step.applied) ?? 0).toBe(0)
      }
      expect(draftProblems(payload, step.draft)).toEqual({ [leaf]: 'range' })
    },
  )
})
