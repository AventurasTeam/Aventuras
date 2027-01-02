import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { replyFaultText } from './reply-fault'

const schema = z.object({
  title: z.string(),
  rows: z.array(z.object({ count: z.number(), kind: z.enum(['x', 'y']) })),
})

function missOf(reply: unknown): unknown {
  const parsed = schema.safeParse(reply)
  if (parsed.success) throw new Error('the reply parsed')
  return parsed.error
}

describe('replyFaultText', () => {
  it('names each field a reply missed by its path, on one line', () => {
    expect(replyFaultText(missOf({ rows: [{ count: 'many', kind: 'z' }] }))).toBe(
      "the reply doesn't fit its schema: title: expected string, received undefined; " +
        'rows.0.count: expected number, received string; ' +
        'rows.0.kind: Invalid option: expected one of "x"|"y"',
    )
  })

  it('names no path for a reply that is no object at all', () => {
    expect(replyFaultText(missOf('I cannot do that.'))).toBe(
      "the reply doesn't fit its schema: expected object, received string",
    )
  })

  it('leaves any other fault its own message', () => {
    expect(replyFaultText(new SyntaxError('Unexpected end of JSON input'))).toBe(
      'Unexpected end of JSON input',
    )
  })
})
