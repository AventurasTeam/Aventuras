import { beforeEach, describe, expect, it, vi } from 'vitest'

import { probeAffordances } from './probe-affordances'

const constant = vi.hoisted(() => ({ offered: true }))
vi.mock('@/lib/probe', () => ({
  get DEEP_CAPTURE_OFFERED() {
    return constant.offered
  },
}))

const BOTH = { diagnosticsOn: true, probeOn: true }

beforeEach(() => {
  constant.offered = true
})

describe('probeAffordances', () => {
  it.each([
    { on: 'neither gate', gates: { diagnosticsOn: false, probeOn: false } },
    { on: "the app's gate alone", gates: { diagnosticsOn: true, probeOn: false } },
    { on: "the story's switch alone", gates: { diagnosticsOn: false, probeOn: true } },
  ])('shows nothing with $on on', ({ gates }) => {
    expect(probeAffordances(gates)).toEqual({ action: false, deep: false })
    expect(probeAffordances(gates, true)).toEqual({ action: false, deep: false })
  })

  it('shows the action and the box with both gates on where deep is offered', () => {
    expect(probeAffordances(BOTH)).toEqual({ action: true, deep: true })
  })

  it('shows the action alone where the constant is off', () => {
    constant.offered = false

    expect(probeAffordances(BOTH)).toEqual({ action: true, deep: false })
  })

  it('takes the offer it is handed over the constant', () => {
    expect(probeAffordances(BOTH, false)).toEqual({ action: true, deep: false })
  })
})
