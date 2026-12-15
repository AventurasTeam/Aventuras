import { describe, expect, it } from 'vitest'

import type { CapabilityOverrideChange } from '@/lib/actions'

import {
  BADGE_GLYPH,
  badgeVisual,
  nextBadgeChange,
  TEXT_BADGES,
  type BadgeCapability,
  type BadgeVisual,
} from './capability-badge'

type Flag = boolean | undefined
type Write = 'set true' | 'set false' | 'delete'
/** [title, detected, stored override, the write the click makes] */
type CycleRow = [title: string, detected: Flag, override: Flag, write: Write]

function writeOf(capability: BadgeCapability, write: Write) {
  if (write === 'delete') return { remove: [capability] }
  return { set: { [capability]: write === 'set true' } }
}

const TWO_STATE: CycleRow[] = [
  ['detected absent: no key → true', undefined, undefined, 'set true'],
  ['detected absent: true → delete', undefined, true, 'delete'],
  ['detected absent: false → true', undefined, false, 'set true'],
  ['detected true: no key → false', true, undefined, 'set false'],
  ['detected true: false → delete', true, false, 'delete'],
  ['detected true: true → false', true, true, 'set false'],
  ['detected false: no key → true', false, undefined, 'set true'],
  ['detected false: true → delete', false, true, 'delete'],
  ['detected false: false → true', false, false, 'set true'],
]

const TOOL_CALLING: CycleRow[] = [
  ['detected absent: no key → true', undefined, undefined, 'set true'],
  ['detected absent: true → false', undefined, true, 'set false'],
  ['detected absent: false → delete', undefined, false, 'delete'],
  ['detected true: no key → false', true, undefined, 'set false'],
  ['detected true: false → delete', true, false, 'delete'],
  ['detected true: true → false', true, true, 'set false'],
  ['detected false: no key → true', false, undefined, 'set true'],
  ['detected false: true → delete', false, true, 'delete'],
  ['detected false: false → true', false, false, 'set true'],
]

describe.each(['reasoning', 'structuredOutput'] as const)(
  'nextBadgeChange: %s, two states',
  (capability) => {
    it.each(TWO_STATE)('%s', (_title, detected, override, write) => {
      expect(nextBadgeChange(capability, detected, override)).toStrictEqual(
        writeOf(capability, write),
      )
    })
  },
)

describe('nextBadgeChange: toolCalling, three states', () => {
  it.each(TOOL_CALLING)('%s', (_title, detected, override, write) => {
    expect(nextBadgeChange('toolCalling', detected, override)).toStrictEqual(
      writeOf('toolCalling', write),
    )
  })

  it('walks unknown → on → off → unknown over three clicks with nothing detected', () => {
    let override: Flag
    const writes: CapabilityOverrideChange[] = []
    for (let click = 0; click < 3; click += 1) {
      const change = nextBadgeChange('toolCalling', undefined, override)
      writes.push(change)
      override = change.remove === undefined ? change.set?.toolCalling : undefined
    }
    expect(writes).toStrictEqual([
      { set: { toolCalling: true } },
      { set: { toolCalling: false } },
      { remove: ['toolCalling'] },
    ])
  })
})

/** [detected, stored override, the two-state badges' visual, toolCalling's] */
type VisualRow = [detected: Flag, override: Flag, twoState: BadgeVisual, toolCalling: BadgeVisual]

const VISUALS: VisualRow[] = [
  [undefined, undefined, 'off', 'unknown'],
  [undefined, true, 'user-on', 'user-on'],
  [undefined, false, 'user-off', 'user-off'],
  [true, undefined, 'detected-on', 'detected-on'],
  [true, true, 'user-on', 'user-on'],
  [true, false, 'user-off', 'user-off'],
  [false, undefined, 'off', 'off'],
  [false, true, 'user-on', 'user-on'],
  [false, false, 'user-off', 'user-off'],
]

describe('badgeVisual', () => {
  it.each(VISUALS)(
    'detected %s, override %s: %s, toolCalling %s',
    (detected, override, twoState, toolCalling) => {
      expect(badgeVisual('reasoning', detected, override)).toBe(twoState)
      expect(badgeVisual('structuredOutput', detected, override)).toBe(twoState)
      expect(badgeVisual('toolCalling', detected, override)).toBe(toolCalling)
    },
  )
})

describe('TEXT_BADGES', () => {
  it('shows reasoning, structured output and tool calling, in that order, and nothing else', () => {
    expect(TEXT_BADGES).toEqual(['reasoning', 'structuredOutput', 'toolCalling'])
    expect(TEXT_BADGES.map((capability) => BADGE_GLYPH[capability])).toEqual(['🧠', '⚙', '🔧'])
  })
})
