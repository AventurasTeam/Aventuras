import type { Tier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

type EntryCardHeadInput = {
  /** `ai_reply`, `opening` and `streaming`: the glyph, the toggles and the token count. */
  metaLine: boolean
  tier: Tier
  /** How many actions the cluster shows; 0 hides it. */
  actions: number
}

type EntryCardHead = {
  /** Classes of the line that holds the icons. */
  line: string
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

/** entry-card.md → Per-kind structure: how a card's head shares its width with the actions over it. */
export function entryCardHead({ metaLine, tier, actions }: EntryCardHeadInput): EntryCardHead {
  return {
    // The floor keeps a streaming head, which can hold its glyph alone, as tall as a committed one.
    line: cn(metaLine && 'min-h-icon-action-sm', clearance(actions)),
    // Beside the icons a phone's six actions leave the count a few px.
    countOwnLine: metaLine && tier === 'phone',
  }
}
