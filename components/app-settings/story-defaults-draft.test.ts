import { describe, expect, it } from 'vitest'

import type { ComposerPrefs } from '@/components/story-settings/composer-prefs'
import type { HeadroomWindow } from '@/components/story-settings/memory-headroom-state'
import type { MemoryKnobsDraft } from '@/components/story-settings/memory-knobs'
import type { AppSettingsOp, DefaultStorySettingsPatch } from '@/lib/actions'

import {
  budgetsSummaryState,
  composerDefaultsOf,
  composerDefaultsOps,
  memoryDefaultsOf,
  memoryDefaultsOps,
} from './story-defaults-draft'

const CODE_KNOBS: MemoryKnobsDraft = {
  chapterTokenThreshold: 24000,
  chapterAutoClose: true,
  fullChapterInBuffer: false,
  partialChapterBuffer: 10,
  protectedBuffer: 10,
  classifierContextEntries: 4,
  classifierCadence: 5,
  piggybackMode: 'off',
  classifierMentionedPlaces: false,
  retrievalBudgets: { entities: 1200, lore: 1800, happenings: 1500, threads: 400, chapters: 600 },
  keywordRetrieval: {
    mode: 'boost',
    budgetShare: 0.5,
    scanEntries: 1,
    cascade: false,
    cascadeMaxDepth: 2,
  },
}

const CODE_PREFS: ComposerPrefs = {
  composerModesEnabled: true,
  composerWrapPov: 'first',
  suggestionsEnabled: true,
  suggestionCount: 3,
}

const onePatch = (patch: DefaultStorySettingsPatch): readonly AppSettingsOp[] => [
  { kind: 'patch-default-story-settings', patch },
]

describe('memoryDefaultsOf', () => {
  it('is the code defaults with nothing stored', () => {
    expect(memoryDefaultsOf({})).toStrictEqual(CODE_KNOBS)
  })

  it('takes a stored knob over its code default, a nested one whole', () => {
    const retrievalBudgets = {
      entities: 100,
      lore: 200,
      happenings: 300,
      threads: 400,
      chapters: 500,
    }
    expect(memoryDefaultsOf({ classifierCadence: 7, retrievalBudgets })).toStrictEqual({
      ...CODE_KNOBS,
      classifierCadence: 7,
      retrievalBudgets,
    })
  })

  it('leaves out a stored default that is no knob', () => {
    expect(
      memoryDefaultsOf({ embeddingBackend: 'provider', effectiveDim: 512, suggestionCount: 5 }),
    ).toStrictEqual(CODE_KNOBS)
  })
})

describe('memoryDefaultsOps', () => {
  it('has no op for a draft equal to the stored values', () => {
    expect(memoryDefaultsOps(memoryDefaultsOf({}), memoryDefaultsOf({}))).toEqual([])
    const stored = { classifierCadence: 7 }
    expect(memoryDefaultsOps(memoryDefaultsOf(stored), memoryDefaultsOf(stored))).toEqual([])
  })

  it('sets the one knob that changed', () => {
    const draft = { ...CODE_KNOBS, classifierCadence: 7 }
    expect(memoryDefaultsOps(draft, memoryDefaultsOf({}))).toStrictEqual(
      onePatch({ set: { classifierCadence: 7 } }),
    )
  })

  it('removes a knob put back to its code default', () => {
    const stored = memoryDefaultsOf({ classifierCadence: 7 })
    expect(memoryDefaultsOps({ ...stored, classifierCadence: 5 }, stored)).toStrictEqual(
      onePatch({ remove: ['classifierCadence'] }),
    )
  })

  // Written again, a stored cadence would undo a save the store never re-read.
  it("leaves out a stored knob the draft didn't change", () => {
    const stored = memoryDefaultsOf({ classifierCadence: 7 })
    expect(memoryDefaultsOps({ ...stored, protectedBuffer: 6 }, stored)).toStrictEqual(
      onePatch({ set: { protectedBuffer: 6 } }),
    )
  })

  it('sets the five budgets whole when one changes', () => {
    const draft = {
      ...CODE_KNOBS,
      retrievalBudgets: { ...CODE_KNOBS.retrievalBudgets, lore: 2000 },
    }
    expect(memoryDefaultsOps(draft, memoryDefaultsOf({}))).toStrictEqual(
      onePatch({
        set: {
          retrievalBudgets: {
            entities: 1200,
            lore: 2000,
            happenings: 1500,
            threads: 400,
            chapters: 600,
          },
        },
      }),
    )
  })

  it('removes a nested knob whose every field is back on the code default', () => {
    const stored = memoryDefaultsOf({
      keywordRetrieval: {
        mode: 'inject',
        budgetShare: 0.25,
        scanEntries: 2,
        cascade: true,
        cascadeMaxDepth: 4,
      },
    })
    const draft = { ...stored, keywordRetrieval: { ...CODE_KNOBS.keywordRetrieval } }
    expect(memoryDefaultsOps(draft, stored)).toStrictEqual(
      onePatch({ remove: ['keywordRetrieval'] }),
    )
  })

  it("splits several changes in one op, each side in the tab's order", () => {
    const stored = memoryDefaultsOf({ chapterAutoClose: false, classifierCadence: 7 })
    const [op] = memoryDefaultsOps(
      {
        ...stored,
        classifierCadence: 5,
        piggybackMode: 'on',
        chapterAutoClose: true,
        chapterTokenThreshold: 48000,
      },
      stored,
    )
    expect(op).toStrictEqual({
      kind: 'patch-default-story-settings',
      patch: {
        set: { chapterTokenThreshold: 48000, piggybackMode: 'on' },
        remove: ['chapterAutoClose', 'classifierCadence'],
      },
    })
    if (op?.kind !== 'patch-default-story-settings') throw new Error('not the patch op')
    expect(Object.keys(op.patch.set ?? {})).toEqual(['chapterTokenThreshold', 'piggybackMode'])
  })

  it('throws on an invalid draft', () => {
    expect(() => memoryDefaultsOps({ ...CODE_KNOBS, classifierCadence: null }, CODE_KNOBS)).toThrow(
      'memory knobs draft is invalid: cadence',
    )
  })
})

describe('composerDefaultsOf', () => {
  it('starts in first person with nothing stored', () => {
    expect(composerDefaultsOf({})).toStrictEqual(CODE_PREFS)
  })

  it('takes each stored pref, and no other key', () => {
    expect(
      composerDefaultsOf({
        composerModesEnabled: false,
        composerWrapPov: 'third',
        suggestionsEnabled: false,
        suggestionCount: 5,
        classifierCadence: 7,
      }),
    ).toStrictEqual({
      composerModesEnabled: false,
      composerWrapPov: 'third',
      suggestionsEnabled: false,
      suggestionCount: 5,
    })
  })
})

describe('composerDefaultsOps', () => {
  it('has no op for a draft equal to the stored values', () => {
    expect(composerDefaultsOps(composerDefaultsOf({}), composerDefaultsOf({}))).toEqual([])
    const stored = composerDefaultsOf({ composerWrapPov: 'third' })
    expect(composerDefaultsOps({ ...stored }, stored)).toEqual([])
  })

  it('sets third person over nothing stored', () => {
    expect(
      composerDefaultsOps({ ...CODE_PREFS, composerWrapPov: 'third' }, composerDefaultsOf({})),
    ).toStrictEqual(onePatch({ set: { composerWrapPov: 'third' } }))
  })

  it('removes a stored third person put back to first', () => {
    const stored = composerDefaultsOf({ composerWrapPov: 'third' })
    expect(composerDefaultsOps({ ...stored, composerWrapPov: 'first' }, stored)).toStrictEqual(
      onePatch({ remove: ['composerWrapPov'] }),
    )
  })

  it("leaves out a stored pref the draft didn't change", () => {
    const stored = composerDefaultsOf({ composerWrapPov: 'third' })
    expect(composerDefaultsOps({ ...stored, suggestionCount: 4 }, stored)).toStrictEqual(
      onePatch({ set: { suggestionCount: 4 } }),
    )
  })

  it("splits several changes in one op, each side in the controls' order", () => {
    const stored = composerDefaultsOf({ composerModesEnabled: false, suggestionCount: 5 })
    expect(
      composerDefaultsOps(
        {
          composerModesEnabled: true,
          composerWrapPov: 'third',
          suggestionsEnabled: false,
          suggestionCount: 3,
        },
        stored,
      ),
    ).toStrictEqual(
      onePatch({
        set: { composerWrapPov: 'third', suggestionsEnabled: false },
        remove: ['composerModesEnabled', 'suggestionCount'],
      }),
    )
  })
})

describe('budgetsSummaryState', () => {
  const KNOWN: HeadroomWindow = { status: 'known', tokens: 8192 }
  const NO_WINDOW: [string, HeadroomWindow][] = [
    ['the window is unknown', { status: 'unknown', providerId: 'prov_local', modelId: 'm' }],
    ['the narrative profile leads to no model', { status: 'unconfigured' }],
  ]
  const INVALID: [string, number | null][] = [
    ['blank', null],
    ['a fraction', 1.5],
  ]
  const draftOf = (
    entities: number | null,
    lore: number,
    happenings: number,
    threads: number,
    chapters: number,
  ): Pick<MemoryKnobsDraft, 'retrievalBudgets'> => ({
    retrievalBudgets: { entities, lore, happenings, threads, chapters },
  })
  const TOTAL_3000 = draftOf(1000, 1000, 500, 250, 250)

  it.each(NO_WINDOW)('is the total alone while %s', (_what, window) => {
    expect(budgetsSummaryState(TOTAL_3000, window)).toStrictEqual({ kind: 'total', total: 3000 })
  })

  it('fits under the window', () => {
    expect(budgetsSummaryState(TOTAL_3000, KNOWN)).toStrictEqual({
      kind: 'fits',
      total: 3000,
      window: 8192,
    })
  })

  it('fits at exactly the window', () => {
    expect(budgetsSummaryState(draftOf(4000, 4000, 192, 0, 0), KNOWN)).toStrictEqual({
      kind: 'fits',
      total: 8192,
      window: 8192,
    })
  })

  it('is over when the total alone is above the window', () => {
    expect(budgetsSummaryState(draftOf(3000, 3000, 1500, 750, 750), KNOWN)).toStrictEqual({
      kind: 'over',
      total: 9000,
      window: 8192,
    })
  })

  it.each(INVALID)('is nothing while a budget is %s', (_what, entities) => {
    expect(budgetsSummaryState(draftOf(entities, 1000, 500, 250, 250), KNOWN)).toBeNull()
  })
})
