import { describe, expect, it } from 'vitest'

import { formatJSON } from './json-block-format'

describe('formatJSON', () => {
  it('pretty-prints a plain object with 2-space indent', () => {
    expect(formatJSON({ a: 1, b: 'two' })).toBe('{\n  "a": 1,\n  "b": "two"\n}')
  })

  it('prints one line with no indent, a multi-line value included', () => {
    expect(formatJSON({ cause: 'unknown', note: 'a\nb' }, 0)).toBe(
      '{"cause":"unknown","note":"a\\nb"}',
    )
  })

  it('prints an array of numbers on one line, at any depth', () => {
    expect(formatJSON([1, 2, 3])).toBe('[1, 2, 3]')
    expect(
      formatJSON({ data: [{ embedding: [-0.25, 1e-7, 1.5e21, 0] }], pairs: [[1], [2, 3]] }),
    ).toBe(
      [
        '{',
        '  "data": [',
        '    {',
        '      "embedding": [-0.25, 1e-7, 1.5e+21, 0]',
        '    }',
        '  ],',
        '  "pairs": [',
        '    [1],',
        '    [2, 3]',
        '  ]',
        '}',
      ].join('\n'),
    )
  })

  it.each([
    ['an array of numbers and strings', [1, 'two', 3]],
    ['an array of numbers and nulls', [1, null, Number.NaN]],
    ['an array of numbers and objects', [1, { a: 2 }]],
    ['strings that read as number arrays', ['[\n  1,\n  2\n]', '[ 1,\n 2 ]']],
    ['a string ending on a bracket', { a: '[', b: '1]' }],
    ['an empty array', []],
  ])('leaves %s as it was', (_, data: unknown) => {
    expect(formatJSON(data)).toBe(JSON.stringify(data, null, 2))
  })

  it('returns "null" for null', () => {
    expect(formatJSON(null)).toBe('null')
  })

  it('returns empty string for undefined (JSON.stringify(undefined) === undefined)', () => {
    expect(formatJSON(undefined)).toBe('')
  })

  it('returns String(data) on circular-ref throw', () => {
    const circular: { self?: unknown } = {}
    circular.self = circular
    expect(formatJSON(circular)).toBe(String(circular))
  })

  // Both overflow the stack or throw in `String` as well, and this runs in render.
  it.each([
    ['nested too deep', JSON.parse(`${'['.repeat(50_000)}${']'.repeat(50_000)}`)],
    [
      'circular with no prototype',
      (() => {
        const bare: Record<string, unknown> = Object.create(null)
        bare.self = bare
        return bare
      })(),
    ],
  ])('never throws: data %s reads [object Object]', (_, data: unknown) => {
    expect(() => JSON.stringify(data)).toThrow()
    expect(() => String(data)).toThrow()

    expect(formatJSON(data)).toBe('[object Object]')
  })

  it('returns quoted string for a string input', () => {
    expect(formatJSON('hello')).toBe('"hello"')
  })
})
