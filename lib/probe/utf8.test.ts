import { describe, expect, it } from 'vitest'

import { decodeUtf8, UTF8_CHUNK } from './utf8'

const oracle = (bytes: Uint8Array): string =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)

function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
  }
}

describe('decodeUtf8', () => {
  it.each([
    ['ASCII', 'The bridge fell.'],
    ['two bytes', 'Ondřej přes Vltavu'],
    ['three bytes', '潮の満ち引き — “tide”'],
    ['four bytes', '🌊𝔘🗝️'],
    ['every width in one text', 'a é 潮 🌊 b'],
    [
      'the edges of each width',
      '\u0000\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}',
    ],
    ['a lone BOM', '\ufeff'],
    ['a leading BOM', '\ufeff{"a":1}'],
  ])('reads %s as TextDecoder does', (_, text) => {
    expect(decodeUtf8(encode(text))).toBe(text)
    expect(oracle(encode(text))).toBe(text)
  })

  it('reads no bytes as the empty string', () => {
    expect(decodeUtf8(new Uint8Array())).toBe('')
  })

  it.each([-4, -3, -2, -1, 0])('keeps a character that starts %i bytes from a chunk edge', (at) => {
    const text = `${'a'.repeat(8 + at)}🌊${'b'.repeat(8)}`
    expect(decodeUtf8(encode(text), 8)).toBe(text)
  })

  it('keeps a character on the default chunk edge', () => {
    for (const at of [-4, -3, -2, -1, 0]) {
      const text = `${'a'.repeat(UTF8_CHUNK + at)}🌊b`
      // Compared before the assertion: a failure would print two texts of 8,192 characters.
      expect(decodeUtf8(encode(text)) === text, `${at} bytes from the edge`).toBe(true)
    }
  })

  it.each<[string, number[]]>([
    ['a two-byte sequence cut short', [0xc3]],
    ['a three-byte sequence cut short', [0xe2, 0x82]],
    ['a four-byte sequence cut short', [0xf0, 0x9f, 0x98]],
    ['a sequence cut short by a letter', [0xe2, 0x82, 0x41]],
    ['a stray continuation byte', [0x80]],
    ['a continuation byte after a letter', [0x41, 0xbf]],
    ['two continuation bytes', [0xbf, 0xbf]],
    ['an overlong two-byte form', [0xc0, 0xaf]],
    ['the last overlong two-byte form', [0xc1, 0xbf]],
    ['an overlong three-byte form', [0xe0, 0x9f, 0xbf]],
    ['an overlong four-byte form', [0xf0, 0x8f, 0xbf, 0xbf]],
    ['the first surrogate', [0xed, 0xa0, 0x80]],
    ['the last surrogate', [0xed, 0xbf, 0xbf]],
    ['the first code point past U+10FFFF', [0xf4, 0x90, 0x80, 0x80]],
    ['the largest four-byte form', [0xf7, 0xbf, 0xbf, 0xbf]],
    ['a five-byte form', [0xf8, 0x88, 0x80, 0x80, 0x80]],
    ['the byte 0xFF', [0xff]],
    ['a lead byte past 0xF7 with a full tail', [0xf8, 0x90, 0x80, 0x80]],
  ])('refuses %s', (_, values) => {
    const bytes = Uint8Array.from(values)
    expect(() => oracle(bytes)).toThrow()
    expect(() => decodeUtf8(bytes)).toThrow(/^invalid UTF-8 at byte \d+$/)
  })

  it('names the byte its bad sequence starts at', () => {
    expect(() => decodeUtf8(Uint8Array.from([0x41, 0xc3, 0xa9, 0xe2, 0x82]))).toThrow(
      'invalid UTF-8 at byte 3',
    )
  })

  it('answers as TextDecoder does over 2,000 random inputs', () => {
    const random = seededRandom(20261227)
    const below = (limit: number): number => Math.floor(random() * limit)
    const ranges = [
      [0x00, 0x7f],
      [0x80, 0x7ff],
      [0x800, 0xd7ff],
      [0xe000, 0xffff],
      [0x10000, 0x10ffff],
    ] as const
    const anyBytes = (): number[] => Array.from({ length: below(65) }, () => below(256))
    const validBytes = (): number[] => {
      const limit = below(65)
      const bytes: number[] = []
      for (;;) {
        const [least, most] = ranges[below(ranges.length)]
        const next = encode(String.fromCodePoint(least + below(most - least + 1)))
        if (bytes.length + next.length > limit) return bytes
        bytes.push(...next)
      }
    }
    const damagedBytes = (): number[] => {
      const bytes = validBytes()
      if (bytes.length > 0) bytes[below(bytes.length)] = below(256)
      return bytes
    }
    const attempt = (decode: () => string): string | null => {
      try {
        return decode()
      } catch {
        return null
      }
    }

    let read = 0
    let refused = 0
    for (let i = 0; i < 2_000; i += 1) {
      const bytes = Uint8Array.from([anyBytes, validBytes, damagedBytes][i % 3]())
      const expected = attempt(() => oracle(bytes))
      expect(
        attempt(() => decodeUtf8(bytes, 1 + (i % 9))),
        `input ${i}: ${bytes.join(' ')}`,
      ).toBe(expected)
      if (expected === null) refused += 1
      else read += 1
    }
    expect(read).toBeGreaterThan(400)
    expect(refused).toBeGreaterThan(400)
  })
})
