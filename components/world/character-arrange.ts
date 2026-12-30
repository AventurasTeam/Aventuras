import { inShownOrder } from '@/hooks/use-card-keys'
import { normalizeTerm } from '@/lib/keyword-terms'
import type { CharacterDraft } from '@/lib/world'

/** A character draft's editable rows in the places `shown` has them (world.md → Relationships). */
export function arrangeCharacterDraft(
  values: CharacterDraft,
  shown: CharacterDraft,
): CharacterDraft {
  return {
    ...values,
    relationships: inShownOrder(
      values.relationships,
      shown.relationships,
      (r) => r.otherId,
      (r) => r.cardKey,
    ),
    stackables: inShownOrder(values.stackables, shown.stackables, (s) => normalizeTerm(s.key)),
  }
}
