// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SaveOutcome } from '@/components/settings/save-session-core'
import type { ComposerControls } from '@/components/story-settings/composer-controls'
import type { ComposerPrefs } from '@/components/story-settings/composer-prefs'
import type {
  ClassifierCadenceSection,
  RetrievalBudgetsSection,
} from '@/components/story-settings/memory-knob-sections'
import { commitAppSettingsOps, setEmbedderDefaults } from '@/lib/actions'
import { seedSettings } from '@/lib/actions/settings/__tests__/settings-fixtures'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toastStore } from '@/lib/toast'

import type { LoreCreateCapRow } from './lore-create-cap-row'
import {
  AppSettingsSaveSession,
  useAppSettingsSaveSession,
  type AppSettingsSaveSessionApi,
} from './save-session'
import type { SettingsLinkParams } from './settings-links'
import type { StoryDefaultsBudgetsSummary } from './story-defaults-budgets-summary'
import { StoryDefaultsComposerPanel } from './story-defaults-composer-panel'
import { StoryDefaultsMemoryPanel } from './story-defaults-memory-panel'
import type { AppSettingsRailTabId } from './tabs'
import { useAppSettingsTabs, type AppSettingsTabs } from './use-app-settings-tabs'

// Wrapped, not replaced: the commit runs for real over the test db, and a test can hold one.
vi.mock('@/lib/actions', async (importOriginal) => {
  const actual = await importOriginal<{ commitAppSettingsOps: typeof commitAppSettingsOps }>()
  return { ...actual, commitAppSettingsOps: vi.fn(actual.commitAppSettingsOps) }
})
const commitSpy = vi.mocked(commitAppSettingsOps)

type SectionProps = ComponentProps<typeof ClassifierCadenceSection>
type BudgetsProps = ComponentProps<typeof RetrievalBudgetsSection>

/** What the panels handed their stubbed parts, as last rendered. */
const shown = vi.hoisted(() => ({
  /** By section, in the order they first rendered. */
  sections: new Map<string, unknown>(),
  summary: null as unknown,
  cap: null as unknown,
  composer: null as unknown,
  manage: () => {},
}))

// The unit project can't load the parts' RN-Web chrome.
vi.mock('@/components/story-settings/memory-knob-sections', () => {
  const record = (name: string, props: unknown) => {
    shown.sections.set(name, props)
    return null
  }
  return {
    ChapterCloseSection: (props: SectionProps) => record('chapterClose', props),
    PromptContextSection: (props: SectionProps) => record('promptContext', props),
    ClassifierCadenceSection: (props: SectionProps) => record('classifier', props),
    RetrievalBudgetsSection: (props: BudgetsProps) => {
      record('budgets', props)
      return props.summarySlot
    },
    KeywordRetrievalSection: (props: SectionProps) => record('keyword', props),
  }
})
vi.mock('@/components/compounds/embedder-default-card', () => ({
  EmbedderDefaultCard: ({ onManage }: { onManage: () => void }) => {
    shown.manage = onManage
    return null
  },
}))
vi.mock('./lore-create-cap-row', () => ({
  LoreCreateCapRow: (props: unknown) => {
    shown.cap = props
    return null
  },
}))
vi.mock('./story-defaults-budgets-summary', () => ({
  StoryDefaultsBudgetsSummary: (props: unknown) => {
    shown.summary = props
    return null
  },
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/heading', () => ({ Heading: () => null }))
vi.mock('@/components/story-settings/composer-controls', () => ({
  ComposerControls: (props: unknown) => {
    shown.composer = props
    return null
  },
}))

const section = () => shown.sections.get('classifier') as SectionProps
const summary = () => shown.summary as ComponentProps<typeof StoryDefaultsBudgetsSummary>
const cap = () => shown.cap as ComponentProps<typeof LoreCreateCapRow>
const composer = () => shown.composer as ComponentProps<typeof ComposerControls>

const CLEAN_SAVE: SaveOutcome = { status: 'committed', stillDirty: false, storeStale: false }

let seeded: Awaited<ReturnType<typeof seedSettings>>

beforeEach(async () => {
  shown.sections.clear()
  seeded = await seedSettings()
  commitSpy.mockClear()
})

afterEach(() => {
  cleanup()
  resetAllStores()
  toastStore.__reset()
})

const rowDefaults = () =>
  JSON.parse(String(seeded.row().default_story_settings)) as Record<string, unknown>

/** Holds the next commit until released, then runs the real one. */
function holdNextCommit(): () => void {
  const real = commitSpy.getMockImplementation()
  if (real === undefined) throw new Error('commitAppSettingsOps is not wrapped')
  const gate = Promise.withResolvers<void>()
  commitSpy.mockImplementationOnce(async (ops, ctx) => {
    await gate.promise
    return real(ops, ctx)
  })
  return () => gate.resolve()
}

/** `panel` on its tab, under the route's own session and tab hook. */
function mountTab(
  tab: AppSettingsRailTabId,
  panel: (requestTab: AppSettingsTabs['requestTab']) => ReactNode,
) {
  const held: { session: AppSettingsSaveSessionApi | null; tabs: AppSettingsTabs | null } = {
    session: null,
    tabs: null,
  }
  const params: SettingsLinkParams = { tab }
  const clearParams = () => {}
  function Surface() {
    const session = useAppSettingsSaveSession()
    const tabs = useAppSettingsTabs({
      params,
      clearParams,
      isPhone: false,
      isDirty: session.snapshot.dirtyFields.length > 0,
      requestLeave: session.requestLeave,
    })
    held.session = session
    held.tabs = tabs
    return panel(tabs.requestTab)
  }
  render(
    <AppSettingsSaveSession ctx={seeded.ctx}>
      <Surface />
    </AppSettingsSaveSession>,
  )
  const session = () => {
    if (held.session === null) throw new Error('The session is not mounted')
    return held.session
  }
  return {
    session,
    activeTab: () => held.tabs?.activeTab,
    dirty: () => session().snapshot.dirtyFields,
    save: () => act(() => session().save()),
  }
}

function mountMemory() {
  return {
    ...mountTab('memory', (requestTab) => <StoryDefaultsMemoryPanel requestTab={requestTab} />),
    edit: (over: Partial<SectionProps['draft']>) =>
      act(() => section().onChange({ ...section().draft, ...over })),
  }
}

function mountComposer() {
  return {
    ...mountTab('composer', () => <StoryDefaultsComposerPanel />),
    change: (over: Partial<ComposerPrefs>) =>
      act(() => composer().onChange({ ...composer().value, ...over })),
  }
}

describe('the Memory defaults in the save session', () => {
  it('hand the five sections one live draft, with no gate and no story slot', () => {
    const tab = mountMemory()
    tab.edit({ retrievalBudgets: { ...section().draft.retrievalBudgets, lore: 10 } })

    expect([...shown.sections.keys()]).toEqual([
      'chapterClose',
      'promptContext',
      'classifier',
      'budgets',
      'keyword',
    ])
    for (const props of [...shown.sections.values()] as SectionProps[]) {
      expect(props.draft).toBe(section().draft)
      expect(props.baseline.retrievalBudgets.lore).toBe(1800)
      expect(props.disabled).toBe(false)
    }
    expect(section().recordSlot).toBeUndefined()
    expect(section().statusSlot).toBeUndefined()
    expect(summary().draft.retrievalBudgets.lore).toBe(10)
  })

  it('write an edited cadence alone in one commit, then read clean and let a waiting leave go', async () => {
    const tab = mountMemory()
    tab.edit({ classifierCadence: 7 })
    expect(tab.dirty()).toEqual(['classifier cadence'])
    const proceed = vi.fn<() => void>()
    act(() => tab.session().requestLeave(proceed))
    expect(proceed).not.toHaveBeenCalled()

    expect(await tab.save()).toEqual(CLEAN_SAVE)

    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [{ kind: 'patch-default-story-settings', patch: { set: { classifierCadence: 7 } } }],
      seeded.ctx,
    )
    expect(rowDefaults()).toMatchObject({ classifierCadence: 7 })
    expect(section().draft.classifierCadence).toBe(7)
    expect(tab.dirty()).toEqual([])
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(tab.session().pendingLeave).toBe(false)
  })

  // The cap is edited first, and its section's id sorts first: only the ranks put the knobs ahead.
  it('commit a knob and the lore cap together, the knob listed first', async () => {
    const tab = mountMemory()
    act(() => cap().onChange(0))
    tab.edit({ classifierCadence: 7 })
    expect(tab.dirty()).toEqual(['classifier cadence', 'lore creates per chapter'])

    expect(await tab.save()).toEqual(CLEAN_SAVE)

    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [
        { kind: 'patch-default-story-settings', patch: { set: { classifierCadence: 7 } } },
        { kind: 'set-lore-create-cap', value: 0 },
      ],
      seeded.ctx,
    )
    expect(seeded.runInTransaction).toHaveBeenCalledTimes(1)
    expect(rowDefaults()).toMatchObject({ classifierCadence: 7 })
    expect(seeded.row().close_lore_create_cap).toBe(0)
    expect(cap().value).toBe(0)
    expect(tab.dirty()).toEqual([])
  })

  it('go back to what is stored on Discard, writing nothing', () => {
    const before = seeded.row()
    const tab = mountMemory()
    tab.edit({ classifierCadence: 7, protectedBuffer: 3 })
    act(() => cap().onChange(0))
    expect(tab.dirty()).toHaveLength(3)

    act(() => tab.session().discard())

    expect(section().draft).toMatchObject({ classifierCadence: 5, protectedBuffer: 10 })
    expect(cap().value).toBe(3)
    expect(tab.dirty()).toEqual([])
    expect(commitSpy).not.toHaveBeenCalled()
    expect(seeded.row()).toEqual(before)
  })

  it('refuse a Save while a knob breaks its rule, naming the rule', async () => {
    const tab = mountMemory()
    act(() => cap().onChange(0))
    tab.edit({ classifierCadence: null })

    expect(await tab.save()).toEqual({
      status: 'invalid',
      reason: 'Classifier cadence must be a whole number of at least 1',
    })
    expect(commitSpy).not.toHaveBeenCalled()
    expect(tab.dirty()).toEqual(['classifier cadence', 'lore creates per chapter'])
  })

  // The draft then shows the old cadence, so a write of the whole group would put it back.
  it('keep what an earlier Save wrote, when its re-read failed, through the next one', async () => {
    const tab = mountMemory()
    tab.edit({ classifierCadence: 7 })
    seeded.breakTheReRead()
    expect(await tab.save()).toEqual({ status: 'committed', stillDirty: false, storeStale: true })
    expect(section().draft.classifierCadence).toBe(5)
    expect(tab.dirty()).toEqual([])

    tab.edit({ protectedBuffer: 3 })
    await tab.save()

    expect(commitSpy).toHaveBeenLastCalledWith(
      [{ kind: 'patch-default-story-settings', patch: { set: { protectedBuffer: 3 } } }],
      seeded.ctx,
    )
    expect(rowDefaults()).toMatchObject({ classifierCadence: 7, protectedBuffer: 3 })
  })

  it('show a default another write changed, and stay clean', async () => {
    const tab = mountMemory()

    await act(async () => {
      seeded.sqlite.exec(
        "UPDATE app_settings SET default_story_settings = json_set(default_story_settings, '$.classifierCadence', 9)",
      )
      await rehydrateAppSettings(seeded.ctx.db)
    })

    expect(section().draft.classifierCadence).toBe(9)
    expect(tab.dirty()).toEqual([])
    expect(await tab.save()).toEqual({ status: 'noop' })
  })

  it('keep the cadence put back while its Save is out, and write it back on the next one', async () => {
    seeded = await seedSettings({ defaultStorySettings: { classifierCadence: 9 } })
    const tab = mountMemory()
    tab.edit({ classifierCadence: 7 })
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = tab.session().save()
    })
    tab.edit({ classifierCadence: 9 })
    expect(tab.dirty()).toEqual([])

    let outcome: SaveOutcome | undefined
    await act(async () => {
      release()
      outcome = await saving
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(rowDefaults()).toEqual({ classifierCadence: 7 })
    expect(section().draft.classifierCadence).toBe(9)
    expect(tab.dirty()).toEqual(['classifier cadence'])

    expect(await tab.save()).toEqual(CLEAN_SAVE)
    expect(rowDefaults()).toEqual({ classifierCadence: 9 })
    expect(tab.dirty()).toEqual([])
  })

  it('keep two knobs changed before the screen redraws', async () => {
    const tab = mountMemory()
    const rendered = section()
    act(() => {
      rendered.onChange({ ...rendered.draft, classifierCadence: 7 })
      rendered.onChange({ ...rendered.draft, protectedBuffer: 3 })
    })
    expect(tab.dirty()).toEqual(['protected buffer', 'classifier cadence'])

    expect(await tab.save()).toEqual(CLEAN_SAVE)

    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [
        {
          kind: 'patch-default-story-settings',
          patch: { set: { protectedBuffer: 3, classifierCadence: 7 } },
        },
      ],
      seeded.ctx,
    )
    expect(rowDefaults()).toMatchObject({ protectedBuffer: 3, classifierCadence: 7 })
  })
})

describe('the embedder card on the Memory tab', () => {
  it('writes at once and leaves the draft and its dirty fields as they were', async () => {
    const tab = mountMemory()
    tab.edit({ protectedBuffer: 3 })

    await act(async () => {
      await setEmbedderDefaults({ backend: 'local', modelId: 'acme/other' }, seeded.ctx)
    })

    expect(appSettingsStore.getAppSettings().embeddingModelId).toBe('acme/other')
    expect(section().draft).toMatchObject({ protectedBuffer: 3, classifierCadence: 5 })
    expect(tab.dirty()).toEqual(['protected buffer'])

    await tab.save()
    expect(rowDefaults()).toMatchObject({ embeddingBackend: 'local', protectedBuffer: 3 })
  })

  it("raises the guard on Manage while the tab is dirty, and Cancel keeps Memory's draft", () => {
    const tab = mountMemory()
    tab.edit({ protectedBuffer: 3 })

    act(() => shown.manage())
    expect(tab.session().pendingLeave).toBe(true)
    expect(tab.activeTab()).toBe('memory')

    act(() => tab.session().resolveLeave('cancel'))
    expect(tab.session().pendingLeave).toBe(false)
    expect(tab.activeTab()).toBe('memory')
    expect(section().draft.protectedBuffer).toBe(3)
    expect(tab.dirty()).toEqual(['protected buffer'])
  })

  it('leads to Embedding models on Manage while the tab is clean', () => {
    const tab = mountMemory()

    act(() => shown.manage())

    expect(tab.session().pendingLeave).toBe(false)
    expect(tab.activeTab()).toBe('embedding-models')
  })
})

describe('the Composer defaults in the save session', () => {
  it('write third person alone, and drop it once it is back on first', async () => {
    const tab = mountComposer()
    expect(composer().value).toEqual({
      composerModesEnabled: true,
      composerWrapPov: 'first',
      suggestionsEnabled: true,
      suggestionCount: 3,
    })
    expect(composer().mode).toBeUndefined()

    tab.change({ composerWrapPov: 'third' })
    expect(tab.dirty()).toEqual(['wrap point of view'])
    expect(await tab.save()).toEqual(CLEAN_SAVE)
    expect(commitSpy).toHaveBeenLastCalledWith(
      [{ kind: 'patch-default-story-settings', patch: { set: { composerWrapPov: 'third' } } }],
      seeded.ctx,
    )
    expect(rowDefaults()).toMatchObject({ composerWrapPov: 'third' })
    expect(tab.dirty()).toEqual([])

    tab.change({ composerWrapPov: 'first' })
    expect(await tab.save()).toEqual(CLEAN_SAVE)
    expect(commitSpy).toHaveBeenLastCalledWith(
      [{ kind: 'patch-default-story-settings', patch: { remove: ['composerWrapPov'] } }],
      seeded.ctx,
    )
    expect(rowDefaults()).not.toHaveProperty('composerWrapPov')
    expect(composer().value.composerWrapPov).toBe('first')
  })

  // Each call carries the whole value the screen last drew, so the second still has the modes on.
  it('hold both of two changes made before the screen redraws', () => {
    const tab = mountComposer()
    const { value, onChange } = composer()

    act(() => {
      onChange({ ...value, composerModesEnabled: false })
      onChange({ ...value, suggestionCount: 5 })
    })

    expect(composer().value).toMatchObject({ composerModesEnabled: false, suggestionCount: 5 })
    expect(tab.dirty()).toEqual(['composer modes', 'suggestion count'])
  })
})
