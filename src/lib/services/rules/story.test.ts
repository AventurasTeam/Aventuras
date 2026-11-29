import { describe, expect, it } from 'vitest'
import type { StoryEntry } from '#lib/types/index.ts'
import { createRules, completeRules } from './host/creation'
import { buildRuleset } from './host/registry'
import { writeRulesMetadata } from './host/state'
import { fakeModule } from './host/testing'
import type { CheckRecord } from './host/types'
import { coreModule } from './modules/core'
import {
  characterStatsLookup,
  checkForNarration,
  dependentsOf,
  effectiveModuleIds,
  rulesActors,
  storyRuleset,
  toggleModule,
} from './story'

const extra = fakeModule({ id: 'extra', label: '', description: '', requires: ['core'] })
const leaf = fakeModule({ id: 'leaf', label: '', description: '', requires: ['extra'] })
const available = [coreModule, extra, leaf]
type Id = Parameters<typeof toggleModule>[1]
const ids = (...names: string[]) => names as Id[]

describe('effectiveModuleIds', () => {
  it('drops a module that no longer ships, then whatever needed it', () => {
    expect(effectiveModuleIds(['core', 'gone', 'leaf'], available)).toEqual(['core'])
    expect(effectiveModuleIds(['core', 'extra', 'leaf', 'core'], available)).toEqual([
      'core',
      'extra',
      'leaf',
    ])
  })
})

describe('storyRuleset', () => {
  it('is null for a story without rules', () => {
    expect(storyRuleset(undefined)).toBeNull()
  })

  it('builds from what is still valid in the stored set', () => {
    const ruleset = storyRuleset({ system: 'dnd-lite', modules: ids('extra', 'core') }, available)
    expect(ruleset?.ids).toEqual(['core', 'extra'])
  })
})

describe('toggleModule', () => {
  it('switches on what a module requires, and off what requires it', () => {
    expect(toggleModule(ids(), 'leaf' as Id, true, available)).toEqual(['core', 'extra', 'leaf'])
    expect(toggleModule(ids('core', 'extra', 'leaf'), 'core' as Id, false, available)).toEqual([])
    expect(toggleModule(ids('core', 'extra', 'leaf'), 'leaf' as Id, false, available)).toEqual([
      'core',
      'extra',
    ])
  })

  it('names what would go with a module', () => {
    expect(dependentsOf('extra' as Id, ids('core', 'extra', 'leaf'), available)).toEqual(['leaf'])
    expect(dependentsOf('leaf' as Id, ids('core', 'extra', 'leaf'), available)).toEqual([])
  })
})

describe('characters', () => {
  const ruleset = buildRuleset([coreModule], ['core'])
  const sheet = createRules(ruleset, 'sheet')
  const characters = [
    { id: 'hero', name: 'Mira', metadata: writeRulesMetadata({ source: 'wizard' }, sheet) },
    { id: 'cat', name: 'Cat', metadata: { source: 'classifier' } },
    { id: 'junk', name: 'Junk', metadata: { dnd: { v: 9 } } },
  ]

  it('sees only characters with rules data it can read', () => {
    expect(rulesActors(characters).map((a) => a.characterId)).toEqual(['hero'])
  })

  it('gives a stats line only for a story with rules', () => {
    expect(characterStatsLookup(ruleset, characters)('hero')).toContain('HP 9/9')
    expect(characterStatsLookup(ruleset, characters)('cat')).toBeNull()
    expect(characterStatsLookup(null, characters)('hero')).toBeNull()
  })

  it('completes a sheet with a newly enabled module and keeps what it had', () => {
    const counter = fakeModule({
      id: 'counter',
      label: '',
      description: '',
      state: { schema: { safeParse: () => ({ success: true }) }, init: () => ({ n: 1 }) },
    })
    const wider = buildRuleset([coreModule, counter], ['core', 'counter'])
    const hurt = { ...sheet, modules: { core: { ...sheet.modules.core!, hp: 3 } } }
    const completed = completeRules(wider, hurt)
    expect(completed.modules.core?.hp).toBe(3)
    expect((completed.modules as Record<string, unknown>).counter).toEqual({ n: 1 })
    expect(completeRules(ruleset, hurt)).toBe(hurt)
  })
})

describe('checkForNarration', () => {
  const check = { v: 1, kind: 'check' } as CheckRecord
  const entry = (id: string, type: StoryEntry['type'], withCheck = false): StoryEntry =>
    ({ id, type, metadata: withCheck ? { check } : {} }) as StoryEntry

  it('reads the check of the action the narration answers', () => {
    const entries = [entry('a1', 'user_action', true), entry('n1', 'narration')]
    expect(checkForNarration(entries, 'n1')).toBe(check)
  })

  it('does not reach past the previous narration', () => {
    const entries = [
      entry('a1', 'user_action', true),
      entry('n1', 'narration'),
      entry('n2', 'narration'),
    ]
    expect(checkForNarration(entries, 'n2')).toBeNull()
  })

  it('is null for an action without a roll', () => {
    expect(
      checkForNarration([entry('a1', 'user_action'), entry('n1', 'narration')], 'n1'),
    ).toBeNull()
  })
})
