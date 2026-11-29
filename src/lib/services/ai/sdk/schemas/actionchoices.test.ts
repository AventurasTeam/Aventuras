import { describe, expect, it } from 'vitest'
import * as z from 'zod'
import { actionChoiceSchema } from './actionchoices'

describe('actionChoiceSchema', () => {
  it('still reads choices saved before they could carry a check', () => {
    const saved = [{ text: 'Open the door', type: 'action' }]
    expect(z.array(actionChoiceSchema).safeParse(saved).success).toBe(true)
  })

  it('reads a choice tagged with the roll it calls for', () => {
    const tagged = { text: 'Climb the wall', type: 'action', check: { skill: 'athletics', dc: 15 } }
    expect(actionChoiceSchema.parse(tagged).check).toEqual({ skill: 'athletics', dc: 15 })
  })
})
