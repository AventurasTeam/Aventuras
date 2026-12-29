const TINT = 0.12

const channelsOf = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** `fill` laid over `surface` at the opacity a tinted row or notice draws it. */
export function tinted(fill: string, surface: string): string {
  const under = channelsOf(surface)
  const mixed = channelsOf(fill).map((channel, i) =>
    Math.round(channel * TINT + under[i] * (1 - TINT)),
  )
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}
