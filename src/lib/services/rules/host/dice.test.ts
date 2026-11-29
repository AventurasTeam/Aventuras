import { describe, expect, it } from 'vitest'
import { parseDice, rollD20, rollDice, seededRng } from './dice'
import { d20Faces } from './testing'

describe('parseDice', () => {
  it('reads dice, constants and subtraction', () => {
    expect(parseDice('2d6+1d4-1')).toEqual({
      terms: [
        { count: 2, sides: 6, sign: 1 },
        { count: 1, sides: 4, sign: 1 },
      ],
      constant: -1,
    })
    expect(parseDice('d20')).toEqual({ terms: [{ count: 1, sides: 20, sign: 1 }], constant: 0 })
    expect(parseDice(' 1D8 + 3 ')).toEqual({
      terms: [{ count: 1, sides: 8, sign: 1 }],
      constant: 3,
    })
    expect(parseDice('5')).toEqual({ terms: [], constant: 5 })
  })

  it('refuses what is not dice', () => {
    for (const text of ['', 'fireball', '2d', 'd', '1d1', '0d6', '101d6', '1d6++2', 'dd6']) {
      expect(parseDice(text), text).toBeNull()
    }
  })
})

describe('rollDice', () => {
  it('stays within the expression bounds and is deterministic for a seed', () => {
    const expression = parseDice('3d6+2')!
    const rng = seededRng(7)
    for (let i = 0; i < 200; i++) {
      const { total, rolls } = rollDice(expression, rng)
      expect(rolls).toHaveLength(3)
      expect(total).toBeGreaterThanOrEqual(5)
      expect(total).toBeLessThanOrEqual(20)
    }
    expect(rollDice(expression, seededRng(1))).toEqual(rollDice(expression, seededRng(1)))
  })
})

describe('rollD20', () => {
  const source = 'test'

  it('rolls one die with no modifiers', () => {
    expect(rollD20([], d20Faces(13))).toEqual({
      dice: [13],
      kept: 13,
      mode: 'normal',
      rerolled: false,
      bonus: 0,
      crit: null,
    })
  })

  it('keeps the higher die with advantage and the lower with disadvantage', () => {
    expect(rollD20([{ type: 'advantage', source }], d20Faces(4, 17)).kept).toBe(17)
    expect(rollD20([{ type: 'disadvantage', source }], d20Faces(4, 17)).kept).toBe(4)
  })

  it('cancels advantage against disadvantage however many of each', () => {
    const roll = rollD20(
      [
        { type: 'advantage', source },
        { type: 'advantage', source },
        { type: 'disadvantage', source },
      ],
      d20Faces(9),
    )
    expect(roll.mode).toBe('normal')
    expect(roll.dice).toEqual([9])
  })

  it('rerolls a natural 1 once when told to', () => {
    const roll = rollD20([{ type: 'reroll-ones', source }], d20Faces(1, 1))
    expect(roll).toMatchObject({ dice: [1], kept: 1, rerolled: true })
    expect(rollD20([{ type: 'reroll-ones', source }], d20Faces(1, 12)).kept).toBe(12)
  })

  it('sums bonuses', () => {
    const roll = rollD20(
      [
        { type: 'bonus', amount: 2, source },
        { type: 'bonus', amount: -1, source },
      ],
      d20Faces(10),
    )
    expect(roll.bonus).toBe(1)
  })

  it('marks crits only when a module turns them on', () => {
    expect(rollD20([], d20Faces(20)).crit).toBeNull()
    const crits = [{ type: 'natural-crits', source } as const]
    expect(rollD20(crits, d20Faces(20)).crit).toBe('success')
    expect(rollD20(crits, d20Faces(1)).crit).toBe('failure')
    expect(rollD20(crits, d20Faces(19)).crit).toBeNull()
  })
})
