import { packFloat32, unpackFloat32 } from '@/lib/db'

import { UTF8_CHUNK } from './utf8'

// Hermes caps a call's arguments, so a long array goes through in pieces.
function latin1Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += UTF8_CHUNK) {
    const piece = bytes.subarray(at, at + UTF8_CHUNK) as unknown as number[]
    text += String.fromCharCode.apply(null, piece)
  }
  return text
}

export function vectorToBase64(vector: Float32Array): string {
  return btoa(latin1Of(packFloat32(vector)))
}

function binaryOf(text: string): string | null {
  try {
    return atob(text)
  } catch {
    return null
  }
}

/** Throws a plain Error on a string that isn't strict base64 of whole Float32 values. */
export function vectorFromBase64(text: string): Float32Array {
  const binary = binaryOf(text)
  // atob takes whitespace, missing padding and stray bits: only strict text is written back alike.
  if (binary === null || btoa(binary) !== text) throw new Error('not strict base64')
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return unpackFloat32(bytes)
}
