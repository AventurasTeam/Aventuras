import { describe, it, expect } from 'vitest'
import { CutOffReplyError, isCutOff } from './cutOffReply'

describe('a cut-off reply', () => {
  it('is the token-limit finish reason, and only that one', () => {
    expect(isCutOff('length')).toBe(true)
    expect(isCutOff('stop')).toBe(false)
    expect(isCutOff(undefined)).toBe(false)
  })

  it('states what failed and how, with the tokens it reached', () => {
    expect(new CutOffReplyError(4096).message).toBe(
      'Reply cut off at the output token limit (4096 tokens)',
    )
    expect(new CutOffReplyError(undefined).message).toBe('Reply cut off at the output token limit')
  })
})
