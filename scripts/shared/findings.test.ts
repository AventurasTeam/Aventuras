import { afterEach, describe, expect, it, vi } from 'vitest'
import { Findings } from './findings.ts'

function found(...levels: ('error' | 'warning' | 'notice')[]): Findings {
  const findings = new Findings()
  for (const level of levels) findings[level]('a.md', `a ${level}`)
  return findings
}

describe('failed', () => {
  it('fails on an error, and on a warning only under strict', () => {
    expect(found('error').failed()).toBe(true)
    expect(found('warning').failed()).toBe(false)
    expect(found('warning').failed(true)).toBe(true)
  })

  it('never fails on a notice', () => {
    expect(found('notice').failed(true)).toBe(false)
  })
})

describe('print', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('prints warnings as errors under strict', () => {
    vi.stubEnv('GITHUB_ACTIONS', '')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    found('error', 'warning', 'notice').print(true)
    expect(error.mock.calls).toEqual([
      ['error: a.md: a error'],
      ['error: a.md: a warning'],
      ['notice: a.md: a notice'],
    ])
  })
})
