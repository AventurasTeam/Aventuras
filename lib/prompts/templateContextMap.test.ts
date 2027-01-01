import { describe, expect, it } from 'vitest'

import { TEMPLATE_IDS } from './ids'
import {
  BOUNDARY_ONLY_CHAPTER_VARIABLES,
  CLOSE_ONLY_CHAPTER_VARIABLES,
  DISPLAY_GROUP_NAMES,
  DISPLAY_GROUPS,
  MERGE_ONLY_CHAPTER_VARIABLES,
  TEMPLATE_GROUPS,
  TEMPLATE_VARIABLES,
  VARIABLES,
  validateRegistry,
  variableNamesForTemplate,
  variablesForTemplate,
} from './templateContextMap'

const ALL_VARIABLES = Object.values(VARIABLES).flat()

describe('templateContextMap', () => {
  it('maps every shipped template id to a group', () => {
    for (const id of Object.values(TEMPLATE_IDS)) {
      expect(TEMPLATE_GROUPS[id]).toBeDefined()
    }
  })

  // C3: a close's templates read their own group, not generationContext's budgeted entries.
  it("maps the chapter metadata templates, a part's and the merge's too, to the chapter group", () => {
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.chapterMetadata]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.chapterMetadataPart]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.chapterMetadataMerge]).toBe('chapter')
  })

  it("defines the chapter group's variables: the metadata builders', a close task's and boundary's", () => {
    expect(VARIABLES.chapter.map((v) => v.name)).toEqual([
      'entries',
      'previousChapterSummary',
      'threads',
      'mode',
      'lead',
      'narration',
      'partSummaries',
      'closeTurns',
      'closeCharacters',
      'closeFactions',
      'closeThreads',
      'closeWritesSoFar',
      'closeSoftCaps',
      'closeHappeningClusters',
      'closeLore',
      'closeLoreLimits',
      'closeUpkeepRows',
      'closeUpkeepHappenings',
      'closeLifecycleRows',
      'closeAwarenessRows',
      'closeChapterSummary',
      'closeChapterTurns',
      'boundaryCandidates',
      'boundaryLengthFrom',
      'boundaryLengthTo',
      'boundaryActiveThreads',
    ])
  })

  // memory/chapter-close.md → Phase 2: the metadata and part calls read both; a close task its lead.
  it("files the chapter group's lead under Entities and its narration under Story Config, neither close-only", () => {
    const closeOnly: readonly string[] = CLOSE_ONLY_CHAPTER_VARIABLES
    expect(closeOnly).not.toContain('lead')
    expect(closeOnly).not.toContain('narration')
    const defs = VARIABLES.chapter.filter((v) => v.name === 'lead' || v.name === 'narration')
    expect(defs.map((v) => [v.name, v.type, v.category])).toEqual([
      ['lead', '{ id?, name } | null', 'Entities'],
      ['narration', "'first' | 'second' | 'third'", 'Story Config'],
    ])
    expect(DISPLAY_GROUPS.Entities).toContain('lead')
    expect(DISPLAY_GROUPS['Story Config']).toContain('narration')
  })

  // Only a close task's render sets them, so the metadata call may leave them unset.
  it('lists the close-only chapter variables', () => {
    expect(CLOSE_ONLY_CHAPTER_VARIABLES).toEqual([
      'closeTurns',
      'closeCharacters',
      'closeFactions',
      'closeThreads',
      'closeWritesSoFar',
      'closeSoftCaps',
      'closeHappeningClusters',
      'closeLore',
      'closeLoreLimits',
      'closeUpkeepRows',
      'closeUpkeepHappenings',
      'closeLifecycleRows',
      'closeAwarenessRows',
      'closeChapterSummary',
      'closeChapterTurns',
    ])
  })

  // Only the merge of a chapter closed in parts sets it; every other metadata call leaves it unset.
  it('lists the merge-only chapter variable, filed under Story', () => {
    expect(MERGE_ONLY_CHAPTER_VARIABLES).toEqual(['partSummaries'])
    expect(VARIABLES.chapter.find((v) => v.name === 'partSummaries')).toMatchObject({
      type: 'string[]',
      category: 'Story',
    })
    expect(DISPLAY_GROUPS.Story).toContain('partSummaries')
  })

  // Only boundary selection's render sets them (chapter-close.md → Phase 1).
  it('lists the boundary-only chapter variables, each under its display group', () => {
    expect(BOUNDARY_ONLY_CHAPTER_VARIABLES).toEqual([
      'boundaryCandidates',
      'boundaryLengthFrom',
      'boundaryLengthTo',
      'boundaryActiveThreads',
    ])
    const boundaryOnly: readonly string[] = BOUNDARY_ONLY_CHAPTER_VARIABLES
    const defs = VARIABLES.chapter.filter((v) => boundaryOnly.includes(v.name))
    expect(defs.map((v) => [v.name, v.category])).toEqual([
      ['boundaryCandidates', 'Story'],
      ['boundaryLengthFrom', 'Story Config'],
      ['boundaryLengthTo', 'Story Config'],
      ['boundaryActiveThreads', 'Plot'],
    ])
    for (const def of defs) expect(DISPLAY_GROUPS[def.category], def.name).toContain(def.name)
  })

  it('maps the boundary template to the chapter group', () => {
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.chapterBoundary]).toBe('chapter')
  })

  it("maps the close's task templates to the chapter group", () => {
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeHappenings]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeLore]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeUpkeep]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeIdentity]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeThreads]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeLifecycle]).toBe('chapter')
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS.closeAwareness]).toBe('chapter')
  })

  // The editor files a variable by its display group; `category` must name the same one.
  it('files each close-only variable under the display group its category names', () => {
    const closeOnly: readonly string[] = CLOSE_ONLY_CHAPTER_VARIABLES
    const categories = Object.fromEntries(
      VARIABLES.chapter.filter((v) => closeOnly.includes(v.name)).map((v) => [v.name, v.category]),
    )
    expect(categories).toEqual({
      closeTurns: 'Story',
      closeCharacters: 'Entities',
      closeFactions: 'Entities',
      closeThreads: 'Plot',
      closeWritesSoFar: 'Story',
      closeSoftCaps: 'Story Config',
      closeHappeningClusters: 'Plot',
      closeLore: 'Retrieval',
      closeLoreLimits: 'Story Config',
      closeUpkeepRows: 'Entities',
      closeUpkeepHappenings: 'Plot',
      closeLifecycleRows: 'Entities',
      closeAwarenessRows: 'Plot',
      closeChapterSummary: 'Story',
      closeChapterTurns: 'Story',
    })
    for (const [name, category] of Object.entries(categories))
      expect(DISPLAY_GROUPS[category], name).toContain(name)
  })

  it('passes integrity validation on the shipped registry', () => {
    expect(validateRegistry(Object.values(TEMPLATE_IDS))).toEqual([])
  })

  it('reports an unmapped template id', () => {
    const issues = validateRegistry([...Object.values(TEMPLATE_IDS), 'tmpl_ghost'])
    expect(issues).toContainEqual({ kind: 'unmapped-template', id: 'tmpl_ghost' })
  })

  // Canon's six groups, in its order (architecture.md → Variable registry).
  it('groups every variable under its category, each name in exactly one group', () => {
    const groups = ['Story', 'Entities', 'Plot', 'Retrieval', 'Story Config', 'Generation Results']
    expect([...DISPLAY_GROUP_NAMES]).toEqual(groups)
    expect(Object.keys(DISPLAY_GROUPS)).toEqual(groups)

    const groupsListing = (name: string) =>
      Object.entries(DISPLAY_GROUPS).flatMap(([group, names]) =>
        names.filter((listed) => listed === name).map(() => group),
      )
    // Four context groups define `lead`.
    expect(ALL_VARIABLES.filter((v) => v.name === 'lead')).toHaveLength(4)
    expect(groupsListing('lead')).toEqual(['Entities'])
    expect(
      ALL_VARIABLES.map((v) => v.name).filter((name) => groupsListing(name).length !== 1),
    ).toEqual([])
  })

  // Every variable whose rows carry an entity's `state` documents the view's structure.
  it('documents the state view on every variable that carries one', () => {
    const carriers = [
      'entities',
      'structuralLocation',
      'structuralPinnedEntities',
      'structuralSceneFactions',
      'retrievedEntities',
      'looseItems',
      'namedCharacters',
    ]
    const defs = VARIABLES.generationContext.filter((v) => carriers.includes(v.name))
    expect(defs.map((v) => v.name).sort()).toEqual([...carriers].sort())
    for (const def of defs) {
      expect(
        def.infoFields?.map((f) => f.name),
        def.name,
      ).toContain('state.holdings')
    }
  })

  // The editor's autocomplete offers these after `entry.`: the whole turn, not its mark alone.
  it('lists the fields of a turn on every variable that carries lead marks', () => {
    const turn = ['position', 'kind', 'content', 'leadMark']
    const names = (group: 'generationContext' | 'chapter', name: string) =>
      VARIABLES[group].find((v) => v.name === name)?.infoFields?.map((f) => f.name)

    expect(names('generationContext', 'entries')).toEqual(turn)
    expect(names('generationContext', 'lastTurns')).toEqual(turn)
    expect(names('chapter', 'entries')).toEqual(turn)
  })

  it('gives every infoFields entry a name, a type and a description', () => {
    const blanks = ALL_VARIABLES.flatMap((v) =>
      (v.infoFields ?? [])
        .filter((f) => !f.name.trim() || !f.type.trim() || !f.description.trim())
        .map((f) => `${v.name}.${f.name}`),
    )
    expect(blanks).toEqual([])
  })

  it('reports a dangling display variable', () => {
    const issues = validateRegistry(Object.values(TEMPLATE_IDS), { Bogus: ['nonexistent_var'] })
    expect(issues).toContainEqual({
      kind: 'dangling-display-variable',
      displayGroup: 'Bogus',
      name: 'nonexistent_var',
    })
  })
})

type UniformTemplate =
  | 'perTurnNarrative'
  | 'piggybackFallbackClassifier'
  | 'suggestionRefresh'
  | 'periodicClassifier'

// Stated, not derived: each is the keys its template's render passes, in entry order.
const EXPECTED_ENTRIES: Record<Exclude<keyof typeof TEMPLATE_IDS, UniformTemplate>, string> = {
  chapterBoundary: 'boundaryCandidates boundaryLengthFrom boundaryLengthTo boundaryActiveThreads',
  chapterMetadata: 'entries previousChapterSummary threads mode lead narration',
  chapterMetadataPart: 'entries previousChapterSummary threads mode lead narration',
  chapterMetadataMerge: 'partSummaries previousChapterSummary threads',
  closeHappenings: 'mode lead closeWritesSoFar closeHappeningClusters',
  closeAwareness:
    'mode lead closeWritesSoFar closeAwarenessRows closeChapterSummary closeChapterTurns',
  closeLore: 'mode lead closeWritesSoFar closeTurns closeLore closeLoreLimits',
  closeIdentity:
    'mode lead closeWritesSoFar closeTurns closeCharacters closeFactions closeSoftCaps',
  closeThreads: 'mode lead closeWritesSoFar closeTurns closeThreads',
  closeUpkeep: 'mode lead closeWritesSoFar closeTurns closeUpkeepRows closeUpkeepHappenings',
  closeLifecycle: 'mode lead closeWritesSoFar closeTurns closeLifecycleRows',
  wizardOpening: 'definition leadEntityId lead startTime cast opening lore guidance',
  wizardTitleChips: 'definition leadEntityId lead startTime cast opening lore guidance',
  wizardDescription: 'definition leadEntityId lead startTime cast opening lore guidance',
  wizardGenre: 'definition leadEntityId lead startTime cast opening lore guidance',
  wizardTone: 'definition leadEntityId lead startTime cast opening lore guidance',
  wizardSetting: 'definition leadEntityId lead startTime cast opening lore guidance',
  wizardLore: 'definition leadEntityId lead startTime cast opening lore guidance suggested',
  wizardCast: 'definition leadEntityId lead startTime cast opening lore guidance suggested',
  wizardOpeningRefine:
    'definition leadEntityId lead startTime cast opening lore current instruction',
  wizardDescriptionRefine:
    'definition leadEntityId lead startTime cast opening lore current instruction',
  wizardGenreRefine: 'definition leadEntityId lead startTime cast opening lore current instruction',
  wizardToneRefine: 'definition leadEntityId lead startTime cast opening lore current instruction',
  wizardSettingRefine:
    'definition leadEntityId lead startTime cast opening lore current instruction',
}

describe('TEMPLATE_VARIABLES', () => {
  it.each(Object.entries(EXPECTED_ENTRIES))('lists what the %s render passes', (key, names) => {
    const id = TEMPLATE_IDS[key as keyof typeof TEMPLATE_IDS]
    expect(TEMPLATE_VARIABLES[id]).toEqual(names.split(' '))
  })

  it.each([
    ['perTurnNarrative', 'generationContext', 38],
    ['piggybackFallbackClassifier', 'generationContext', 38],
    ['suggestionRefresh', 'generationContext', 38],
    ['periodicClassifier', 'classifierContext', 10],
  ] as const)('gives %s every %s variable', (key, group, count) => {
    const entry = TEMPLATE_VARIABLES[TEMPLATE_IDS[key]]
    expect(entry).toHaveLength(count)
    expect(entry).toEqual(VARIABLES[group].map((v) => v.name))
  })
})

describe('variablesForTemplate and variableNamesForTemplate', () => {
  // Neither entry follows its group's own order, so a lookup that walked the group would fail.
  it.each([
    ['closeLore', 'chapter'],
    ['wizardOpeningRefine', 'wizard'],
  ] as const)("resolve %s's entry against the %s group, in entry order", (key, group) => {
    const id = TEMPLATE_IDS[key]
    const names = EXPECTED_ENTRIES[key].split(' ')
    const defs = variablesForTemplate(id)
    expect(defs.map((v) => v.name)).toEqual(names)
    expect(defs.filter((v) => !VARIABLES[group].includes(v))).toEqual([])
    expect(variableNamesForTemplate(id)).toEqual(new Set(names))
  })

  it('resolve a uniform template to its whole group', () => {
    const id = TEMPLATE_IDS.perTurnNarrative
    expect(variablesForTemplate(id)).toEqual(VARIABLES.generationContext)
    expect(variableNamesForTemplate(id)).toEqual(
      new Set(VARIABLES.generationContext.map((v) => v.name)),
    )
  })

  // `lead` is defined in four groups, each worded for its own templates.
  it.each([
    [TEMPLATE_IDS.perTurnNarrative, 'generationContext'],
    [TEMPLATE_IDS.closeLore, 'chapter'],
    [TEMPLATE_IDS.wizardOpening, 'wizard'],
  ] as const)("give %s the %s group's own lead", (id, group) => {
    const lead = variablesForTemplate(id).find((v) => v.name === 'lead')
    expect(lead).toBeDefined()
    expect(lead).toBe(VARIABLES[group].find((v) => v.name === 'lead'))
  })
})
