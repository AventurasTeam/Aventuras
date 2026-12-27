import { describe, expect, it } from 'vitest'

import { CAPTURE_FAILURE_STAGES, type CaptureFailureStage } from '@/lib/db'
import { t } from '@/lib/i18n'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { stageLabel } from './stage-label'

const STAGES: readonly (readonly [CaptureFailureStage, string])[] = [
  ['resolve', 'embedder config'],
  ['pre_read', 'pre-pass read'],
  ['sync', 'embedding sync'],
  ['source_load', 'source load'],
  ['floor_queries', 'floor & queries'],
  ['query_embed', 'query embed'],
  ['knn', 'KNN & pools'],
  ['rank_chapters', 'chapter rank'],
  ['happenings_pool', 'happenings pool'],
  ['rank_all', 'ranking'],
]

const TYPES: readonly (readonly [RetrievalType, string])[] = [
  ['entities', 'Entities'],
  ['lore', 'Lore'],
  ['happenings', 'Happenings'],
  ['threads', 'Threads'],
  ['chapters', 'Chapter summaries'],
]

describe('stageLabel', () => {
  it.each(STAGES)('reads %s as "%s"', (stage, label) => {
    expect(stageLabel(stage)).toBe(label)
  })

  it('has a label written out here for every stage a capture can fail at', () => {
    expect(STAGES.map(([stage]) => stage)).toEqual([...CAPTURE_FAILURE_STAGES])
  })
})

describe('the retrieval types’ names', () => {
  it.each(TYPES)('names %s "%s"', (type, name) => {
    expect(t(`diagnostics:probe.types.${type}`)).toBe(name)
  })

  it('has a name written out here for every type', () => {
    expect(TYPES.map(([type]) => type).sort()).toEqual([...RETRIEVAL_TYPES].sort())
  })
})
