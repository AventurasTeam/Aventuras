import { describe, expect, it } from 'vitest'

import { normalizeEndpoint } from './endpoint'

// architecture.md → The window figure: canon's expression, which every endpoint comparison shares.
const canon = (endpoint: string | undefined) => (endpoint ?? '').trim().replace(/\/+$/, '')

describe('normalizeEndpoint', () => {
  it.each([
    ['surrounding spaces', '  http://x/v1  ', 'http://x/v1'],
    ['a tab and a newline', '\thttp://x/v1\n', 'http://x/v1'],
    ['one trailing slash', 'http://x/v1/', 'http://x/v1'],
    ['several trailing slashes', 'http://x/v1///', 'http://x/v1'],
    ['a trailing slash before a space', 'http://x/v1/ ', 'http://x/v1'],
    ['a slash between spaces', ' / ', ''],
    ['empty', '', ''],
    ['missing', undefined, ''],
  ] as const)('normalizes %s', (_case, endpoint, expected) => {
    expect(normalizeEndpoint(endpoint)).toBe(expected)
    expect(normalizeEndpoint(endpoint)).toBe(canon(endpoint))
  })
})
