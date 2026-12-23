import { EmptyState } from '@/components/ui/empty-state'
import { t } from '@/lib/i18n'
import type { HubTabId } from '@/lib/stores'

import type { HubTabEntry } from './tabs'

function NoBadge() {
  return null
}

/** A tab whose body isn't built yet: a neutral empty state, and no badge. */
export function placeholderEntry(id: HubTabId, storyAnchored: boolean): HubTabEntry {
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
