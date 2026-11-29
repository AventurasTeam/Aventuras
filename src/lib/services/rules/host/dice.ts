import type { D20Roll, Rng, RollMod } from './types'

export interface DiceTerm {
  count: number
  sides: number
  /** -1 for a subtracted term. */
  sign: 1 | -1
}

export interface DiceExpression {
  terms: DiceTerm[]
  constant: number
}

const MAX_DICE = 100
const MAX_SIDES = 1000
const TERM = /^(\d*)d(\d+)$/

/** `"2d6+1d4-1"`, `"d20"`, `"3"`. Null for anything else, including absurd sizes. */
export function parseDice(text: string): DiceExpression | null {
  const compact = text.replace(/\s+/g, '').toLowerCase()
  if (!compact || !/^[+-]?[\dd]+([+-][\dd]+)*$/.test(compact)) return null

  const expression: DiceExpression = { terms: [], constant: 0 }
  for (const part of compact.match(/[+-]?[^+-]+/g) ?? []) {
    const sign: 1 | -1 = part.startsWith('-') ? -1 : 1
    const body = part.replace(/^[+-]/, '')
    const die = TERM.exec(body)
    if (die) {
      const count = die[1] === '' ? 1 : Number(die[1])
      const sides = Number(die[2])
      if (count < 1 || count > MAX_DICE || sides < 2 || sides > MAX_SIDES) return null
      expression.terms.push({ count, sides, sign })
    } else if (/^\d+$/.test(body)) {
      expression.constant += sign * Number(body)
    } else {
      return null
    }
  }
  return expression
}

export function rollDie(sides: number, rng: Rng): number {
  return Math.floor(rng() * sides) + 1
}

export interface DiceResult {
  total: number
  rolls: number[]
}

export function rollDice(expression: DiceExpression, rng: Rng): DiceResult {
  const rolls: number[] = []
  let total = expression.constant
  for (const term of expression.terms) {
    for (let i = 0; i < term.count; i++) {
      const value = rollDie(term.sides, rng)
      rolls.push(value)
      total += term.sign * value
    }
  }
  return { total, rolls }
}

/** Advantage and disadvantage cancel whatever their counts, as in 5e. */
export function rollD20(mods: readonly RollMod[], rng: Rng): D20Roll {
  const advantage = mods.some((m) => m.type === 'advantage')
  const disadvantage = mods.some((m) => m.type === 'disadvantage')
  const mode = advantage === disadvantage ? 'normal' : advantage ? 'advantage' : 'disadvantage'
  const rerollOnes = mods.some((m) => m.type === 'reroll-ones')

  let rerolled = false
  const throwOne = () => {
    const value = rollDie(20, rng)
    if (value !== 1 || !rerollOnes) return value
    rerolled = true
    return rollDie(20, rng)
  }

  const dice = mode === 'normal' ? [throwOne()] : [throwOne(), throwOne()]
  const kept = mode === 'disadvantage' ? Math.min(...dice) : Math.max(...dice)
  const bonus = mods.reduce((sum, m) => (m.type === 'bonus' ? sum + m.amount : sum), 0)
  const crits = mods.some((m) => m.type === 'natural-crits')
  const crit = !crits ? null : kept === 20 ? 'success' : kept === 1 ? 'failure' : null

  return { dice, kept, mode, rerolled, bonus, crit }
}

export const cryptoRng: Rng = () => {
  const buffer = new Uint32Array(1)
  crypto.getRandomValues(buffer)
  return buffer[0] / 2 ** 32
}

/** Deterministic, for tests and replays: mulberry32. */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
