import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulatedSeat, SimulationEdit, SimulationResult } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { outcomeOf } from './outcome'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'
import { seatsUnder, selectedModel, type SelectedModel } from '../sections/selected-model'

type Types = SimulationResult['types']

/** A result, and the seats `Selected` is handed for it. */
function resultOf(payload: ProbeCapturePayload, edit: SimulationEdit) {
  const outcome = outcomeOf(payload, edit)
  if (outcome.kind !== 'result') throw new Error(`No result: ${outcome.kind}`)
  return { types: outcome.result.types, seats: seatsUnder(outcome) }
}

/** The names the simulator seated, in its own order. */
const seatNames = (types: Types, type: RetrievalType, via: SimulatedSeat['via']): string[] =>
  types[type].selection.filter((seat) => seat.via === via).map((seat) => seat.display_name)

function entryOf(model: SelectedModel, type: RetrievalType) {
  const entry = model.types.find((at) => at.type === type)
  if (entry === undefined) throw new Error(`No entry for ${type}`)
  return entry
}

const tokensIn = (rows: readonly { tokens: number }[]) =>
  rows.reduce((total, row) => total + row.tokens, 0)

describe("Selected over a result's seats", () => {
  it.each([
    'dropTwo',
    'overspend',
    'scoreMoves',
    'liftedUnderTheMinimum',
    'liftedAndSeated',
  ] as const)('lists what the result seated, in its order and with its tokens: %s', (name) => {
    const payload = SIM_CASES[name].payload()
    const { types, seats } = resultOf(payload, SIM_CASES[name].edit)
    const model = selectedModel(payload, seats)

    expect(model.types.map(({ type }) => type)).toEqual(RETRIEVAL_TYPES)
    for (const { type, rows, keywordTokens, tokensUsed, budget } of model.types) {
      const { funnel } = types[type]
      expect(rows.map((row) => row.name)).toEqual(seatNames(types, type, 'ranked'))
      expect([tokensUsed, budget]).toEqual([funnel.tokens_used, funnel.type_budget])
      expect(keywordTokens + tokensIn(rows)).toBe(funnel.tokens_used)
    }

    const alwaysSent = payload.prompt_buffer_tokens + tokensIn(payload.structural_floor)
    const used = RETRIEVAL_TYPES.map((type) => types[type].funnel.tokens_used ?? Number.NaN)
    const retrieved = used.reduce((total, tokens) => total + tokens, 0)
    expect(model).toMatchObject({ alwaysSent, retrieved, total: alwaysSent + retrieved })
  })

  it('leaves out the two rows the edit dropped', () => {
    const { payload, edit } = SIM_CASES.dropTwo
    const captured = entryOf(selectedModel(payload()), 'entities').rows
    const { seats } = resultOf(payload(), edit)
    const left = entryOf(selectedModel(payload(), seats), 'entities').rows
    expect(left).toHaveLength(captured.length - 2)
    expect(captured).toEqual(expect.arrayContaining([...left]))
  })

  it('lists no row the edit lifts under the minimum, and no other figure than the capture has', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { seats } = resultOf(payload(), edit)
    const model = selectedModel(payload(), seats)
    const { rows, tokensUsed } = entryOf(model, 'happenings')
    expect(rows).toHaveLength(39)
    expect(rows.map((row) => row.name)).not.toContain('The oldest vow')
    expect(rows.every((row) => row.tokens > 0)).toBe(true)
    expect([tokensIn(rows), tokensUsed]).toEqual([1494, 1494])
    expect(model.total).toBe(selectedModel(payload()).total)
  })

  it('lists a row the edit lifts from under the cut and seats, at its stored cost', () => {
    const { payload, edit } = SIM_CASES.liftedAndSeated
    const { seats } = resultOf(payload(), edit)
    const [first] = entryOf(selectedModel(payload(), seats), 'happenings').rows
    expect(first).toMatchObject({ name: 'The oldest vow', tokens: 25 })
  })

  it('keeps keyword seats a budget no longer covers', () => {
    const { payload, edit } = SIM_CASES.overspend
    const { types, seats } = resultOf(payload(), edit)
    const model = selectedModel(payload(), seats)
    const overspent = model.types.filter(
      ({ keywordTokens, budget }) => budget !== null && keywordTokens > budget,
    )
    expect(overspent.length).toBeGreaterThan(0)
    const seated = RETRIEVAL_TYPES.flatMap((type) => seatNames(types, type, 'keyword'))
    expect(model.keyword.map((match) => match.name).sort()).toEqual(seated.sort())
  })
})

describe("Selected beside a result's other types", () => {
  it("shows each type's own result, not what it seated at capture", () => {
    const payload = CAPTURES.scored()
    const { seats } = resultOf(payload, { budgets: { entities: 0 } })
    const captured = selectedModel(payload)
    expect(entryOf(captured, 'entities').rows.length).toBeGreaterThan(0)
    const model = selectedModel(payload, seats)
    expect(entryOf(model, 'entities')).toMatchObject({ rows: [], tokensUsed: 0, budget: 0 })
    expect(entryOf(model, 'lore')).toEqual(entryOf(captured, 'lore'))
  })
})
