// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DetailTabs } from '@/components/compounds/detail-tabs'
import type { OverflowMenu } from '@/components/compounds/overflow-menu'
import type { SuggestionCategoriesEditor } from '@/components/compounds/suggestion-categories-editor'
import type { SaveOutcome } from '@/components/settings/save-session-core'
import type { ComposerControls } from '@/components/story-settings/composer-controls'
import type { ComposerPrefs } from '@/components/story-settings/composer-prefs'
import type {
  ClassifierCadenceSection,
  RetrievalBudgetsSection,
} from '@/components/story-settings/memory-knob-sections'
import { commitAppSettingsOps, setEmbedderDefaults } from '@/lib/actions'
import { seedSettings } from '@/lib/actions/settings/__tests__/settings-fixtures'
import type { StoryMode, SuggestionCategory } from '@/lib/db'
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
  editor: null as unknown,
  modes: null as unknown,
  menu: null as unknown,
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
vi.mock('@/components/compounds/suggestion-categories-editor', () => ({
  SuggestionCategoriesEditor: (props: unknown) => {
    shown.editor = props
    return null
  },
}))
vi.mock('@/components/compounds/detail-tabs', () => ({
  DetailTabs: (props: unknown) => {
    shown.modes = props
    return null
  },
}))
vi.mock('@/components/compounds/overflow-menu', () => ({
  OverflowMenu: (props: unknown) => {
    shown.menu = props
    return null
  },
}))
// As the real ones: a pane mounts only while its tab is the shown one.
vi.mock('@/components/ui/tabs', async () => {
  const { createContext, useContext } = await import('react')
  const Shown = createContext('')
  function Tabs({ value, children }: { value: string; children?: ReactNode }) {
    return <Shown.Provider value={value}>{children}</Shown.Provider>
  }
  function TabsContent({ value, children }: { value: string; children?: ReactNode }) {
    return useContext(Shown) === value ? children : null
  }
  return { Tabs, TabsContent }
})
vi.mock('@/components/ui/alert-dialog', () => {
  const Part = ({ children }: { children?: ReactNode }) => children
  const Line = ({ children }: { children?: ReactNode }) => <p>{children}</p>
  return {
    AlertDialog: ({ open, children }: { open?: boolean; children?: ReactNode }) =>
      open === true ? children : null,
    AlertDialogCancel: Part,
    AlertDialogContent: Part,
    AlertDialogDescription: Line,
    AlertDialogFooter: Part,
    AlertDialogHeader: Part,
    AlertDialogTitle: Line,
  }
})
vi.mock('@/components/ui/button', () => ({
  Button: ({
    testID,
    onPress,
    children,
  }: {
    testID?: string
    onPress?: () => void
    children?: ReactNode
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
}))

const section = () => shown.sections.get('classifier') as SectionProps
const summary = () => shown.summary as ComponentProps<typeof StoryDefaultsBudgetsSummary>
const cap = () => shown.cap as ComponentProps<typeof LoreCreateCapRow>
const composer = () => shown.composer as ComponentProps<typeof ComposerControls>
const editor = () => shown.editor as ComponentProps<typeof SuggestionCategoriesEditor>
const modes = () => shown.modes as ComponentProps<typeof DetailTabs>
const menu = () => shown.menu as ComponentProps<typeof OverflowMenu>
const labels = () => editor().categories.map((row) => row.label)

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

/** `panel` on the link's tab, under the route's own session and tab hook. */
function mountTab(params: SettingsLinkParams, panel: (tabs: AppSettingsTabs) => ReactNode) {
  const held: { session: AppSettingsSaveSessionApi | null; tabs: AppSettingsTabs | null } = {
    session: null,
    tabs: null,
  }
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
    return panel(tabs)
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
    openTab: (tab: AppSettingsRailTabId) => act(() => held.tabs?.requestTab(tab)),
    dirty: () => session().snapshot.dirtyFields,
    save: () => act(() => session().save()),
  }
}

function mountMemory(link: SettingsLinkParams = { tab: 'memory' }) {
  return {
    ...mountTab(link, ({ requestTab, activeTab, linkRequest }) => (
      <StoryDefaultsMemoryPanel
        linkRequest={linkRequest}
        active={activeTab === 'memory'}
        requestTab={requestTab}
      />
    )),
    edit: (over: Partial<SectionProps['draft']>) =>
      act(() => section().onChange({ ...section().draft, ...over })),
  }
}

const change = (over: Partial<ComposerPrefs>) =>
  act(() => composer().onChange({ ...composer().value, ...over }))

function mountComposer() {
  return { ...mountTab({ tab: 'composer' }, () => <StoryDefaultsComposerPanel />), change }
}

/** Composer shown, Memory mounted behind it, as the route keeps a tab it has shown. */
function mountBoth() {
  return {
    ...mountTab({ tab: 'composer' }, ({ requestTab, activeTab, linkRequest }) => (
      <>
        <StoryDefaultsComposerPanel />
        <StoryDefaultsMemoryPanel
          linkRequest={linkRequest}
          active={activeTab === 'memory'}
          requestTab={requestTab}
        />
      </>
    )),
    change,
    edit: (over: Partial<SectionProps['draft']>) =>
      act(() => section().onChange({ ...section().draft, ...over })),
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
    expect(section().problem).toBe('cadence')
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

  it('read clean once a Save lands, whatever another write changed while it was out', async () => {
    const tab = mountMemory()
    tab.edit({ classifierCadence: 7 })
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = tab.session().save()
    })
    await act(async () => {
      seeded.sqlite.exec(
        "UPDATE app_settings SET default_story_settings = json_set(default_story_settings, '$.protectedBuffer', 3)",
      )
      await rehydrateAppSettings(seeded.ctx.db)
    })
    expect(section().draft).toMatchObject({ classifierCadence: 7, protectedBuffer: 3 })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      release()
      outcome = await saving
    })

    expect(outcome).toEqual(CLEAN_SAVE)
    expect(rowDefaults()).toMatchObject({ classifierCadence: 7, protectedBuffer: 3 })
    expect(section().draft).toMatchObject({ classifierCadence: 7, protectedBuffer: 3 })
    expect(tab.dirty()).toEqual([])
  })

  it('keep the lore cap put back while its Save is out, and write it back on the next one', async () => {
    const tab = mountMemory()
    act(() => cap().onChange(0))
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = tab.session().save()
    })
    act(() => cap().onChange(3))
    expect(tab.dirty()).toEqual([])

    let outcome: SaveOutcome | undefined
    await act(async () => {
      release()
      outcome = await saving
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(seeded.row().close_lore_create_cap).toBe(0)
    expect(cap().value).toBe(3)
    expect(tab.dirty()).toEqual(['lore creates per chapter'])

    expect(await tab.save()).toEqual(CLEAN_SAVE)
    expect(seeded.row().close_lore_create_cap).toBe(3)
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
  it('keeps a knob’s edit through a write of the embedder defaults, and its Save keeps them', async () => {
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

  // Before its first scroll the landing can't tell a touch here from one on the screen just left.
  it('takes the focus of a link over a touch that comes before the first frame', async () => {
    mountMemory({ tab: 'memory', highlight: 'embedder' })

    const target = screen.getByTestId('story-defaults-memory')
    fireEvent.touchStart(target, { changedTouches: [{ identifier: 0, target }] })

    const head = screen.getByRole('group', { name: 'Embedder default' })
    await waitFor(() => expect(document.activeElement).toBe(head))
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
    expect(composer().mode).toBe('new-stories')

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

  it('go back to the stored prefs on Discard, writing nothing', () => {
    const before = seeded.row()
    const tab = mountComposer()
    const stored = composer().value
    tab.change({ composerWrapPov: 'third', suggestionCount: 5 })
    expect(tab.dirty()).toHaveLength(2)

    act(() => tab.session().discard())

    expect(composer().value).toEqual(stored)
    expect(tab.dirty()).toEqual([])
    expect(commitSpy).not.toHaveBeenCalled()
    expect(seeded.row()).toEqual(before)
  })

  it('keep a count put back while its Save is out, and write it back on the next one', async () => {
    const tab = mountComposer()
    tab.change({ suggestionCount: 5 })
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = tab.session().save()
    })
    tab.change({ suggestionCount: 3 })
    expect(tab.dirty()).toEqual([])

    let outcome: SaveOutcome | undefined
    await act(async () => {
      release()
      outcome = await saving
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(rowDefaults()).toMatchObject({ suggestionCount: 5 })
    expect(composer().value.suggestionCount).toBe(3)
    expect(tab.dirty()).toEqual(['suggestion count'])

    expect(await tab.save()).toEqual(CLEAN_SAVE)
    expect(rowDefaults()).not.toHaveProperty('suggestionCount')
    expect(tab.dirty()).toEqual([])
  })
})

describe('a default whose Save landed, its re-read failed', () => {
  it('keeps the count that Save wrote, once the old one is put back under another field’s Save', async () => {
    const tab = mountComposer()
    tab.change({ suggestionCount: 5 })
    seeded.breakTheReRead()
    expect(await tab.save()).toEqual({ status: 'committed', stillDirty: false, storeStale: true })
    expect(composer().value.suggestionCount).toBe(3)
    seeded.mendTheReRead()

    tab.change({ composerWrapPov: 'third' })
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = tab.session().save()
    })
    tab.change({ suggestionCount: 4 })
    tab.change({ suggestionCount: 3 })
    await act(async () => {
      release()
      await saving
    })

    expect(composer().value).toMatchObject({ suggestionCount: 5, composerWrapPov: 'third' })
    expect(tab.dirty()).toEqual([])
    await tab.save()
    expect(rowDefaults()).toMatchObject({ suggestionCount: 5, composerWrapPov: 'third' })
  })

  it('keeps the rename that Save wrote, a space typed after the old name on the way to Memory', async () => {
    seeded = await seedSettings({ defaultSuggestionCategories: PALETTES })
    const tab = mountBoth()
    rename('adv_strike', 'Hit')
    seeded.breakTheReRead()
    expect(await tab.save()).toEqual({ status: 'committed', stillDirty: false, storeStale: true })
    seeded.mendTheReRead()
    rename('adv_strike', 'Strike ')
    expect(labels()).toEqual(['Strike ', 'Talk'])
    expect(tab.dirty()).toEqual([])

    tab.openTab('memory')
    expect(tab.activeTab()).toBe('memory')
    tab.edit({ classifierCadence: 7 })
    expect(await tab.save()).toEqual(CLEAN_SAVE)

    expect(labels()).toEqual(['Hit', 'Talk'])
    expect(tab.dirty()).toEqual([])
    await tab.save()
    expect(rowPalettes()).toEqual({
      ...PALETTES,
      adventure: [category('adv_strike', 'Hit', 0), category('adv_talk', 'Talk', 1)],
    })
  })
})

function category(id: string, label: string, order: number): SuggestionCategory {
  return { id, label, promptHint: '', color: 'red', enabled: true, order }
}

const PALETTES = {
  adventure: [category('adv_strike', 'Strike', 0), category('adv_talk', 'Talk', 1)],
  creative: [category('cre_beat', 'Beat', 0), category('cre_turn', 'Turn', 1)],
}

const rowPalettes = () => JSON.parse(String(seeded.row().default_suggestion_categories)) as unknown

const showMode = (mode: StoryMode) => act(() => modes().onValueChange(mode))

const rename = (id: string, label: string) =>
  act(() =>
    editor().onChange(editor().categories.map((row) => (row.id === id ? { ...row, label } : row))),
  )

describe('the default palettes in the save session', () => {
  beforeEach(async () => {
    seeded = await seedSettings({ defaultSuggestionCategories: PALETTES })
  })

  // Creative is edited first, and each palette's section id sorts before the prefs': the ranks
  // alone put the prefs first.
  it('commit with the prefs in one call, in the order the tab shows them', async () => {
    const tab = mountComposer()
    showMode('creative')
    rename('cre_beat', 'Pulse')
    showMode('adventure')
    rename('adv_strike', 'Hit')
    tab.change({ suggestionCount: 5 })
    expect(tab.dirty()).toEqual([
      'suggestion count',
      'Adventure suggestion categories',
      'Creative suggestion categories',
    ])

    expect(await tab.save()).toEqual(CLEAN_SAVE)

    const adventure = [category('adv_strike', 'Hit', 0), category('adv_talk', 'Talk', 1)]
    const creative = [category('cre_beat', 'Pulse', 0), category('cre_turn', 'Turn', 1)]
    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [
        { kind: 'patch-default-story-settings', patch: { set: { suggestionCount: 5 } } },
        { kind: 'set-default-suggestion-categories', mode: 'adventure', categories: adventure },
        { kind: 'set-default-suggestion-categories', mode: 'creative', categories: creative },
      ],
      seeded.ctx,
    )
    expect(rowPalettes()).toEqual({ adventure, creative })
    expect(tab.dirty()).toEqual([])
  })

  it('keep a hidden mode’s edit, which still reads as unsaved', () => {
    const tab = mountComposer()
    rename('adv_strike', 'Hit')

    showMode('creative')
    expect(labels()).toEqual(['Beat', 'Turn'])
    expect(tab.dirty()).toEqual(['Adventure suggestion categories'])

    showMode('adventure')
    expect(labels()).toEqual(['Hit', 'Talk'])
  })

  it('name the mode whose labels refuse the Save, shown or not', async () => {
    const tab = mountComposer()
    rename('adv_talk', 'strike')
    showMode('creative')
    rename('cre_beat', 'Pulse')

    expect(await tab.save()).toEqual({
      status: 'invalid',
      reason: 'Adventure: Two categories share a label',
    })
    expect(commitSpy).not.toHaveBeenCalled()
  })

  it('name Creative when it is the one whose labels refuse the Save', async () => {
    const tab = mountComposer()
    showMode('creative')
    rename('cre_turn', 'beat')

    expect(await tab.save()).toEqual({
      status: 'invalid',
      reason: 'Creative: Two categories share a label',
    })
    expect(commitSpy).not.toHaveBeenCalled()
  })

  it('read clean over two equal labels already stored, and let a pref save', async () => {
    const stored = {
      ...PALETTES,
      adventure: [category('adv_strike', 'Strike', 0), category('adv_talk', 'STRIKE', 1)],
    }
    seeded = await seedSettings({ defaultSuggestionCategories: stored })
    const tab = mountComposer()
    expect(tab.dirty()).toEqual([])

    tab.change({ suggestionCount: 5 })
    expect(await tab.save()).toEqual(CLEAN_SAVE)

    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [{ kind: 'patch-default-story-settings', patch: { set: { suggestionCount: 5 } } }],
      seeded.ctx,
    )
    expect(rowPalettes()).toEqual(stored)
  })

  it('commit an emptied list as an empty one, and say what new stories then get', async () => {
    const tab = mountComposer()
    act(() => editor().onChange([]))
    const line = 'No categories set: new adventure stories start with the built-in ones.'
    expect(screen.getByText(line)).toBeTruthy()

    expect(await tab.save()).toEqual(CLEAN_SAVE)

    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [{ kind: 'set-default-suggestion-categories', mode: 'adventure', categories: [] }],
      seeded.ctx,
    )
    expect(rowPalettes()).toEqual({ adventure: [], creative: PALETTES.creative })
    expect(screen.getByText(line)).toBeTruthy()
    showMode('creative')
    expect(screen.queryByText(/^No categories set/)).toBeNull()
  })

  it('read a space typed after a label as no edit, and give it up to a rename', async () => {
    const tab = mountComposer()
    rename('adv_strike', 'Strike ')
    expect(labels()).toEqual(['Strike ', 'Talk'])
    expect(tab.dirty()).toEqual([])

    await act(async () => {
      seeded.sqlite.exec(
        "UPDATE app_settings SET default_suggestion_categories = json_set(default_suggestion_categories, '$.adventure[0].label', 'Hit')",
      )
      await rehydrateAppSettings(seeded.ctx.db)
    })

    expect(labels()).toEqual(['Hit', 'Talk'])
    expect(tab.dirty()).toEqual([])
  })

  it('stay editable with the default suggestions off, down to no row at all', async () => {
    seeded = await seedSettings({
      defaultStorySettings: { suggestionsEnabled: false },
      defaultSuggestionCategories: PALETTES,
    })
    mountComposer()
    expect(editor().disabled ?? false).toBe(false)
    expect(editor().minRows ?? 0).toBe(0)
  })

  it('ask before a delete, in the defaults’ own words', () => {
    const tab = mountComposer()
    act(() => editor().onRequestDelete?.('adv_strike'))
    expect(
      screen.getByText(
        'New adventure stories start without this category. Existing stories keep their list.',
      ),
    ).toBeTruthy()
    expect(labels()).toEqual(['Strike', 'Talk'])

    fireEvent.click(screen.getByTestId('confirm-delete-category'))

    expect(labels()).toEqual(['Talk'])
    expect(tab.dirty()).toEqual(['Adventure suggestion categories'])
    expect(screen.queryByTestId('confirm-delete-category')).toBeNull()
  })

  it.each([
    ['adventure', 'adv_strike', 'adv_talk'],
    ['creative', 'cre_beat', 'cre_turn'],
  ] as const)('say the built-in list returns once the last %s category goes', (mode, one, last) => {
    mountComposer()
    showMode(mode)
    act(() => editor().onRequestDelete?.(one))
    expect(
      screen.getByText(
        `New ${mode} stories start without this category. Existing stories keep their list.`,
      ),
    ).toBeTruthy()
    fireEvent.click(screen.getByTestId('confirm-delete-category'))

    act(() => editor().onRequestDelete?.(last))
    expect(
      screen.getByText(
        `This is the last one, so new ${mode} stories start with the built-in categories. Existing stories keep their list.`,
      ),
    ).toBeTruthy()
    fireEvent.click(screen.getByTestId('confirm-delete-category'))
    expect(labels()).toEqual([])
  })

  it('reset the shown mode alone, once confirmed', () => {
    const tab = mountComposer()
    showMode('creative')
    rename('cre_beat', 'Pulse')
    showMode('adventure')
    const [entry] = menu().entries
    expect(entry?.label).toBe('Reset to bundled defaults')
    act(() => entry?.onPress())
    expect(screen.getByText('Reset Adventure categories to the bundled defaults?')).toBeTruthy()
    expect(labels()).toEqual(['Strike', 'Talk'])

    fireEvent.click(screen.getByTestId('confirm-reset-categories'))

    expect(labels()).toEqual(['Action', 'Dialogue', 'Examine', 'Move'])
    showMode('creative')
    expect(labels()).toEqual(['Pulse', 'Turn'])
    expect(tab.dirty()).toEqual([
      'Adventure suggestion categories',
      'Creative suggestion categories',
    ])
  })

  it('delete and reset in Creative while it is shown, leaving an Adventure edit alone', () => {
    const tab = mountComposer()
    rename('adv_strike', 'Hit')
    showMode('creative')

    act(() => editor().onRequestDelete?.('cre_turn'))
    fireEvent.click(screen.getByTestId('confirm-delete-category'))
    expect(labels()).toEqual(['Beat'])

    act(() => menu().entries[0]?.onPress())
    expect(screen.getByText('Reset Creative categories to the bundled defaults?')).toBeTruthy()
    fireEvent.click(screen.getByTestId('confirm-reset-categories'))

    expect(labels()).toEqual(['Action', 'Dialogue', 'Revelation', 'Twist'])
    expect(screen.queryByTestId('confirm-reset-categories')).toBeNull()
    showMode('adventure')
    expect(labels()).toEqual(['Hit', 'Talk'])
    expect(tab.dirty()).toEqual([
      'Adventure suggestion categories',
      'Creative suggestion categories',
    ])
  })

  it('keep a label put back while its Save is out, and write it back on the next one', async () => {
    const tab = mountComposer()
    rename('adv_strike', 'Hit')
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = tab.session().save()
    })
    rename('adv_strike', 'Strike')
    expect(tab.dirty()).toEqual([])

    let outcome: SaveOutcome | undefined
    await act(async () => {
      release()
      outcome = await saving
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(labels()).toEqual(['Strike', 'Talk'])
    expect(tab.dirty()).toEqual(['Adventure suggestion categories'])

    expect(await tab.save()).toEqual(CLEAN_SAVE)
    expect(rowPalettes()).toEqual(PALETTES)
    expect(tab.dirty()).toEqual([])
  })

  it('go back to the stored palette on Discard, writing nothing', () => {
    const before = seeded.row()
    const tab = mountComposer()
    rename('adv_strike', 'Hit')
    expect(tab.dirty()).toEqual(['Adventure suggestion categories'])

    act(() => tab.session().discard())

    expect(labels()).toEqual(['Strike', 'Talk'])
    expect(tab.dirty()).toEqual([])
    expect(commitSpy).not.toHaveBeenCalled()
    expect(seeded.row()).toEqual(before)
  })

  it('say what new creative stories get once Creative is emptied', () => {
    mountComposer()
    showMode('creative')
    act(() => editor().onChange([]))

    expect(
      screen.getByText('No categories set: new creative stories start with the built-in ones.'),
    ).toBeTruthy()
  })
})
