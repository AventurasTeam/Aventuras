import { inShownOrder } from '@/hooks/use-card-keys'
import type { HappeningDraft } from '@/lib/plot'

/** A happening draft's link rows in the places `shown` has them (plot.md → Happenings side). */
export function arrangeHappeningDraft(
  values: HappeningDraft,
  shown: HappeningDraft,
): HappeningDraft {
  return {
    ...values,
    involvements: inShownOrder(
      values.involvements,
      shown.involvements,
      (r) => r.entityId,
      (r) => r.id,
    ),
    awareness: inShownOrder(
      values.awareness,
      shown.awareness,
      (r) => r.characterId,
      (r) => r.id,
    ),
  }
}
