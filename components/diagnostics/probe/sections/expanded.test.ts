import { describe, expect, it } from 'vitest'

import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { floorKey, isExpanded, keywordKey, SCAN_KEY, toggleExpanded } from './expanded'

// `settings` is no section's: a view beside them keeps its own open state in the same list.
const VIEW: ProbeView = Object.freeze({
  section: 'lore',
  rowFilter: 'seated',
  expanded: Object.freeze(['settings', 'floor:always']),
})

describe("the sections' keys", () => {
  it("are prefixed, so none can meet another view's key", () => {
    expect(SCAN_KEY).toBe('scan')
    expect(floorKey('scene_entity')).toBe('floor:scene_entity')
    expect(floorKey('items')).toBe('floor:items')
    expect(keywordKey('entities')).toBe('keyword:entities')
    expect(keywordKey('lore')).toBe('keyword:lore')
  })
})

describe('toggleExpanded', () => {
  it('opens a closed group at the end, every other key kept in its place', () => {
    expect(toggleExpanded(VIEW, SCAN_KEY)).toEqual({
      section: 'lore',
      rowFilter: 'seated',
      expanded: ['settings', 'floor:always', 'scan'],
    })
  })

  it('closes an open one, and keeps a key no section knows', () => {
    expect(toggleExpanded(VIEW, 'floor:always')).toEqual({
      section: 'lore',
      rowFilter: 'seated',
      expanded: ['settings'],
    })
  })

  it('gives back an equal view when a closed group is opened and closed', () => {
    const once = toggleExpanded(VIEW, SCAN_KEY)
    expect(isExpanded(once, SCAN_KEY)).toBe(true)
    expect(toggleExpanded(once, SCAN_KEY)).toEqual(VIEW)
  })

  // VIEW is frozen, so a write would have thrown; a new object is what the host compares.
  it('returns a whole new view and leaves the one it was given alone', () => {
    const next = toggleExpanded(VIEW, SCAN_KEY)
    expect(next).not.toBe(VIEW)
    expect(next.expanded).not.toBe(VIEW.expanded)
    expect(VIEW.expanded).toEqual(['settings', 'floor:always'])
  })

  it('starts from nothing open', () => {
    expect(PROBE_VIEW_DEFAULTS).toEqual({ section: 'selected', rowFilter: 'all', expanded: [] })
    expect(isExpanded(PROBE_VIEW_DEFAULTS, SCAN_KEY)).toBe(false)
  })
})
