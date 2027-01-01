// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useCallback, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { StorySettingsSessionPatch } from '@/lib/actions'

import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  useStorySettingsSection,
  type SaveSessionApi,
} from './save-session'
import { STORY_SETTINGS_TAB_IDS, type StorySettingsTabId } from './tabs'
import {
  useStorySettingsTabs,
  type StorySettingsTabs,
  type StorySettingsTabsInput,
} from './use-story-settings-tabs'

afterEach(() => cleanup())

type RouteParams = StorySettingsTabsInput['params']
type ParamWrite = Parameters<StorySettingsTabsInput['setParams']>[0]
type SectionDraft = { dirty: boolean; flagged: boolean }

const CLEAN: SectionDraft = { dirty: false, flagged: false }

const at = (tab?: string, slot?: string): RouteParams => ({ tab, slot })

type Held = {
  tabs: StorySettingsTabs | null
  session: SaveSessionApi | null
  params: RouteParams
  /** `activeTab` at every render, oldest first. */
  rendered: (StorySettingsTabId | null)[]
  /** Every write the hook made to the route's params, oldest first. */
  writes: ParamWrite[]
  /** The session's `pendingLeave` at every render, oldest first. */
  pending: boolean[]
  setDraft: Map<StorySettingsTabId, (draft: SectionDraft) => void>
  replaceParams: (params: RouteParams) => void
  setPhone: (isPhone: boolean) => void
}

function TabSection({ tab, held }: { tab: StorySettingsTabId; held: Held }) {
  const [draft, setDraft] = useState(CLEAN)
  held.setDraft.set(tab, setDraft)
  useStorySettingsSection({
    id: tab,
    tab,
    dirtyFields: draft.dirty ? [tab] : [],
    flaggedFields: draft.flagged ? [{ key: tab, label: tab, consequence: tab }] : undefined,
    getPatch: () => ({}),
    reset: () => setDraft(CLEAN),
  })
  return null
}

type SurfaceProps = { initialParams: RouteParams; initialPhone: boolean; held: Held }

// The sections render under the component that calls the hook, as the route's panels do: their
// effects publish before the hook's run.
function Surface({ initialParams, initialPhone, held }: SurfaceProps) {
  const [params, replaceParams] = useState(initialParams)
  const [isPhone, setPhone] = useState(initialPhone)
  const session = useStorySettingsSaveSession()
  // Merges and comes back as the next params, as `navigation.setParams` does.
  const setParams = useCallback(
    (next: ParamWrite) => {
      held.writes.push(next)
      replaceParams((prev) => ({ ...prev, ...next }))
    },
    [held],
  )
  const tabs = useStorySettingsTabs({ params, setParams, isPhone, session })
  held.tabs = tabs
  held.session = session
  held.params = params
  held.rendered.push(tabs.activeTab)
  held.pending.push(session.pendingLeave)
  held.replaceParams = replaceParams
  held.setPhone = setPhone
  return (
    <>
      {STORY_SETTINGS_TAB_IDS.map((tab) => (
        <TabSection key={tab} tab={tab} held={held} />
      ))}
    </>
  )
}

type MountOptions = { params?: RouteParams; isPhone?: boolean; confirmFlagged?: boolean }

function mountTabs({ params = at(), isPhone = false, confirmFlagged = false }: MountOptions = {}) {
  const held: Held = {
    tabs: null,
    session: null,
    params,
    rendered: [],
    writes: [],
    pending: [],
    setDraft: new Map(),
    replaceParams: () => {},
    setPhone: () => {},
  }
  const onCommit = vi.fn<(patch: StorySettingsSessionPatch) => Promise<unknown>>(() =>
    Promise.resolve(),
  )
  render(
    <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={confirmFlagged}>
      <Surface initialParams={params} initialPhone={isPhone} held={held} />
    </StorySettingsSaveSessionProvider>,
  )
  return {
    tabs: () => held.tabs!,
    session: () => held.session!,
    params: () => held.params,
    rendered: held.rendered,
    writes: held.writes,
    onCommit,
    /** How many times the unsaved-changes prompt came up. */
    prompts: () => held.pending.filter((up, i) => up && !held.pending[i - 1]).length,
    press: (id: StorySettingsTabId | null) => {
      act(() => held.tabs!.requestTab(id))
    },
    answer: async (outcome: 'save' | 'discard' | 'cancel') => {
      await act(async () => held.session!.resolveLeave(outcome))
    },
    edit: (tab: StorySettingsTabId, { flagged = false } = {}) => {
      act(() => held.setDraft.get(tab)!({ dirty: true, flagged }))
    },
    /** A link landing on the mounted screen: its params replace the route's. */
    arrive: (next: RouteParams) => {
      act(() => held.replaceParams(next))
    },
    setPhone: (next: boolean) => {
      act(() => held.setPhone(next))
    },
  }
}

describe('the shown tab', () => {
  it.each([
    { tier: 'desktop', isPhone: false },
    { tier: 'phone', isPhone: true },
  ])("shows a mount parameter's tab from the first render on $tier", ({ isPhone }) => {
    const h = mountTabs({ params: at('memory'), isPhone })

    expect(h.rendered[0]).toBe('memory')
    expect(h.tabs().activeTab).toBe('memory')
    expect(h.writes).toEqual([])
  })

  it('falls back to About on desktop and to the tab list on phone', () => {
    const desktop = mountTabs()
    const phone = mountTabs({ isPhone: true })

    expect(desktop.tabs().activeTab).toBe('about')
    expect(desktop.tabs().selectedTab).toBeNull()
    expect(phone.tabs().activeTab).toBeNull()
  })

  it('selects the tab an arriving parameter names', () => {
    const h = mountTabs({ params: at('memory') })

    h.arrive(at('models'))

    expect(h.tabs().activeTab).toBe('models')
    expect(h.tabs().selectedTab).toBe('models')
  })
})

describe('selectTab', () => {
  it('selects the tab and writes it with an empty slot', () => {
    const h = mountTabs({ params: at('memory') })

    act(() => h.tabs().selectTab('models'))

    expect(h.tabs().activeTab).toBe('models')
    // Strict: `toEqual` would pass a write that left `slot` out, and merging that keeps a stale one.
    expect(h.writes).toStrictEqual([{ tab: 'models', slot: undefined }])
    expect(h.params()).toEqual(at('models'))
  })

  it('returns phone to the tab list on null, clearing both parameters', () => {
    const h = mountTabs({ params: at('memory'), isPhone: true })

    act(() => h.tabs().selectTab(null))

    expect(h.tabs().activeTab).toBeNull()
    expect(h.writes).toStrictEqual([{ tab: undefined, slot: undefined }])
  })

  it('is plain: over a dirty tab it switches at once and asks nothing', () => {
    const h = mountTabs({ params: at('memory') })
    h.edit('memory')

    act(() => h.tabs().selectTab('models'))

    expect(h.tabs().activeTab).toBe('models')
    expect(h.session().pendingLeave).toBe(false)
    expect(h.session().snapshot.dirtyFields).toEqual(['memory'])
  })
})

describe('onLandingDone', () => {
  it('hands the landing it is given to Models, until onLandingDone', () => {
    const h = mountTabs({ params: at('models') })

    act(() => h.tabs().selectTab('models', 'classifier'))
    expect(h.tabs().landingSlot).toBe('classifier')

    act(() => h.tabs().onLandingDone())
    expect(h.tabs().landingSlot).toBeNull()
  })

  it('clears the landing and the slot parameter it came in', () => {
    const h = mountTabs({ params: at('models', 'classifier') })
    expect(h.tabs().landingSlot).toBe('classifier')

    act(() => h.tabs().onLandingDone())

    expect(h.tabs().landingSlot).toBeNull()
    expect(h.writes).toStrictEqual([{ slot: undefined }])
    expect(h.params()).toEqual(at('models'))
  })
})

describe('requestTab', () => {
  it('switches a clean screen at once, writing the tab with an empty slot', () => {
    const h = mountTabs({ params: at('memory') })

    h.press('models')

    expect(h.tabs().activeTab).toBe('models')
    expect(h.writes).toStrictEqual([{ tab: 'models', slot: undefined }])
    expect(h.prompts()).toBe(0)
  })

  it.each([
    { shown: 'the selected tab', params: at('memory'), id: 'memory' },
    { shown: "desktop's default tab", params: at(), id: 'about' },
  ] as const)('writes nothing and asks nothing for $shown', ({ params, id }) => {
    const h = mountTabs({ params })

    h.press(id)

    expect(h.tabs().activeTab).toBe(id)
    expect(h.writes).toEqual([])
    expect(h.prompts()).toBe(0)
  })

  it('asks nothing for the shown tab while it is dirty', () => {
    const h = mountTabs({ params: at('memory') })
    h.edit('memory')

    h.press('memory')

    expect(h.prompts()).toBe(0)
    expect(h.writes).toEqual([])
    expect(h.session().snapshot.dirtyFields).toEqual(['memory'])
  })

  it('writes the shown tab back with an empty slot as soon as a switch is deferred', () => {
    const h = mountTabs({ params: at('memory') })
    h.edit('memory')

    h.press('models')

    expect(h.writes).toStrictEqual([{ tab: 'memory', slot: undefined }])
  })

  it.each(['discard', 'save'] as const)(
    'asks once per press on a dirty tab: Cancel keeps it, %s switches',
    async (outcome) => {
      const h = mountTabs({ params: at('memory') })
      h.edit('memory')

      h.press('models')
      expect(h.prompts()).toBe(1)
      expect(h.tabs().activeTab).toBe('memory')

      await h.answer('cancel')
      expect(h.session().pendingLeave).toBe(false)
      expect(h.tabs().activeTab).toBe('memory')
      expect(h.params()).toEqual(at('memory'))
      expect(h.session().snapshot.dirtyFields).toEqual(['memory'])

      h.press('models')
      expect(h.prompts()).toBe(2)
      expect(h.tabs().activeTab).toBe('memory')

      await h.answer(outcome)
      expect(h.tabs().activeTab).toBe('models')
      expect(h.params()).toEqual(at('models'))
      expect(h.session().snapshot.dirtyFields).toEqual([])
      expect(h.onCommit).toHaveBeenCalledTimes(outcome === 'save' ? 1 : 0)
      // The released switch never asks again over the session it just cleaned.
      expect(h.session().pendingLeave).toBe(false)
      expect(h.prompts()).toBe(2)
    },
  )

  it.each(['discard', 'save'] as const)(
    "guards phone's collapse to the list: Cancel keeps the tab, %s stays on the list",
    async (outcome) => {
      const h = mountTabs({ params: at('memory'), isPhone: true })
      h.edit('memory')

      h.press(null)
      expect(h.prompts()).toBe(1)
      await h.answer('cancel')
      expect(h.tabs().activeTab).toBe('memory')
      expect(h.session().snapshot.dirtyFields).toEqual(['memory'])

      h.press(null)
      expect(h.prompts()).toBe(2)
      await h.answer(outcome)

      expect(h.tabs().activeTab).toBeNull()
      expect(h.tabs().selectedTab).toBeNull()
      expect(h.params()).toEqual(at())
      expect(h.session().snapshot.dirtyFields).toEqual([])
      expect(h.session().pendingLeave).toBe(false)
      expect(h.prompts()).toBe(2)
      // The first list render comes before the section reads clean; none after it reopens the tab.
      const onList = h.rendered.slice(h.rendered.indexOf(null))
      expect(onList.every((tab) => tab === null)).toBe(true)
    },
  )

  it('waits for a save already writing, then switches with no prompt left up', async () => {
    const h = mountTabs({ params: at('memory') })
    h.edit('memory')
    let finishWrite = () => {}
    h.onCommit.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishWrite = resolve
        }),
    )
    let saving: Promise<unknown> | undefined
    act(() => {
      saving = h.session().save()
    })
    expect(h.session().saving).toBe(true)

    h.press('models')
    expect(h.tabs().activeTab).toBe('memory')
    expect(h.session().pendingLeave).toBe(true)

    await act(async () => {
      finishWrite()
      await saving
    })

    expect(h.tabs().activeTab).toBe('models')
    expect(h.params()).toEqual(at('models'))
    expect(h.session().snapshot.dirtyFields).toEqual([])
    expect(h.session().pendingLeave).toBe(false)
    expect(h.prompts()).toBe(1)
  })

  it('keeps the tab, its draft and the prompt when the save behind it fails', async () => {
    const h = mountTabs({ params: at('memory') })
    h.edit('memory')
    h.onCommit.mockRejectedValueOnce(new Error('disk full'))

    h.press('models')
    await h.answer('save')

    expect(h.onCommit).toHaveBeenCalledTimes(1)
    expect(h.tabs().activeTab).toBe('memory')
    expect(h.params()).toEqual(at('memory'))
    expect(h.session().snapshot.dirtyFields).toEqual(['memory'])
    expect(h.session().pendingLeave).toBe(true)

    await h.answer('cancel')

    expect(h.session().pendingLeave).toBe(false)
    expect(h.tabs().activeTab).toBe('memory')
    expect(h.session().snapshot.dirtyFields).toEqual(['memory'])
  })
})

describe('the pin', () => {
  it('selects the default tab once it is dirty, so a turn to phone still shows it', () => {
    const h = mountTabs()
    expect(h.tabs().selectedTab).toBeNull()

    h.edit('about')

    expect(h.tabs().selectedTab).toBe('about')
    expect(h.writes).toStrictEqual([{ tab: 'about', slot: undefined }])

    h.setPhone(true)

    expect(h.tabs().activeTab).toBe('about')
  })
})
