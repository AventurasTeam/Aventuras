import { describe, expect, it } from 'vitest'

import { TEMPLATE_IDS } from './ids'
import {
  DISPLAY_GROUP_NAMES,
  DISPLAY_GROUPS,
  TEMPLATE_GROUPS,
  TEMPLATE_VARIABLES,
  VARIABLES,
  validateRegistry,
  variableNamesForTemplate,
  variablesForTemplate,
  type PromptRegistry,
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

  // The editor files a variable by its category.
  it("defines the chapter group's variables, each under its display group", () => {
    expect(VARIABLES.chapter.map((v) => [v.name, v.category])).toEqual([
      ['entries', 'Story'],
      ['previousChapterSummary', 'Story'],
      ['threads', 'Plot'],
      ['mode', 'Story Config'],
      ['lead', 'Entities'],
      ['narration', 'Story Config'],
      ['partSummaries', 'Story'],
      ['closeTurns', 'Story'],
      ['closeCharacters', 'Entities'],
      ['closeFactions', 'Entities'],
      ['closeThreads', 'Plot'],
      ['closeWritesSoFar', 'Story'],
      ['closeSoftCaps', 'Story Config'],
      ['closeHappeningClusters', 'Plot'],
      ['closeLore', 'Retrieval'],
      ['closeLoreLimits', 'Story Config'],
      ['closeUpkeepRows', 'Entities'],
      ['closeUpkeepHappenings', 'Plot'],
      ['closeLifecycleRows', 'Entities'],
      ['closeAwarenessRows', 'Plot'],
      ['closeChapterSummary', 'Story'],
      ['closeChapterTurns', 'Story'],
      ['boundaryCandidates', 'Story'],
      ['boundaryLengthFrom', 'Story Config'],
      ['boundaryLengthTo', 'Story Config'],
      ['boundaryActiveThreads', 'Plot'],
    ])
  })

  // memory/chapter-close.md → Phase 2: the metadata and part calls read the first two, a close task
  // its lead, and the merge the part summaries.
  it("types the chapter group's lead, narration and part summaries", () => {
    const typeOf = (name: string) => VARIABLES.chapter.find((v) => v.name === name)?.type
    expect(typeOf('lead')).toBe('{ id?, name } | null')
    expect(typeOf('narration')).toBe("'first' | 'second' | 'third'")
    expect(typeOf('partSummaries')).toBe('string[]')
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
    for (const v of ALL_VARIABLES) expect(groupsListing(v.name), v.name).toEqual([v.category])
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

describe('validateRegistry', () => {
  const variable = (name: string) => ({
    name,
    type: 'string',
    category: 'Story' as const,
    description: 'A fixture variable.',
  })

  const FIXTURE: PromptRegistry = {
    templateGroups: { tale: 'generationContext', cast: 'wizard', tone: 'wizard' },
    variables: {
      generationContext: [variable('entries')],
      classifierContext: [],
      wizard: [variable('lead'), variable('lore')],
      chapter: [],
      staticContent: [],
    },
    templateVariables: { tale: ['entries'], cast: ['lead', 'lore'], tone: ['lead'] },
    displayGroups: { Story: ['entries'], Entities: ['lead'], Retrieval: ['lore'] },
  }
  const FIXTURE_IDS = ['tale', 'cast', 'tone']
  const fixtureWith = (change: Partial<PromptRegistry>): PromptRegistry => ({
    ...FIXTURE,
    ...change,
  })

  it('returns nothing for the shipped registry', () => {
    expect(validateRegistry(Object.values(TEMPLATE_IDS))).toEqual([])
  })

  it('returns nothing for a fixture registry that agrees with itself', () => {
    expect(validateRegistry(FIXTURE_IDS, FIXTURE)).toEqual([])
  })

  it('raises both unmapped kinds and nothing else for an id outside the registry', () => {
    expect(validateRegistry([...Object.values(TEMPLATE_IDS), 'tmpl_ghost'])).toEqual([
      { kind: 'unmapped-template', id: 'tmpl_ghost' },
      { kind: 'missing-template-variables', id: 'tmpl_ghost' },
    ])
  })

  it("does not take a name every object inherits for the registry's own", () => {
    expect(validateRegistry(['constructor', 'toString'], FIXTURE)).toEqual([
      { kind: 'unmapped-template', id: 'constructor' },
      { kind: 'missing-template-variables', id: 'constructor' },
      { kind: 'unmapped-template', id: 'toString' },
      { kind: 'missing-template-variables', id: 'toString' },
    ])
  })

  it('reports a template with an entry and no group, whose names it checks for repeats alone', () => {
    const registry = fixtureWith({
      templateVariables: { ...FIXTURE.templateVariables, stray: ['anything', 'anything'] },
    })
    expect(validateRegistry(['stray'], registry)).toEqual([
      { kind: 'unmapped-template', id: 'stray' },
      { kind: 'duplicate-template-variable', id: 'stray', name: 'anything' },
    ])
  })

  it('reports a template with a group and no entry', () => {
    const registry = fixtureWith({
      templateGroups: { ...FIXTURE.templateGroups, bare: 'wizard' },
    })
    expect(validateRegistry(['bare'], registry)).toEqual([
      { kind: 'missing-template-variables', id: 'bare' },
    ])
  })

  it("reports an entry's name its own group does not define, another group's included", () => {
    const registry = fixtureWith({
      templateVariables: {
        ...FIXTURE.templateVariables,
        cast: ['lead', 'lore', 'leed', 'entries', 'leed'],
      },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'unknown-template-variable', id: 'cast', name: 'leed' },
      { kind: 'unknown-template-variable', id: 'cast', name: 'entries' },
      { kind: 'duplicate-template-variable', id: 'cast', name: 'leed' },
    ])
  })

  it('reports a name an entry repeats once, however often', () => {
    const registry = fixtureWith({
      templateVariables: { ...FIXTURE.templateVariables, cast: ['lead', 'lore', 'lead', 'lead'] },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'duplicate-template-variable', id: 'cast', name: 'lead' },
    ])
  })

  it('reports a name a group defines twice once', () => {
    const registry = fixtureWith({
      variables: {
        ...FIXTURE.variables,
        wizard: [variable('lead'), variable('lore'), variable('lead')],
      },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'duplicate-group-variable', group: 'wizard', name: 'lead' },
    ])
  })

  it("reports a group's variable none of its templates lists", () => {
    const registry = fixtureWith({
      variables: {
        ...FIXTURE.variables,
        wizard: [variable('lead'), variable('lore'), variable('opening')],
      },
      displayGroups: { ...FIXTURE.displayGroups, Story: ['entries', 'opening'] },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'orphan-group-variable', group: 'wizard', name: 'opening' },
    ])
  })

  it("reports a group's variable only another group's template lists", () => {
    const registry = fixtureWith({
      variables: {
        ...FIXTURE.variables,
        wizard: [variable('lead'), variable('lore'), variable('entries')],
      },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'orphan-group-variable', group: 'wizard', name: 'entries' },
    ])
  })

  // `lore` is the cast template's alone, and only the tone template is checked.
  it("judges orphans over the registry's templates, not the ids it is given", () => {
    expect(validateRegistry(['tone'], FIXTURE)).toEqual([])
  })

  it('raises no orphan for a group with no template, but still a repeat', () => {
    const registry = fixtureWith({
      variables: { ...FIXTURE.variables, chapter: [variable('closeLore'), variable('closeLore')] },
      displayGroups: { ...FIXTURE.displayGroups, Retrieval: ['lore', 'closeLore'] },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'duplicate-group-variable', group: 'chapter', name: 'closeLore' },
    ])
  })

  it('reports a display-group name no group defines', () => {
    const registry = fixtureWith({
      displayGroups: { ...FIXTURE.displayGroups, Plot: ['happenings'] },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'dangling-display-variable', displayGroup: 'Plot', name: 'happenings' },
    ])
  })

  it('reports a defined name no display group holds once, though two groups define it', () => {
    const registry = fixtureWith({
      variables: {
        ...FIXTURE.variables,
        generationContext: [variable('entries'), variable('lore')],
      },
      templateVariables: { ...FIXTURE.templateVariables, tale: ['entries', 'lore'] },
      displayGroups: { Story: ['entries'], Entities: ['lead'] },
    })
    expect(validateRegistry(FIXTURE_IDS, registry)).toEqual([
      { kind: 'ungrouped-variable', name: 'lore' },
    ])
  })

  // The wizard group is written first here: the order is CONTEXT_GROUPS', not the object's.
  it('lists issues by the ids given, then by context group, then by display group', () => {
    const registry: PromptRegistry = {
      templateGroups: FIXTURE.templateGroups,
      variables: {
        wizard: [variable('lead'), variable('lore'), variable('opening')],
        generationContext: [variable('entries'), variable('entries'), variable('turns')],
        classifierContext: [],
        chapter: [],
        staticContent: [],
      },
      templateVariables: {
        tale: ['entries'],
        cast: ['lead', 'ghost', 'lead', 'lore'],
        tone: ['lead'],
      },
      displayGroups: {
        Story: ['entries', 'phantom', 'opening'],
        Entities: ['lead'],
        Retrieval: ['lore'],
      },
    }
    expect(validateRegistry(['cast', 'nowhere', 'tale'], registry)).toEqual([
      { kind: 'unknown-template-variable', id: 'cast', name: 'ghost' },
      { kind: 'duplicate-template-variable', id: 'cast', name: 'lead' },
      { kind: 'unmapped-template', id: 'nowhere' },
      { kind: 'missing-template-variables', id: 'nowhere' },
      { kind: 'duplicate-group-variable', group: 'generationContext', name: 'entries' },
      { kind: 'orphan-group-variable', group: 'generationContext', name: 'turns' },
      { kind: 'orphan-group-variable', group: 'wizard', name: 'opening' },
      { kind: 'dangling-display-variable', displayGroup: 'Story', name: 'phantom' },
      { kind: 'ungrouped-variable', name: 'turns' },
    ])
  })
})
