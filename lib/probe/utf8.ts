/** Code units per `String.fromCharCode` call: Hermes limits a call's argument list. */
export const UTF8_CHUNK = 8192

// The least code point a sequence of this many bytes may hold; a lower one is overlong.
const LEAST_POINT = [0, 0, 0x80, 0x800, 0x10000]

const malformed = (at: number): Error => new Error(`invalid UTF-8 at byte ${at}`)

function sequenceLength(lead: number, at: number): number {
  if (lead >= 0xc0 && lead < 0xe0) return 2
  if (lead >= 0xe0 && lead < 0xf0) return 3
  if (lead >= 0xf0 && lead < 0xf8) return 4
  throw malformed(at)
}

// Hermes has no decoder of its own, and Expo's polyfill, which fflate's helper calls too, was over
// ten times slower on a deep capture.
/** Strict UTF-8, BOM kept. Throws a plain Error on bytes that aren't UTF-8. */
export function decodeUtf8(bytes: Uint8Array, chunk = UTF8_CHUNK): string {
  const end = bytes.length
  // One unit to spare, so a surrogate pair that starts on the chunk's last unit still fits.
  const units = new Uint16Array(chunk + 1)
  let used = 0
  let at = 0
  let text = ''
  while (at < end) {
    const lead = bytes[at]
    if (lead < 0x80) {
      units[used++] = lead
      at += 1
    } else {
      const length = sequenceLength(lead, at)
      let point = lead & (0x7f >> length)
      for (let i = 1; i < length; i += 1) {
        // Past the end this reads undefined, which masks to 0 and is refused like any other byte.
        const next = bytes[at + i]
        if ((next & 0xc0) !== 0x80) throw malformed(at)
        point = (point << 6) | (next & 0x3f)
      }
      const surrogate = point >= 0xd800 && point <= 0xdfff
      if (point < LEAST_POINT[length] || point > 0x10ffff || surrogate) throw malformed(at)
      if (point > 0xffff) {
        units[used++] = 0xd800 + ((point - 0x10000) >> 10)
        units[used++] = 0xdc00 + ((point - 0x10000) & 0x3ff)
      } else {
        units[used++] = point
      }
      at += length
    }
    if (used >= chunk || at >= end) {
      text += String.fromCharCode.apply(null, units.subarray(0, used) as unknown as number[])
      used = 0
    }
  }
  return text
}
