import { EmptyState } from '@/components/ui/empty-state'
import { t } from '@/lib/i18n'
import type { HubTabId } from '@/lib/stores'
import type diagnostics from '@/locales/en/diagnostics.json'

import type { HubTabEntry } from './tabs'

/** The tabs with `placeholder` copy: deleting a built tab's string takes it out of here. */
type PlaceholderTabId = HubTabId & keyof typeof diagnostics.placeholder

function NoBadge() {
  return null
}

/** A tab whose body isn't built yet: a neutral empty state, and no badge. */
export function placeholderEntry(id: PlaceholderTabId, storyAnchored: boolean): HubTabEntry {
  return {
    id,
    label: () => t(`diagnostics:tabs.${id}`),
    storyAnchored,
    Body: function PlaceholderBody() {
      return <EmptyState title={t(`diagnostics:placeholder.${id}`)} />
    },
    Badge: NoBadge,
  }
}
