import { describe, expect, it } from 'vitest'

import { CAPTURE_FAILURE_STAGES, type CaptureFailureStage, type Entity } from '@/lib/db'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { entityKindLabel, typeLabel } from './sections/type-label'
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

const KINDS: readonly (readonly [Entity['kind'], string])[] = [
  ['character', 'character'],
  ['location', 'location'],
  ['item', 'item'],
  ['faction', 'faction'],
]

describe('stageLabel', () => {
  it.each(STAGES)('reads %s as "%s"', (stage, label) => {
    expect(stageLabel(stage)).toBe(label)
  })

  it('has a label written out here for every stage a capture can fail at', () => {
    expect(STAGES.map(([stage]) => stage)).toEqual([...CAPTURE_FAILURE_STAGES])
  })
})

describe('typeLabel', () => {
  it.each(TYPES)('names %s "%s"', (type, name) => {
    expect(typeLabel(type)).toBe(name)
  })

  it('has a name written out here for every type', () => {
    expect(TYPES.map(([type]) => type).sort()).toEqual([...RETRIEVAL_TYPES].sort())
  })
})

describe('entityKindLabel', () => {
  it.each(KINDS)('reads %s as the lower-case word "%s"', (kind, word) => {
    expect(entityKindLabel(kind)).toBe(word)
  })
})
