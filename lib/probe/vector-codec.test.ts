import { describe, expect, it } from 'vitest'

import { packFloat32 } from '@/lib/db'

import { vectorFromBase64, vectorToBase64 } from './vector-codec'

const bytesOf = (vector: Float32Array): number[] => [...packFloat32(vector)]

function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state
  }
}

// Random bits, not random numbers: every NaN payload, subnormal and negative zero is in reach.
function randomVector(next: () => number): Float32Array {
  const words = Uint32Array.from({ length: (next() >>> 8) % 17 }, () => next())
  return new Float32Array(words.buffer)
}

function thrownBy(fn: () => unknown): unknown {
  try {
    fn()
  } catch (error) {
    return error
  }
  throw new Error('expected a throw')
}

describe('the vector codec', () => {
  it.each<[string, number[], string]>([
    ['nothing', [], ''],
    ['one value', [1], 'AACAPw=='],
    ['two values', [1, 0], 'AACAPwAAAAA='],
    ['three values', [0, 0, 0], 'AAAAAAAAAAAAAAAA'],
    ['a negative zero and a subnormal', [1, -0, 1e-45, 0], 'AACAPwAAAIABAAAAAAAAAA=='],
  ])('writes %s as its little-endian bytes', (_label, values, text) => {
    const vector = Float32Array.from(values)

    expect(vectorToBase64(vector)).toBe(text)
    expect(bytesOf(vectorFromBase64(text))).toEqual(bytesOf(vector))
  })

  it('gives back 500 random vectors bit for bit, in the text Node gives them', () => {
    const next = seeded(20_261_227)
    for (let i = 0; i < 500; i++) {
      const vector = randomVector(next)
      const text = vectorToBase64(vector)
      expect(text).toBe(Buffer.from(packFloat32(vector)).toString('base64'))
      expect(bytesOf(vectorFromBase64(text))).toEqual(bytesOf(vector))
    }
  })

  // Larger than one piece of the text's building, at the largest dimension an embedder gives.
  it('gives back a vector of 4,096 values', () => {
    const next = seeded(7)
    const vector = new Float32Array(Uint32Array.from({ length: 4096 }, () => next()).buffer)

    expect(bytesOf(vectorFromBase64(vectorToBase64(vector)))).toEqual(bytesOf(vector))
  })

  it('writes the bytes a view covers, and no others of its buffer', () => {
    const wide = Float32Array.from([9, 1, 0, 9])

    expect(vectorToBase64(wide.subarray(1, 3))).toBe('AACAPwAAAAA=')
  })

  it.each([
    ['whitespace inside, the length still a multiple of 4', 'AACA    PwAAAAA='],
    ['one space', 'AACA PwAAAAA='],
    ['no padding', 'AACAPwAAAAA'],
    ['a foreign character', 'AACA!wAAAAA='],
    ['the URL alphabet', 'AACA-_AAAAA='],
    ['a character past ASCII whose low bits are a letter', 'AACAŁwAAAAA='],
    ['padding in the middle', 'AA==AACAPw=='],
    ['a length of 5', 'AACAP'],
    ['bits set past the last byte', 'AACAPwAAAAB='],
    ['bytes that are no whole Float32', 'AAAA'],
  ])('refuses %s with a plain Error', (_label, text) => {
    expect((thrownBy(() => vectorFromBase64(text)) as Error).constructor).toBe(Error)
  })
})
