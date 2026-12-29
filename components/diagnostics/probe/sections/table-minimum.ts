import { useState } from 'react'
import type { LayoutChangeEvent } from 'react-native'

/**
 * Over a section's first part, under its notice, and between a type section's parts. A number: the
 * sum below needs one, and a rem class would be smaller on native.
 */
export const SECTION_GAP = 12
/** The open keyword block's least: its toggle and the top half of a line. */
export const OPEN_MATCHES_LEAST = 66

/** Heights on screen; a part that hasn't been laid out has none. */
export type LaidOut = { section?: number; funnel?: number; filters?: number; matches?: number }

/** What can stand above the table beside its funnel line and filters. */
export type Above = { noticed: boolean; matches: 'none' | 'closed' | 'open' }

/**
 * The least a type's table may be given: what it wants, or what a short section has left once the
 * notice and the open matches have given all they can. Worked out, not left to flex weights: Yoga
 * freezes items in one pass, and three that give way in turn leave the last one overflowing.
 */
export function tableMinimum(
  { section, funnel, filters, matches: closed }: LaidOut,
  { noticed, matches }: Above,
  wanted: number,
): number {
  const block = { none: 0, closed, open: OPEN_MATCHES_LEAST }[matches]
  if (section === undefined || funnel === undefined || filters === undefined) return wanted
  if (block === undefined) return wanted
  const gaps = 3 + (noticed ? 1 : 0) + (matches === 'none' ? 0 : 1)
  const left = section - funnel - filters - block - gaps * SECTION_GAP
  return Math.max(0, Math.min(wanted, left))
}

/** The most a part's height differs by where it stands: a screen pixel, at density 1 or more. */
const ROUNDING = 1

/** The heights `tableMinimum` reads, and the `onLayout` that takes each. */
export function useLaidOut(): {
  laidOut: LaidOut
  measure: (part: keyof LaidOut) => (event: LayoutChangeEvent) => void
} {
  const [laidOut, setLaidOut] = useState<LaidOut>({})
  const measure = (part: keyof LaidOut) => (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout
    // A covered screen is laid out 0 px high: the last heights stand.
    if (height === 0) return
    setLaidOut((last) => {
      const kept = last[part]
      // The minimum moves the parts, which rounds their heights anew: taken both ways, two heights
      // answer each other without end. The lower leaves the notice nothing, and not a sliver.
      const same = kept !== undefined && height >= kept && height - kept <= ROUNDING
      return same ? last : { ...last, [part]: height }
    })
  }
  return { laidOut, measure }
}
