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

function simulated(types: Types, type: RetrievalType) {
  const simulation = types[type]
  if (simulation.status === 'refused') throw new Error(`${type} was refused`)
  return simulation
}

/** The names the simulator seated, in its own order. */
const seatNames = (types: Types, type: RetrievalType, via: SimulatedSeat['via']): string[] =>
  simulated(types, type)
    .selection.filter((seat) => seat.via === via)
    .map((seat) => seat.display_name)

function entryOf(model: SelectedModel, type: RetrievalType) {
  const entry = model.types.find((at) => at.type === type)
  if (entry === undefined) throw new Error(`No entry for ${type}`)
  return entry
}

const tokensIn = (rows: readonly { tokens: number }[]) =>
  rows.reduce((total, row) => total + row.tokens, 0)

const REFUSED = { refused: true, rows: [], tokensUsed: null, budget: null, keywordTokens: 0 }

describe("Selected over a result's seats", () => {
  it.each(['dropTwo', 'overspend', 'scoreMoves', 'liftedUnderTheMinimum'] as const)(
    'lists what the result seated, in its order and with its tokens: %s',
    (name) => {
      const payload = SIM_CASES[name].payload()
      const { types, seats } = resultOf(payload, SIM_CASES[name].edit)
      const model = selectedModel(payload, seats)

      expect(model.types.map(({ type }) => type)).toEqual(RETRIEVAL_TYPES)
      for (const { type, refused, rows, keywordTokens, tokensUsed, budget } of model.types) {
        const { funnel } = simulated(types, type)
        expect(refused).toBe(false)
        expect(rows.map((row) => row.name)).toEqual(seatNames(types, type, 'ranked'))
        expect([tokensUsed, budget]).toEqual([funnel.tokens_used, funnel.type_budget])
        expect(keywordTokens + tokensIn(rows)).toBe(funnel.tokens_used)
      }

      const alwaysSent = payload.prompt_buffer_tokens + tokensIn(payload.structural_floor)
      const used = RETRIEVAL_TYPES.map(
        (type) => simulated(types, type).funnel.tokens_used ?? Number.NaN,
      )
      const retrieved = used.reduce((total, tokens) => total + tokens, 0)
      expect(model).toMatchObject({ alwaysSent, retrieved, total: alwaysSent + retrieved })
    },
  )

  it('leaves out the two rows the edit dropped', () => {
    const { payload, edit } = SIM_CASES.dropTwo
    const captured = entryOf(selectedModel(payload()), 'entities').rows
    const { seats } = resultOf(payload(), edit)
    const left = entryOf(selectedModel(payload(), seats), 'entities').rows
    expect(left).toHaveLength(captured.length - 2)
    expect(captured).toEqual(expect.arrayContaining([...left]))
  })

  // Its cost isn't known, so one listed would draw a made-up figure.
  it('lists no row the edit ranks from under the cut, and no other figure than the capture has', () => {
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

describe('Selected over a refused type', () => {
  it('has no rows and no figure for it, and no total that would leave it out', () => {
    const { payload, edit } = SIM_CASES.refusedOne
    const { types, seats } = resultOf(payload(), edit)
    const model = selectedModel(payload(), seats)
    expect(entryOf(model, 'happenings')).toEqual({ type: 'happenings', ...REFUSED })
    expect(model).toMatchObject({ retrieved: null, total: null })
    expect(model.alwaysSent).toBe(selectedModel(payload()).alwaysSent)
    for (const type of RETRIEVAL_TYPES.filter((at) => at !== 'happenings')) {
      const { refused, rows } = entryOf(model, type)
      expect([refused, rows.map((row) => row.name)]).toEqual([
        false,
        seatNames(types, type, 'ranked'),
      ])
    }
  })

  it("shows the other types' result beside it, not what they seated at capture", () => {
    const payload = CAPTURES.scored()
    const { seats } = resultOf(payload, { budgets: { entities: 0 } })
    const captured = selectedModel(payload)
    expect(entryOf(captured, 'entities').rows.length).toBeGreaterThan(0)
    const model = selectedModel(payload, { ...seats, happenings: 'refused' })
    expect(entryOf(model, 'entities')).toMatchObject({
      refused: false,
      rows: [],
      tokensUsed: 0,
      budget: 0,
    })
    expect(entryOf(model, 'lore')).toEqual(entryOf(captured, 'lore'))
  })

  it("takes the type's seated keyword matches off the list, and no other's", () => {
    const payload = CAPTURES.keyword()
    const captured = selectedModel(payload)
    expect(captured.keyword.map((match) => match.kind)).toEqual(['entity', 'lore'])
    const { seats } = resultOf(payload, {})
    const model = selectedModel(payload, { ...seats, entities: 'refused' })
    expect(model.keyword).toEqual(captured.keyword.filter((match) => match.kind === 'lore'))
    expect(entryOf(model, 'entities')).toEqual({ type: 'entities', ...REFUSED })
    expect(entryOf(model, 'lore')).toEqual(entryOf(captured, 'lore'))
  })

  it('stands with every type refused', () => {
    const { payload, edit } = SIM_CASES.refusedAll
    const { seats } = resultOf(payload(), edit)
    const model = selectedModel(payload(), seats)
    expect(model.types).toEqual(RETRIEVAL_TYPES.map((type) => ({ type, ...REFUSED })))
    expect(model).toMatchObject({ retrieved: null, total: null, anyRanked: true })
  })
})
