import type { Tier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

/** The reader's own width, in the steps a card's head changes at. */
export type ReaderBand = 'narrow' | 'medium' | 'wide'

// At comfortable density, the widest: six actions clear the globe from 358 px, and the longest
// count fits beside them from about 586 px.
const MEDIUM_MIN_PX = 360
const WIDE_MIN_PX = 590

export function readerBandOf(widthPx: number): ReaderBand {
  if (widthPx < MEDIUM_MIN_PX) return 'narrow'
  return widthPx < WIDE_MIN_PX ? 'medium' : 'wide'
}

type EntryCardHeadInput = {
  /** `ai_reply`, `opening` and `streaming`: the glyph, the toggles and the token count. */
  metaLine: boolean
  tier: Tier
  band: ReaderBand
  /** How many actions the cluster shows; 0 hides it. */
  actions: number
}

type EntryCardHead = {
  /** Classes of the line that holds the icons. */
  line: string
  /** Classes of the action cluster. */
  actions: string
  /** Whether the meta line keeps its glyph, the one icon in it that does nothing. */
  glyph: boolean
  countOwnLine: boolean
}

// Clears the cluster at comfortable density, its widest: 28 px actions 2 px apart at right-2 over
// the card's p-4, so pr-28 fits four and each further action needs 30 px more.
function clearance(actions: number): string | undefined {
  if (actions === 0) return undefined
  if (actions <= 4) return 'pr-28'
  if (actions === 5) return 'pr-36'
  return actions === 6 ? 'pr-44' : 'pr-52'
}

/** entry-card.md → Head layout: how a card's head shares its width with the actions over it. */
export function entryCardHead({
  metaLine,
  tier,
  band,
  actions,
}: EntryCardHeadInput): EntryCardHead {
  const closedUp = band === 'narrow'
  return {
    line: cn(
      metaLine && closedUp ? 'gap-0' : 'gap-2',
      // Keeps a streaming head, which can hold its glyph alone, as tall as a committed one.
      metaLine && 'min-h-icon-action-sm',
      clearance(actions),
    ),
    actions: closedUp ? 'gap-0' : 'gap-0.5',
    glyph: !closedUp || actions < 6,
    countOwnLine: metaLine && (tier === 'phone' || band !== 'wide'),
  }
}
