import type { RetrievalType } from '@/lib/retrieval'

export type ProbeSectionId = 'selected' | 'queries' | RetrievalType
export type ProbeRowFilter = 'all' | 'seated' | 'dropped' | 'revived'
export type ProbeView = {
  section: ProbeSectionId
  rowFilter: ProbeRowFilter
  /** Open groups, by key: `Selected`'s, the keyword scan block, the settings line. */
  expanded: readonly string[]
}

export const INITIAL_PROBE_VIEW: ProbeView = { section: 'selected', rowFilter: 'all', expanded: [] }
