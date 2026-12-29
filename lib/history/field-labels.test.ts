import { getTableColumns } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import { UPDATABLE as ENTITY_UPDATABLE } from '@/lib/actions/entities/register'
import { UPDATABLE as HAPPENING_UPDATABLE } from '@/lib/actions/happenings/register-happenings'
import { UPDATABLE as LORE_UPDATABLE } from '@/lib/actions/lore/register'
import { UPDATABLE as THREAD_UPDATABLE } from '@/lib/actions/threads/register'
import {
  characterRelationships,
  entityStateColumnSchema,
  entryMetadataSchema,
  happeningAwareness,
  happeningInvolvements,
} from '@/lib/db'
import { i18n } from '@/lib/i18n'
import { searchTerm } from '@/lib/keyword-terms'

import {
  fieldPathLabel,
  fieldPathsMatching,
  HISTORY_TABLES,
  linkLabelsMatching,
  opsMatchingLabel,
  pathsMatchingLabel,
  removalSummaryTerm,
  removalTargetLabel,
  startsAWord,
  summaryFieldTerms,
  type DiagnosticsTable,
} from './field-labels'
import { HISTORY_LINK_TABLES } from './link-rows'

const UPDATABLE_BY_TABLE: Record<(typeof HISTORY_TABLES)[number], readonly string[]> = {
  entities: ENTITY_UPDATABLE,
  lore: LORE_UPDATABLE,
  threads: THREAD_UPDATABLE,
  happenings: HAPPENING_UPDATABLE,
}

const LINK_TABLE_DEFS = {
  character_relationships: characterRelationships,
  happening_involvements: happeningInvolvements,
  happening_awareness: happeningAwareness,
} as const

// Identity, branch and the two ends are structure, not edited values.
const STRUCTURAL_COLUMNS = new Set([
  'id',
  'branchId',
  'aId',
  'bId',
  'happeningId',
  'entityId',
  'characterId',
  'createdAt',
  'updatedAt',
])

describe('field-labels vocabulary coverage', () => {
  it('labels every updatable column of every history table', () => {
    for (const table of HISTORY_TABLES) {
      for (const column of UPDATABLE_BY_TABLE[table]) {
        expect(fieldPathLabel(table, column)).not.toBe(column)
      }
    }
  })

  // fieldPathLabel falls back to the nearest labelled ancestor, so an unlabelled key reads "Metadata".
  it("labels every top-level key of the entry metadata schema, distinctly from the column's label", () => {
    const metadataLabel = fieldPathLabel('story_entries', 'metadata')
    for (const key of Object.keys(entryMetadataSchema.shape)) {
      expect(fieldPathLabel('story_entries', `metadata.${key}`), key).not.toBe(metadataLabel)
    }
  })

  // world.md → Change prose: a set reads "Lead: no → yes", and the undo confirm's body names it.
  it('labels the lead flag "Lead"', () => {
    expect(fieldPathLabel('entities', 'isLead')).toBe('Lead')
  })

  it("labels every path in entities' state column schema, distinctly from its parent's label", () => {
    const stateLabel = fieldPathLabel('entities', 'state')
    const visualLabel = fieldPathLabel('entities', 'state.visual')
    for (const key of Object.keys(entityStateColumnSchema.shape)) {
      expect(fieldPathLabel('entities', `state.${key}`)).not.toBe(stateLabel)
    }
    for (const key of Object.keys(entityStateColumnSchema.shape.visual.shape)) {
      expect(fieldPathLabel('entities', `state.visual.${key}`)).not.toBe(visualLabel)
    }
  })

  // data-model.md → LocationState shape: the parent and the flag are one field.
  it('labels the unplaced flag as the parent it stands in for', () => {
    expect(fieldPathLabel('entities', 'state.unplaced')).toBe(
      fieldPathLabel('entities', 'state.parent_location_id'),
    )
  })

  it('labels every editable column of every link table, from either side of a relationship', () => {
    for (const table of HISTORY_LINK_TABLES) {
      const columns = Object.keys(getTableColumns(LINK_TABLE_DEFS[table])).filter(
        (column) => !STRUCTURAL_COLUMNS.has(column),
      )
      expect(columns.length).toBeGreaterThan(0)
      for (const column of columns) {
        if (table === 'character_relationships') {
          expect(fieldPathLabel(table, column, 'a')).not.toBe(column)
          expect(fieldPathLabel(table, column, 'b')).not.toBe(column)
        } else {
          expect(fieldPathLabel(table, column)).not.toBe(column)
        }
      }
    }
  })
})

describe('link-row labels', () => {
  it("labels a relationship's two views by the tab's side of the pair", () => {
    expect(fieldPathLabel('character_relationships', 'kind', 'a')).toBe('Your view')
    expect(fieldPathLabel('character_relationships', 'inverseKind', 'a')).toBe('Their view')
    expect(fieldPathLabel('character_relationships', 'kind', 'b')).toBe('Their view')
    expect(fieldPathLabel('character_relationships', 'inverseKind', 'b')).toBe('Your view')
    expect(pathsMatchingLabel('character_relationships', 'your', 'a')).toEqual(['kind'])
    expect(pathsMatchingLabel('character_relationships', 'your', 'b')).toEqual(['inverseKind'])
  })

  it('refuses a relationship lookup that names no side, rather than guessing side a', () => {
    // @ts-expect-error a relationship's labels need a side: 'a', 'b', or null for a sideless row
    expect(() => fieldPathLabel('character_relationships', 'kind')).toThrow()
    // @ts-expect-error a relationship's labels depend on the tab's side
    expect(() => pathsMatchingLabel('character_relationships', 'view')).toThrow()
    // @ts-expect-error the field-path search stays sided
    expect(() => pathsMatchingLabel('character_relationships', 'view', null)).toThrow()
  })

  it('labels involvement and awareness columns', () => {
    expect(fieldPathLabel('happening_involvements', 'role')).toBe('Role')
    expect(
      ['source', 'decayResistance', 'learnedAtEntryId', 'retrievalCount'].map((column) =>
        fieldPathLabel('happening_awareness', column),
      ),
    ).toEqual(['Source', 'Decay resistance', 'Learned at', 'Retrieval count'])
  })
})

describe('sideless relationship labels', () => {
  it("names each view by the end that holds it: kind is a's, inverseKind b's", () => {
    const viewers = { a: 'Aria', b: 'Kael' }
    expect(fieldPathLabel('character_relationships', 'kind', null, viewers)).toBe("Aria's view")
    expect(fieldPathLabel('character_relationships', 'inverseKind', null, viewers)).toBe(
      "Kael's view",
    )
  })

  it('falls back to Character A or B for an end with no name, and with no viewers', () => {
    const viewers = { a: 'Aria', b: null }
    expect(fieldPathLabel('character_relationships', 'kind', null, viewers)).toBe("Aria's view")
    expect(fieldPathLabel('character_relationships', 'inverseKind', null, viewers)).toBe(
      "Character B's view",
    )
    expect(fieldPathLabel('character_relationships', 'kind', null, null)).toBe("Character A's view")
    expect(fieldPathLabel('character_relationships', 'inverseKind', null, null)).toBe(
      "Character B's view",
    )
  })

  it('reads an empty name as no name', () => {
    expect(fieldPathLabel('character_relationships', 'kind', null, { a: '', b: 'Kael' })).toBe(
      "Character A's view",
    )
  })
})

describe('Diagnostics table labels', () => {
  it.each<[DiagnosticsTable, string, string]>([
    ['story_entries', 'content', 'Content'],
    ['story_entries', 'contentTokens', 'Tokens'],
    ['story_entries', 'chapterId', 'Chapter'],
    ['story_entries', 'metadata', 'Metadata'],
    ['story_entries', 'metadata.tokens', 'Token counts'],
    ['story_entries', 'metadata.promptSections', 'Prompt sections'],
    ['story_entries', 'metadata.classifierCall', 'Classifier call'],
    ['story_entries', 'metadata.model', 'Model'],
    ['story_entries', 'metadata.generationTimingMs', 'Generation time (ms)'],
    ['story_entries', 'metadata.reasoning', 'Reasoning'],
    ['story_entries', 'metadata.reasoningEstimate', 'Reasoning tokens'],
    ['story_entries', 'metadata.cutOff', 'Cut off'],
    ['story_entries', 'metadata.injectedHappenings', 'Injected happenings'],
    ['story_entries', 'metadata.leadId', 'Lead'],
    ['story_entries', 'metadata.summary', 'Summary'],
    ['story_entries', 'metadata.retrievalQueries', 'Retrieval queries'],
    ['story_entries', 'metadata.sceneEntities', 'Scene entities'],
    ['story_entries', 'metadata.currentLocationId', 'Current location'],
    ['story_entries', 'metadata.worldTime', 'World time'],
    ['story_entries', 'metadata.stateReport', 'State report'],
    ['story_entries', 'metadata.nextTurnSuggestions', 'Suggestions'],
    ['story_entries', 'metadata.systemFailure', 'Failure'],
    ['chapters', 'title', 'Title'],
    ['chapters', 'summary', 'Summary'],
    ['chapters', 'theme', 'Theme'],
    ['chapters', 'keywords', 'Keywords'],
    ['chapters', 'closeReport', 'Close report'],
    ['translations', 'translatedText', 'Translation'],
    ['branch_era_flips', 'atWorldtime', 'World time'],
    ['branch_era_flips', 'eraName', 'Era name'],
    ['entry_assets', 'role', 'Role'],
    ['entry_assets', 'position', 'Position'],
  ])('labels %s %s "%s"', (table, path, label) => {
    expect(fieldPathLabel(table, path)).toBe(label)
  })

  it('labels a path inside a metadata key by that key, and an unknown key as Metadata', () => {
    expect(fieldPathLabel('story_entries', 'metadata.stateReport.layer')).toBe('State report')
    expect(fieldPathLabel('story_entries', 'metadata.bogus')).toBe('Metadata')
  })

  it("finds the five tables' paths by their labels", () => {
    expect(pathsMatchingLabel('story_entries', 'time')).toEqual([
      'metadata.generationTimingMs',
      'metadata.worldTime',
    ])
    expect(pathsMatchingLabel('branch_era_flips', 'era')).toEqual(['eraName'])
  })
})

describe('fieldPathsMatching', () => {
  it('finds a path by any part of its raw path or of its label', () => {
    expect(fieldPathsMatching('entities', 'visual.ha')).toEqual(['state.visual.hair'])
    expect(fieldPathsMatching('entities', 'appear')).toEqual(['state.visual'])
    expect(fieldPathsMatching('entities', 'rent_loc')).toEqual([
      'state.current_location_id',
      'state.parent_location_id',
    ])
    expect(fieldPathsMatching('entities', 'RENT  LOC')).toEqual([
      'state.current_location_id',
      'state.parent_location_id',
      'state.unplaced',
    ])
    expect(fieldPathsMatching('story_entries', 'time')).toEqual([
      'metadata.generationTimingMs',
      'metadata.worldTime',
    ])
  })

  it('matches a raw path as the schema writes its case', () => {
    expect(fieldPathsMatching('story_entries', 'generationTiming')).toEqual([
      'metadata.generationTimingMs',
    ])
    expect(fieldPathsMatching('translations', 'translatedText')).toEqual(['translatedText'])
  })

  it("reads a relationship's sideless labels, not a tab's", () => {
    expect(fieldPathsMatching('character_relationships', "a's view")).toEqual(['kind'])
    expect(fieldPathsMatching('character_relationships', 'Character B')).toEqual(['inverseKind'])
    expect(fieldPathsMatching('character_relationships', 'your')).toEqual([])
  })

  it('finds nothing for a blank text or one no field holds', () => {
    expect(fieldPathsMatching('entities', ' ')).toEqual([])
    expect(fieldPathsMatching('lore', '%')).toEqual([])
  })
})

describe('startsAWord', () => {
  it('finds a name by a part ending in a capital sigma, and in either Unicode form', () => {
    expect(startsAWord('Entity · ΟΔΥΣΣΕΥΣ', searchTerm('ΟΔΥΣ'))).toBe(true)
    expect(startsAWord('Eldra\u0301', searchTerm('Eldr\u00e1'))).toBe(true)
    expect(startsAWord('Eldr\u00e1', searchTerm('ELDRA\u0301'))).toBe(true)
  })
})

describe('removalTargetLabel', () => {
  it('names one table by its link label and several as "Links"', () => {
    expect(removalTargetLabel(['character_relationships'])).toBe('Relationship')
    expect(removalTargetLabel(['happening_awareness'])).toBe('Awareness')
    expect(removalTargetLabel(['happening_involvements', 'happening_awareness'])).toBe('Links')
  })
})

describe('linkLabelsMatching', () => {
  it('matches a link label by word start, not by substring anywhere', () => {
    expect(linkLabelsMatching('rel')).toEqual(['character_relationships'])
    expect(linkLabelsMatching('Aware')).toEqual(['happening_awareness'])
    expect(linkLabelsMatching('ship')).toEqual([])
    expect(linkLabelsMatching(' ')).toEqual([])
  })
})

describe('opsMatchingLabel', () => {
  it('matches a label by word start, not by substring anywhere', () => {
    expect(opsMatchingLabel('date')).toEqual([])
    expect(opsMatchingLabel('cre')).toEqual(['create'])
  })
})

describe('summaryFieldTerms', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
    i18n.removeResourceBundle('xx', 'history')
  })

  it('reads the named fields off the rendered update summary, only when worded as one', () => {
    expect(summaryFieldTerms('modified Traits, Drives')).toEqual(['Traits', 'Drives'])
    expect(summaryFieldTerms('Modified')).toBeNull()
    expect(summaryFieldTerms('ModifiedTraits')).toBeNull()
    expect(summaryFieldTerms('Traits')).toBeNull()
  })

  it('follows a locale that puts the fields before the verb', async () => {
    i18n.addResourceBundle('xx', 'history', { summary: { modified: '{{fields}} geändert' } })
    await i18n.changeLanguage('xx')
    expect(summaryFieldTerms('Traits geändert')).toEqual(['Traits'])
    expect(summaryFieldTerms('Modified Traits')).toBeNull()
  })
})

describe('removalSummaryTerm', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
    i18n.removeResourceBundle('xx', 'history')
  })

  it('reads the other end off a removal summary typed whole, and any removal off a word of it', () => {
    expect(removalSummaryTerm('Removed when Kael was deleted')).toEqual({
      kind: 'named',
      name: 'Kael',
    })
    expect(removalSummaryTerm('removed when old tom was deleted')).toEqual({
      kind: 'named',
      name: 'old tom',
    })
    expect(removalSummaryTerm('remov')).toEqual({ kind: 'any' })
    expect(removalSummaryTerm('moved')).toBeNull()
    expect(removalSummaryTerm('Kael')).toBeNull()
  })

  it('matches a word of the summary tail, and nothing for an empty term', () => {
    expect(removalSummaryTerm('deleted')).toEqual({ kind: 'any' })
    expect(removalSummaryTerm(' ')).toBeNull()
  })

  it('follows the sentence as it is typed, lead then name then tail', () => {
    expect(removalSummaryTerm('Removed when')).toEqual({ kind: 'any' })
    expect(removalSummaryTerm('was deleted')).toEqual({ kind: 'any' })
    expect(removalSummaryTerm('Removed when Ka')).toEqual({ kind: 'named', name: 'Ka' })
    expect(removalSummaryTerm('removed when old tom')).toEqual({ kind: 'named', name: 'old tom' })
    expect(removalSummaryTerm('Removed when Kael w')).toEqual({ kind: 'named', name: 'Kael' })
    expect(removalSummaryTerm('Removed when Kael was del')).toEqual({ kind: 'named', name: 'Kael' })
    expect(removalSummaryTerm('Removed whenever')).toBeNull()
  })

  it('reads a name typed with runs of spaces, as every other search arm collapses them', () => {
    expect(removalSummaryTerm('Removed  when Zed')).toEqual({ kind: 'named', name: 'Zed' })
    expect(removalSummaryTerm('Removed when  old   tom  was\tdel')).toEqual({
      kind: 'named',
      name: 'old tom',
    })
  })

  it('reads the unknown-other-end wording whole as the removals that render it', () => {
    expect(removalSummaryTerm('Removed when its other end was deleted')).toEqual({
      kind: 'unknown',
    })
  })

  it('follows a locale that puts the name first', async () => {
    i18n.addResourceBundle('xx', 'history', { summary: { removedWith: '{{name}} mit entfernt' } })
    await i18n.changeLanguage('xx')
    expect(removalSummaryTerm('Kael mit entfernt')).toEqual({ kind: 'named', name: 'Kael' })
    expect(removalSummaryTerm('Removed when Kael was deleted')).toBeNull()
  })

  it('matches a word of a name-first tail, and a name typed ahead of it', async () => {
    i18n.addResourceBundle('xx', 'history', { summary: { removedWith: '{{name}} mit entfernt' } })
    await i18n.changeLanguage('xx')
    expect(removalSummaryTerm('entf')).toEqual({ kind: 'any' })
    expect(removalSummaryTerm('Kael mi')).toEqual({ kind: 'named', name: 'Kael' })
    expect(removalSummaryTerm('Kael')).toBeNull()
  })
})
