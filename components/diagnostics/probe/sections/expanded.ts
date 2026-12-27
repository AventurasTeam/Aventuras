import type { StructuralFloorSource } from '@/lib/db'

import type { ProbeView } from './view-types'

// `expanded` is shared with views outside the sections, whose keys these must not meet.
export const SCAN_KEY = 'scan'

/** `items` is the held and loose items' one group. */
export function floorKey(source: StructuralFloorSource | 'items'): string {
  return `floor:${source}`
}

export function keywordKey(type: 'entities' | 'lore'): string {
  return `keyword:${type}`
}

export function isExpanded(view: ProbeView, key: string): boolean {
  return view.expanded.includes(key)
}

/** Every other key is handed back as it stood, those no section knows included. */
export function toggleExpanded(view: ProbeView, key: string): ProbeView {
  return {
    ...view,
    expanded: isExpanded(view, key)
      ? view.expanded.filter((open) => open !== key)
      : [...view.expanded, key],
  }
}
