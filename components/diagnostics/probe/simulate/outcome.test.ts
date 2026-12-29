import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import {
  simulateCapture,
  SimulationRefusedError,
  type SimulationEdit,
  type SimulationRefusal,
} from '@/lib/probe'
import { vectorToBase64 } from '@/lib/probe/vector-codec'

import { outcomeOf, type SimulationOutcome } from './outcome'
import { deepFreeze } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

/** The outcome over the frozen payload, once a copy that a write would change has come through whole. */
function outcomeOn(payload: ProbeCapturePayload, edit: SimulationEdit): SimulationOutcome {
  const copy = structuredClone(payload)
  outcomeOf(copy, edit)
  expect(copy).toEqual(payload)
  return outcomeOf(payload, edit)
}

function thrownBy(payload: ProbeCapturePayload, edit: SimulationEdit): unknown {
  try {
    simulateCapture(payload, edit)
  } catch (error) {
    return error
  }
  throw new Error('the simulator threw nothing')
}

/** One entity's vector is far from unit length, which a replay finds as it takes a cosine. */
const stretched = (): ProbeCapturePayload => {
  const payload = CAPTURES.deep()
  const [first, ...rest] = payload.pools.entities
  const vector = vectorToBase64(new Float32Array(8).fill(1))
  return deepFreeze({
    ...payload,
    pools: { ...payload.pools, entities: [{ ...first, vector }, ...rest] },
  })
}

/** Built past the shape guard, which refuses a pool that is no list. */
const poolless = (): ProbeCapturePayload => {
  const payload = CAPTURES.light()
  return deepFreeze({ ...payload, pools: { ...payload.pools, threads: null as never } })
}

describe('a result', () => {
  it('comes with the ranker values it ran under, the edited ones over the captured', () => {
    const payload = CAPTURES.deep()
    const captured = payload.params.ranker
    const edit: SimulationEdit = {
      budgets: { lore: 900 },
      ranker: { weights: { action: 0.6 }, lambdaDiv: 0.5 },
    }

    expect(outcomeOn(payload, edit)).toEqual({
      kind: 'result',
      result: simulateCapture(payload, edit),
      ranker: { ...captured, lambdaDiv: 0.5, weights: { ...captured.weights, action: 0.6 } },
    })
  })

  it('comes on a light capture too, under the captured values with no edit', () => {
    const payload = CAPTURES.light()
    expect(outcomeOn(payload, {})).toEqual({
      kind: 'result',
      result: simulateCapture(payload, {}),
      ranker: payload.params.ranker,
    })
  })
})

describe('a captured budget the engine refuses', () => {
  it('is named, with nothing edited', () => {
    const { payload, edit } = SIM_CASES.nullBudget
    expect(outcomeOn(payload(), edit)).toStrictEqual({
      kind: 'refused',
      field: 'retrievalBudgets.lore',
    })
  })

  it('gives a result once an edit repairs it', () => {
    const { payload, repair } = SIM_CASES.nullBudget
    expect(outcomeOn(payload(), repair).kind).toBe('result')
  })
})

describe('a capture reads as damaged', () => {
  it.each<[string, () => ProbeCapturePayload, SimulationEdit, ErrorConstructor]>([
    ['a plain Error', SIM_CASES.rowWithoutCost.payload, SIM_CASES.rowWithoutCost.edit, Error],
    ['a RangeError', stretched, {}, RangeError],
    ['a TypeError', poolless, {}, TypeError],
  ])('when the simulator throws %s', (_, payload, edit, kind) => {
    const thrown = thrownBy(payload(), edit)
    expect(thrown).toBeInstanceOf(kind)
    expect(thrown).not.toBeInstanceOf(SimulationRefusedError)

    expect(outcomeOn(payload(), edit)).toStrictEqual({ kind: 'damaged', error: thrown })
  })

  // `Simulate` is disabled on the first, and the panel offers neither of the other two.
  it.each<[string, () => ProbeCapturePayload, SimulationEdit, SimulationRefusal]>([
    ['a failed capture', () => CAPTURES.failedAt('rank_all'), {}, { reason: 'failed-capture' }],
    [
      "an edit a light capture can't answer",
      () => CAPTURES.light(),
      { ranker: { lambdaDiv: 0.5 } },
      { reason: 'light-capture-edit', field: 'ranker.lambdaDiv' },
    ],
    [
      'a ranker value out of range',
      () => CAPTURES.deep(),
      { ranker: { lambdaDiv: 2 } },
      { reason: 'out-of-range', field: 'ranker.lambdaDiv' },
    ],
  ])('when the simulator refuses %s', (_, payload, edit, refusal) => {
    const thrown = thrownBy(payload(), edit)
    expect(thrown).toMatchObject({ refusal })

    expect(outcomeOn(payload(), edit)).toStrictEqual({ kind: 'damaged', error: thrown })
  })
})
