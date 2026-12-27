import { gunzipSync, gzipSync, ZipPassThrough } from 'fflate'

import type { ProbeCapturePayload } from '@/lib/db'

import { decodeUtf8 } from './utf8'

export class CaptureEncodeError extends Error {
  constructor(cause: unknown) {
    super('probe capture payload could not be encoded', { cause })
    this.name = 'CaptureEncodeError'
  }
}

export class CaptureDecodeError extends Error {
  constructor(cause: unknown) {
    super('probe capture payload could not be decoded', { cause })
    this.name = 'CaptureDecodeError'
  }
}

// fflate rather than CompressionStream or node:zlib: Hermes has neither.
export function compressPayload(payload: ProbeCapturePayload): Uint8Array {
  let json: Uint8Array
  try {
    json = new TextEncoder().encode(JSON.stringify(payload))
  } catch (error) {
    throw new CaptureEncodeError(error)
  }
  // Kept separate from the encode try above, mirroring the decompress side: a
  // deep payload large enough to fail fflate's allocation is a different fault
  // from an unserializable one, and only the cause distinguishes them.
  try {
    // Base64 hardly packs: compressing a deep capture takes most of the time, both ways, to save
    // about a third.
    return gzipSync(json, payload.capture_mode === 'deep' ? { level: 0 } : {})
  } catch (error) {
    throw new CaptureEncodeError(error)
  }
}

// fflate exports no CRC function; a ZIP entry's stream is where it exposes the one it computes.
export function crc32(bytes: Uint8Array): number {
  const entry = new ZipPassThrough('')
  entry.ondata = () => {}
  entry.push(bytes, true)
  return entry.crc >>> 0
}

// A gzip ends in its content's CRC-32 and length, 4 little-endian bytes each.
const storedCrc32 = (gzip: Uint8Array): number =>
  new DataView(gzip.buffer, gzip.byteOffset, gzip.byteLength).getUint32(gzip.byteLength - 8, true)

export function decompressPayload(bytes: Uint8Array): unknown {
  let json: Uint8Array
  try {
    json = gunzipSync(bytes)
  } catch (error) {
    throw new CaptureDecodeError(error)
  }
  // gunzipSync skips this check, and a flipped bit can still unpack to JSON that reads as a capture.
  if (crc32(json) !== storedCrc32(bytes))
    throw new CaptureDecodeError(new Error('gzip checksum mismatch'))
  // Kept separate from the gunzip try above: collapsing them would make a
  // truncated-gzip failure indistinguishable from a bad-JSON one, even via `cause`.
  try {
    return JSON.parse(decodeUtf8(json))
  } catch (error) {
    throw new CaptureDecodeError(error)
  }
}
