import { afterEach, describe, expect, it, vi } from 'vitest'
import { annotation, problemText, report } from './report.ts'

describe('problemText', () => {
  it('leads with the file and line when there are any', () => {
    expect(problemText({ message: 'broken' })).toBe('broken')
    expect(problemText({ file: 'src/a.ts', message: 'broken' })).toBe('src/a.ts: broken')
    expect(problemText({ file: 'src/a.ts', line: 3, message: 'broken' })).toBe('src/a.ts:3: broken')
  })
})

describe('annotation', () => {
  it('attaches the file and line, and repeats them in the message', () => {
    expect(annotation('error', { file: 'src/a.ts', line: 3, message: 'broken' })).toBe(
      '::error file=src/a.ts,line=3::src/a.ts:3: broken',
    )
    expect(annotation('notice', { file: 'src/a.ts', message: 'broken' })).toBe(
      '::notice file=src/a.ts::src/a.ts: broken',
    )
  })

  it('has no properties without a file', () => {
    expect(annotation('warning', { message: 'broken' })).toBe('::warning::broken')
  })

  it('escapes the message and the file', () => {
    expect(annotation('error', { file: 'src/a,b:c%.ts', message: '100%\r\nsure' })).toBe(
      '::error file=src/a%2Cb%3Ac%25.ts::src/a,b:c%25.ts: 100%25%0D%0Asure',
    )
  })
})

describe('report', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('annotates on stdout on GitHub Actions', () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    report('error', { file: 'src/a.ts', message: 'broken' })
    expect(log).toHaveBeenCalledWith('::error file=src/a.ts::src/a.ts: broken')
    expect(error).not.toHaveBeenCalled()
  })

  it('prints plain text on stderr elsewhere', () => {
    vi.stubEnv('GITHUB_ACTIONS', '')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    report('warning', { file: 'src/a.ts', line: 3, message: 'broken' })
    expect(error).toHaveBeenCalledWith('warning: src/a.ts:3: broken')
    expect(log).not.toHaveBeenCalled()
  })
})
