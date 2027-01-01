// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { StorySettingsStaleStoreError, StorySettingsUnreadableError } from '@/lib/actions'
import {
  STORY_SETTINGS_DEFAULTS,
  type StoryDefinition,
  type StoryInfoPatch,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'

import {
  reportKeyCollision,
  StorySettingsInvalidSaveError,
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  useStorySettingsSection,
  type SaveOutcome,
  type SaveSessionApi,
} from './save-session'
import { type FlaggedField } from './save-session-state'
import { type StorySettingsTabId } from './tabs'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const COLLISION = 'both patch the top-level key'

type SectionFixture = {
  id: string
  tab: StorySettingsTabId
  rank?: number
  dirtyFields: readonly string[]
  getPatch: Mock<() => Partial<StorySettings>>
  getColumnPatch?: Mock<() => StoryInfoPatch>
  getDefinitionPatch?: Mock<() => Partial<StoryDefinition>>
  reset: Mock<() => void>
  invalidReason?: string
  flaggedFields?: readonly FlaggedField[]
  confirmNote?: string
}

function makeSection(
  id: string,
  tab: StorySettingsTabId,
  dirtyFields: readonly string[],
  patch: Partial<StorySettings> = {},
  columns?: StoryInfoPatch,
): SectionFixture {
  return {
    id,
    tab,
    dirtyFields,
    getPatch: vi.fn(() => patch),
    ...(columns ? { getColumnPatch: vi.fn(() => columns) } : {}),
    reset: vi.fn(),
  }
}

function Section({ fixture }: { fixture: SectionFixture }) {
  useStorySettingsSection({
    id: fixture.id,
    tab: fixture.tab,
    rank: fixture.rank,
    dirtyFields: fixture.dirtyFields,
    getPatch: fixture.getPatch,
    getColumnPatch: fixture.getColumnPatch,
    getDefinitionPatch: fixture.getDefinitionPatch,
    reset: fixture.reset,
    invalidReason: fixture.invalidReason,
    flaggedFields: fixture.flaggedFields,
    confirmNote: fixture.confirmNote,
  })
  return null
}

function Capture({ held }: { held: { current: SaveSessionApi | null } }) {
  held.current = useStorySettingsSaveSession()
  return null
}

type MountOptions = {
  children?: ReactNode
  onCommit?: Mock<() => Promise<unknown>>
  onSaved?: Mock<() => void>
  onSaveFailed?: Mock<(error: unknown) => void>
  confirmFlagged?: boolean
}

function mountSession(options: MountOptions = {}) {
  const onCommit = options.onCommit ?? vi.fn(() => Promise.resolve())
  const onSaved = options.onSaved ?? vi.fn()
  const onSaveFailed = options.onSaveFailed ?? vi.fn()
  const held: { current: SaveSessionApi | null } = { current: null }

  const tree = (children: ReactNode) => (
    <StorySettingsSaveSessionProvider
      onCommit={onCommit}
      onSaved={onSaved}
      onSaveFailed={onSaveFailed}
      confirmFlagged={options.confirmFlagged ?? false}
    >
      {children}
      <Capture held={held} />
    </StorySettingsSaveSessionProvider>
  )

  const view = render(tree(options.children))

  return {
    onCommit,
    onSaved,
    onSaveFailed,
    api: () => held.current!,
    rerenderWith: (children: ReactNode) => view.rerender(tree(children)),
  }
}

function sectionsOf(...fixtures: SectionFixture[]) {
  return fixtures.map((fixture) => <Section key={fixture.id} fixture={fixture} />)
}

describe('StorySettingsSaveSessionProvider — save', () => {
  it('commits every registered section as ONE merged write', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
    })
    const chapters = makeSection('chapters', 'generation', ['chapter threshold'], {
      chapterTokenThreshold: 9000,
    })
    const session = mountSession({ children: sectionsOf(aids, memory, chapters) })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
    expect(session.onCommit).toHaveBeenCalledWith({
      settings: {
        suggestionsEnabled: true,
        embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
        chapterTokenThreshold: 9000,
      },
    })
  })

  it('reports a committed write and resets every section after a successful save', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embeddingBackend: 'local',
    })
    const session = mountSession({ children: sectionsOf(aids, memory) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('committed')
    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(memory.reset).toHaveBeenCalledTimes(1)
    expect(session.onSaved).toHaveBeenCalledTimes(1)
    expect(session.onSaveFailed).not.toHaveBeenCalled()
  })

  it('keeps every draft intact when the commit rejects', async () => {
    const failure = new Error('write failed')
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embeddingBackend: 'local',
    })
    const session = mountSession({
      children: sectionsOf(aids, memory),
      onCommit: vi.fn(() => Promise.reject(failure)),
    })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    expect(session.onSaveFailed).toHaveBeenCalledWith(failure)
    expect(session.onSaved).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
    expect(memory.reset).not.toHaveBeenCalled()
  })

  // The write is on disk; only the store re-read failed. Reporting `false`
  // would break save()'s own contract and, worse, strand a leave waiting on it
  // — the user would be told to Save/Discard changes already persisted.
  it('treats a stale store as a landed write: resets the section and settles a waiting leave', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const stale = new StorySettingsStaleStoreError()
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => Promise.reject(stale)),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      await expect(session.api().save()).resolves.toEqual({
        status: 'committed',
        stillDirty: false,
        storeStale: true,
      })
    })

    expect(session.onSaveFailed).toHaveBeenCalledWith(stale)
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
    // The action gave the story's row what it wrote, so the reset reads the saved values.
    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(session.onSaved).not.toHaveBeenCalled()
  })

  it.each([
    ['a newer', 5],
    ['the old', 3],
  ])(
    'keeps a leave queued over %s value set while a save with a stale store is out',
    async (_name, mid) => {
      const releases: (() => void)[] = []
      const held: { set: (value: number) => void } = { set: () => {} }
      function CountSection() {
        const [count, setCount] = useState(3)
        held.set = setCount
        useStorySettingsSection({
          id: 'authoring-aids',
          tab: 'generation',
          dirtyFields: count === 3 ? [] : ['suggestion count'],
          getPatch: () => ({ suggestionCount: count }),
          reset: () => setCount(3),
        })
        return null
      }
      const session = mountSession({
        children: <CountSection />,
        onCommit: vi.fn(
          () =>
            new Promise<void>((_resolve, reject) =>
              releases.push(() => reject(new StorySettingsStaleStoreError())),
            ),
        ),
      })
      act(() => held.set(4))
      let saving: Promise<SaveOutcome> | undefined
      await act(async () => {
        saving = session.api().save()
      })
      act(() => held.set(mid))
      const proceed = vi.fn()
      act(() => session.api().requestLeave(proceed))

      let outcome: SaveOutcome | undefined
      await act(async () => {
        releases.forEach((release) => release())
        outcome = await saving
      })

      expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: true })
      expect(proceed).not.toHaveBeenCalled()
      expect(session.api().pendingLeave).toBe(true)
    },
  )

  // Also on disk, and the store is current. Reporting `rejected` tells the user their
  // changes are "still here — try again", which every retry reproduces, and refuses a
  // leave over a write that already landed.
  it('treats an unreadable read-back as a landed write and settles a waiting leave', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const unreadable = new StorySettingsUnreadableError()
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => Promise.reject(unreadable)),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      await expect(session.api().save()).resolves.toMatchObject({
        status: 'committed',
        stillDirty: false,
        storeStale: false,
      })
    })

    expect(session.onSaveFailed).toHaveBeenCalledWith(unreadable)
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
    expect(session.onSaved).not.toHaveBeenCalled()
  })

  it('skips a clean section rather than trusting it to return an empty patch', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const memory = makeSection('embedding-status', 'memory', [], {
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
    })
    const session = mountSession({ children: sectionsOf(aids, memory) })

    await act(async () => {
      await session.api().save()
    })

    expect(memory.getPatch).not.toHaveBeenCalled()
    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
    })
  })

  it('commits the newest getPatch and reset closures, not the ones from mount', async () => {
    const resets: number[] = []
    function CountSection({ count }: { count: number }) {
      useStorySettingsSection({
        id: 'authoring-aids',
        tab: 'generation',
        dirtyFields: ['suggestion count'],
        getPatch: () => ({ suggestionCount: count }),
        reset: () => resets.push(count),
      })
      return null
    }

    const session = mountSession({ children: <CountSection count={3} /> })
    act(() => {
      session.rerenderWith(<CountSection count={5} />)
    })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ settings: { suggestionCount: 5 } })
    expect(resets).toEqual([5])
  })

  it('turns away a second save while one is already in flight', async () => {
    // Every commit gets released, not just the last: a regression must fail on
    // the call-count assertion rather than deadlocking on an orphaned promise.
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })

    let inFlight: Promise<SaveOutcome> | undefined
    let second: Promise<SaveOutcome> | undefined
    await act(async () => {
      inFlight = session.api().save()
      second = session.api().save()
    })

    expect(session.api().saving).toBe(true)

    let outcomes: SaveOutcome[] = []
    await act(async () => {
      for (const release of releases) release()
      outcomes = await Promise.all([inFlight!, second!])
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
    expect(outcomes.map((o) => o.status)).toEqual(['committed', 'busy'])
    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(session.onSaved).toHaveBeenCalledTimes(1)
  })

  // The merge is shallow, so the loser's slice is gone and `stories` has no
  // delta to recover it. Refusing the save is the only outcome that keeps both.
  it('refuses the save when two sections patch the same top-level key', async () => {
    const composer = makeSection('composer', 'generation', ['translation'], {
      translation: { ...STORY_SETTINGS_DEFAULTS.translation, enabled: true },
    })
    const languages = makeSection('languages', 'generation', ['granular toggles'], {
      translation: { ...STORY_SETTINGS_DEFAULTS.translation, targetLanguage: 'cs' },
    })
    const session = mountSession({ children: sectionsOf(composer, languages) })

    await act(async () => {
      await expect(session.api().save()).resolves.toMatchObject({ status: 'rejected' })
    })

    expect(session.onCommit).not.toHaveBeenCalled()
    expect(composer.reset).not.toHaveBeenCalled()
    expect(languages.reset).not.toHaveBeenCalled()
    const [error] = session.onSaveFailed.mock.calls[0] as [Error]
    expect(error.message).toContain(COLLISION)
    expect(error.message).toContain('"composer" and "languages"')
    expect(error.message).toContain('"translation"')
  })

  it('stays quiet when every section patches a distinct top-level key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
      suggestionCount: 5,
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embeddingBackend: 'local',
    })
    const session = mountSession({ children: sectionsOf(aids, memory) })

    await act(async () => {
      await session.api().save()
    })

    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining(COLLISION))
  })

  it('clears the saving flag after a successful save', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    expect(session.api().saving).toBe(false)

    await act(async () => {
      await session.api().save()
    })

    expect(session.api().saving).toBe(false)
  })

  it('does not write, or claim a save, when the session is clean', async () => {
    const aids = makeSection('authoring-aids', 'generation', [])
    const session = mountSession({ children: sectionsOf(aids) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('noop')
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(session.onSaved).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
  })

  it('leaves an edit made during the commit dirty instead of resetting it away', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const late = makeSection('embedding-status', 'generation', [], { embeddingBackend: 'local' })
    const session = mountSession({
      children: sectionsOf(aids, late),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })

    let inFlight: Promise<SaveOutcome> | undefined
    await act(async () => {
      inFlight = session.api().save()
    })

    // The user keeps typing in a second section while the write is in flight.
    const lateDirty = { ...late, dirtyFields: ['embedder'] }
    act(() => {
      session.rerenderWith(sectionsOf(aids, lateDirty))
    })

    await act(async () => {
      releases.forEach((release) => release())
      await inFlight
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
    })
    expect(aids.reset).toHaveBeenCalledTimes(1)
    // Neither committed nor reset: the edit landed after getPatch ran, so it
    // survives to the next save instead of being re-derived away.
    expect(late.getPatch).not.toHaveBeenCalled()
    expect(late.reset).not.toHaveBeenCalled()
    expect(session.api().snapshot.dirtyFields).toContain('embedder')
  })

  it('leaves a section the user kept editing during its own commit dirty', async () => {
    // The section is dirty at save time, so it IS committed — and then edited
    // again before the write lands. Resetting it would re-derive the draft back
    // to the values just written and drop the newer edit.
    const releases: (() => void)[] = []
    const draft = { current: 3 }
    const reset = vi.fn()
    function CountSection() {
      useStorySettingsSection({
        id: 'authoring-aids',
        tab: 'generation',
        dirtyFields: ['suggestion count'],
        getPatch: () => ({ suggestionCount: draft.current }),
        reset,
      })
      return null
    }

    const session = mountSession({
      children: <CountSection />,
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })

    let inFlight: Promise<SaveOutcome> | undefined
    await act(async () => {
      inFlight = session.api().save()
    })

    draft.current = 5
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))

    await act(async () => {
      releases.forEach((release) => release())
      await inFlight
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ settings: { suggestionCount: 3 } })
    expect(reset).not.toHaveBeenCalled()
    // The session is not clean, so a leave waiting on this save must not run.
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
  })

  it('reports a committed write as saved even when a post-commit step throws', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const onSaved = vi.fn(() => {
      throw new Error('toast blew up')
    })
    const session = mountSession({ children: sectionsOf(aids), onSaved })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
    expect(outcome?.status).toBe('committed')
    expect(session.onSaveFailed).not.toHaveBeenCalled()
  })

  it('resolves as rejected even when onSaveFailed throws', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => Promise.reject(new Error('write failed'))),
      onSaveFailed: vi.fn(() => {
        throw new Error('toast blew up')
      }),
    })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
  })

  it('resets the remaining sections when one section’s reset throws', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    aids.reset.mockImplementation(() => {
      throw new Error('reset blew up')
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embeddingBackend: 'local',
    })
    const session = mountSession({ children: sectionsOf(aids, memory) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(memory.reset).toHaveBeenCalledTimes(1)
    expect(outcome?.status).toBe('committed')
    expect(session.onSaveFailed).not.toHaveBeenCalled()
  })

  it('names the section whose getPatch throws', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'])
    aids.getPatch.mockImplementation(() => {
      throw new Error('draft is malformed')
    })
    const session = mountSession({ children: sectionsOf(aids) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(session.onSaveFailed).toHaveBeenCalledOnce()
    expect(String(session.onSaveFailed.mock.calls[0]?.[0])).toContain('authoring-aids')
  })
})

describe('StorySettingsSaveSessionProvider — discard', () => {
  it('resets every section without writing', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embeddingBackend: 'local',
    })
    const session = mountSession({ children: sectionsOf(aids, memory) })

    act(() => session.api().discard())

    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(memory.reset).toHaveBeenCalledTimes(1)
    expect(session.onCommit).not.toHaveBeenCalled()
  })
})

describe('StorySettingsSaveSessionProvider — snapshot', () => {
  it('is clean with no registered sections', () => {
    const session = mountSession()
    expect(session.api().snapshot).toEqual({ dirtyFields: [], flaggedFields: [], confirmNotes: [] })
  })

  it('is clean while every registered section is clean', () => {
    const aids = makeSection('authoring-aids', 'generation', [])
    const memory = makeSection('embedding-status', 'memory', [])
    const session = mountSession({ children: sectionsOf(aids, memory) })

    expect(session.api().snapshot).toEqual({ dirtyFields: [], flaggedFields: [], confirmNotes: [] })
  })

  it('tracks a section that goes dirty after mount', () => {
    const aids = makeSection('authoring-aids', 'generation', [])
    const session = mountSession({ children: sectionsOf(aids) })
    expect(session.api().snapshot.dirtyFields).toEqual([])

    act(() => {
      session.rerenderWith(sectionsOf({ ...aids, dirtyFields: ['suggestions'] }))
    })

    expect(session.api().snapshot).toEqual({
      dirtyFields: ['suggestions'],
      flaggedFields: [],
      confirmNotes: [],
    })
  })
})

describe('StorySettingsSaveSessionProvider — one dirty tab', () => {
  it('throws when a section on a second tab turns dirty', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'])
    const memory = makeSection('embedding-status', 'memory', [])
    const session = mountSession({ children: sectionsOf(aids, memory) })

    expect(() =>
      session.rerenderWith(sectionsOf(aids, { ...memory, dirtyFields: ['embedder'] })),
    ).toThrow(
      'Story Settings sections "authoring-aids" (tab "generation") and "embedding-status" (tab "memory") are dirty at once',
    )
  })
})

describe('StorySettingsSaveSessionProvider — unmount', () => {
  it('drops an unmounted section from the snapshot and from the merged write', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const memory = makeSection('embedding-status', 'generation', ['embedder'], {
      embeddingBackend: 'local',
    })
    const session = mountSession({ children: sectionsOf(aids, memory) })
    expect(session.api().snapshot.dirtyFields).toHaveLength(2)

    act(() => {
      session.rerenderWith(sectionsOf(aids))
    })

    expect(session.api().snapshot).toEqual({
      dirtyFields: ['suggestions'],
      flaggedFields: [],
      confirmNotes: [],
    })

    await act(async () => {
      await session.api().save()
    })

    expect(memory.getPatch).not.toHaveBeenCalled()
    expect(memory.reset).not.toHaveBeenCalled()
    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
    })
  })

  it('refuses two live sections registering the same id', () => {
    // Two slices can independently pick the same free-form id on a seam built
    // for independent extension. Every registry is id-keyed, so the loser is
    // unreconstructable — the surface has to fail loudly instead of dropping it.
    const first = makeSection('authoring-aids', 'generation', ['suggestions'])
    const second = makeSection('authoring-aids', 'generation', ['suggestions'])

    expect(() =>
      mountSession({
        children: [
          <Section key="first" fixture={first} />,
          <Section key="second" fixture={second} />,
        ],
      }),
    ).toThrow(/registered the id "authoring-aids"/)
  })

  it('lets a remount reuse the id of the section it replaces', () => {
    // The duplicate check must not fire on a tab panel remounting, which is a
    // detach followed by an attach on the same id rather than two live claims.
    const first = makeSection('authoring-aids', 'generation', ['suggestions'])
    const replacement = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(first) })

    expect(() => {
      act(() => session.rerenderWith(null))
      act(() => session.rerenderWith(sectionsOf(replacement)))
    }).not.toThrow()

    expect(session.api().snapshot.dirtyFields).toEqual(['suggestions'])
  })
})

describe('StorySettingsSaveSessionProvider — leave guard', () => {
  // Electron queues a window close, then the user hits the back arrow before
  // answering. Holding one slot dropped the close, so the main process kept
  // holding a prevented close nobody could ever confirm.
  it('runs every queued leave intent, not just the newest', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    const closeWindow = vi.fn()
    const goBack = vi.fn()

    act(() => session.api().requestLeave(closeWindow))
    act(() => session.api().requestLeave(goBack))
    expect(session.api().pendingLeave).toBe(true)

    await act(async () => {
      session.api().resolveLeave('save')
    })

    expect(closeWindow).toHaveBeenCalledTimes(1)
    expect(goBack).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
  })

  it('drops every queued intent on cancel, not just the newest', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    const closeWindow = vi.fn()
    const goBack = vi.fn()

    act(() => session.api().requestLeave(closeWindow))
    act(() => session.api().requestLeave(goBack))
    act(() => session.api().resolveLeave('cancel'))

    expect(session.api().pendingLeave).toBe(false)
    expect(closeWindow).not.toHaveBeenCalled()
    expect(goBack).not.toHaveBeenCalled()

    // A later save must not resurrect them.
    await act(async () => {
      await session.api().save()
    })
    expect(closeWindow).not.toHaveBeenCalled()
    expect(goBack).not.toHaveBeenCalled()
  })

  // A window-close intercept can reach resolveLeave without going through the
  // dialog; requestLeave first is the precondition, not an optimization.
  it('does nothing when resolved without a pending leave', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })

    await act(async () => {
      session.api().resolveLeave('save')
      session.api().resolveLeave('discard')
    })

    expect(session.onCommit).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
  })

  it('lets a clean session leave immediately', () => {
    const aids = makeSection('authoring-aids', 'generation', [])
    const session = mountSession({ children: sectionsOf(aids) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))

    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
  })

  it('holds a dirty session at the prompt', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'])
    const session = mountSession({ children: sectionsOf(aids) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))

    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
  })

  it('cancel keeps the session and stays put', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('cancel'))

    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(false)
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
  })

  it('discard throws the drafts away and proceeds', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('discard'))

    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(false)
  })

  it('save commits once and then proceeds', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
    })
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
  })

  it('does NOT proceed when the save it was asked for fails', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => Promise.reject(new Error('write failed'))),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })

    expect(session.onSaveFailed).toHaveBeenCalledTimes(1)
    expect(proceed).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
    // The guard stays up so the failure leaves the user on the same choice
    // instead of stranding the navigation they asked for.
    expect(session.api().pendingLeave).toBe(true)
  })

  it('holds the guard open and saving while its own save is in flight', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })

    expect(session.api().pendingLeave).toBe(true)
    expect(session.api().saving).toBe(true)
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => {
      for (const release of releases) release()
    })

    expect(session.api().pendingLeave).toBe(false)
    expect(session.api().saving).toBe(false)
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  // The SaveBar and the header back arrow both stay live during a commit, so a
  // leave can be requested after the save that will satisfy it already started.
  it('honours a leave requested while an earlier save was already running', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    const proceed = vi.fn()

    await act(async () => {
      void session.api().save()
    })
    expect(session.api().saving).toBe(true)

    act(() => session.api().requestLeave(proceed))
    expect(session.api().pendingLeave).toBe(true)

    await act(async () => {
      for (const release of releases) release()
    })

    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
  })

  it('does not navigate on a save once the pending leave was cancelled', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('cancel'))

    await act(async () => {
      await session.api().save()
    })

    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(false)
  })

  // The in-flight refusal below reads the same ref that gates save() re-entry,
  // so a flag left raised would silently make every later leave inert.
  it('accepts a save-and-leave after an earlier commit has settled', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids) })

    await act(async () => {
      await session.api().save()
    })

    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })

    expect(session.onCommit).toHaveBeenCalledTimes(2)
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
  })

  // The dialog disables itself mid-commit, but window-close and other non-modal
  // intercepts reach resolveLeave directly, so the refusal lives here too.
  it('refuses a cancel that arrives while its own save is in flight', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })
    await act(async () => {
      session.api().resolveLeave('cancel')
    })

    expect(session.api().pendingLeave).toBe(true)

    await act(async () => {
      for (const release of releases) release()
    })

    // Refused, not queued: the save the user asked for still lands and leaves.
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
  })

  it('refuses a discard that arrives while its own save is in flight', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })
    await act(async () => {
      session.api().resolveLeave('discard')
    })

    expect(aids.reset).not.toHaveBeenCalled()
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)

    await act(async () => {
      for (const release of releases) release()
    })

    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  // The SaveBar's Discard button is `disabled={saving}`, but that is
  // presentation: the write lands regardless, so a discard let through here
  // would revert the drafts and leave the session clean showing the values the
  // user asked to throw away, under a "Saved." toast.
  it('refuses a bare discard that arrives while a save is in flight', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({
      children: sectionsOf(aids),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })

    await act(async () => {
      void session.api().save()
    })
    act(() => session.api().discard())

    expect(aids.reset).not.toHaveBeenCalled()

    await act(async () => {
      for (const release of releases) release()
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
    })
  })
})

describe('useStorySettingsSection', () => {
  it('throws outside a provider', () => {
    const aids = makeSection('authoring-aids', 'generation', [])
    expect(() => render(<Section fixture={aids} />)).toThrow(
      /must be used inside StorySettingsSaveSessionProvider/,
    )
  })

  it('throws when a section publishes an empty invalidReason', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestion categories'])
    const invalid: SectionFixture = { ...aids, invalidReason: '' }

    expect(() => mountSession({ children: sectionsOf(invalid) })).toThrow(
      /published an empty invalidReason/,
    )
  })
})

describe('StorySettingsSaveSessionProvider — validity', () => {
  it('refuses the save while a dirty section is invalid, attempting nothing', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestion categories'])
    const invalid: SectionFixture = { ...aids, invalidReason: 'dup' }
    const session = mountSession({ children: sectionsOf(invalid) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'invalid', reason: 'dup' })
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(aids.getPatch).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
    // Nothing entered the commit branch: a stray `committing: true` on this
    // path has no `finally` to clear it and would brick every button behind
    // `saving` — Save, Discard, and the leave dialog — for the rest of the session.
    expect(session.api().saving).toBe(false)
  })

  it('leaves a pending leave open when the save is refused as invalid', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestion categories'])
    const invalid: SectionFixture = { ...aids, invalidReason: 'dup' }
    const session = mountSession({ children: sectionsOf(invalid) })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      session.api().resolveLeave('save')
    })

    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
  })

  it('re-arms once the section reports itself valid again, without changing dirtyFields', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestion categories'], {
      suggestionsEnabled: true,
    })
    const invalid: SectionFixture = { ...aids, invalidReason: 'dup' }
    const session = mountSession({ children: sectionsOf(invalid) })

    expect(session.api().snapshot.invalid?.reason).toBe('dup')

    // Same dirtyFields throughout — fixing the collision doesn't change the
    // label, so only invalidReason moves. The publish effect must key on it
    // directly: dirtyKey alone would never re-fire this republish.
    const revalidated: SectionFixture = { ...aids, invalidReason: undefined }
    act(() => {
      session.rerenderWith(sectionsOf(revalidated))
    })

    expect(session.api().snapshot.invalid?.reason).toBeUndefined()

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
  })
})

describe('StorySettingsSaveSessionProvider — column patch', () => {
  it('merges column patches beside the settings patch in one commit', async () => {
    const about = makeSection('about', 'about', ['title'], {}, { title: 'Renamed' })
    const aids = makeSection('authoring-aids', 'about', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(about, aids) })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
      columns: { title: 'Renamed' },
    })
    expect(about.reset).toHaveBeenCalledTimes(1)
  })

  it('omits the settings key when only columns changed', async () => {
    const about = makeSection('about', 'about', ['title'], {}, { title: 'Renamed' })
    const session = mountSession({ children: sectionsOf(about) })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ columns: { title: 'Renamed' } })
  })

  it('refuses two sections patching the same column key', async () => {
    const a = makeSection('about', 'about', ['title'], {}, { title: 'A' })
    const b = makeSection('other', 'about', ['title'], {}, { title: 'B' })
    const session = mountSession({ children: sectionsOf(a, b) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    expect(session.onSaveFailed.mock.calls[0]?.[0]).toMatchObject({
      message: expect.stringContaining(COLLISION),
    })
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('leaves a section whose column draft moved during its own commit dirty', async () => {
    const releases: (() => void)[] = []
    const draft = { current: 'A' }
    const reset = vi.fn()
    function AboutSection() {
      useStorySettingsSection({
        id: 'about',
        tab: 'about',
        dirtyFields: ['title'],
        getPatch: () => ({}),
        getColumnPatch: () => ({ title: draft.current }),
        reset,
      })
      return null
    }
    const session = mountSession({
      children: <AboutSection />,
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })

    let inFlight: Promise<SaveOutcome> | undefined
    await act(async () => {
      inFlight = session.api().save()
    })
    draft.current = 'B'
    await act(async () => {
      releases.forEach((release) => release())
      await inFlight
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ columns: { title: 'A' } })
    expect(reset).not.toHaveBeenCalled()
  })
})

describe('StorySettingsSaveSessionProvider — definition patch', () => {
  const definitionSection = (
    id: string,
    definition: Partial<StoryDefinition>,
    over: Partial<SectionFixture> = {},
  ): SectionFixture => ({
    ...makeSection(id, 'generation', ['mode']),
    getDefinitionPatch: vi.fn(() => definition),
    ...over,
  })

  it('merges two sections’ definition keys beside the settings in one commit', async () => {
    const axes = definitionSection('axes', { mode: 'adventure' })
    const content = definitionSection('content', { setting: 'A drowned city.' })
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(axes, content, aids) })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
      definition: { mode: 'adventure', setting: 'A drowned city.' },
    })
    expect(axes.reset).toHaveBeenCalledTimes(1)
  })

  it('passes the definition alone when nothing else changed', async () => {
    const session = mountSession({
      children: sectionsOf(definitionSection('axes', { narration: 'first' })),
    })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ definition: { narration: 'first' } })
  })

  it('passes no definition key when no section set one', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const empty = definitionSection('axes', {})
    const session = mountSession({ children: sectionsOf(aids, empty) })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
    const [patch] = session.onCommit.mock.calls[0] as unknown as [object]
    expect(Object.keys(patch)).toEqual(['settings'])
  })

  it('never asks a clean section for its definition', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const clean = definitionSection('axes', { mode: 'adventure' }, { dirtyFields: [] })
    const session = mountSession({ children: sectionsOf(aids, clean) })

    await act(async () => {
      await session.api().save()
    })

    expect(clean.getDefinitionPatch).not.toHaveBeenCalled()
    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { suggestionsEnabled: true },
    })
  })

  it('refuses two sections setting one definition key', async () => {
    const session = mountSession({
      children: sectionsOf(
        definitionSection('axes', { mode: 'adventure' }),
        definitionSection('content', { mode: 'creative' }),
      ),
    })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    expect(session.onCommit).not.toHaveBeenCalled()
    const [error] = session.onSaveFailed.mock.calls[0] as [Error]
    expect(error.message).toContain('"axes" and "content"')
    expect(error.message).toContain(`${COLLISION} "mode"`)
  })

  it('logs that collision in production, and the later section’s value is written', async () => {
    vi.stubGlobal('__DEV__', false)
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const session = mountSession({
      children: sectionsOf(
        definitionSection('axes', { mode: 'adventure' }),
        definitionSection('content', { mode: 'creative' }),
      ),
    })

    await act(async () => {
      await session.api().save()
    })

    expect(error).toHaveBeenCalledExactlyOnceWith('action_layer.story_settings_key_collision', {
      owner: 'axes',
      sectionId: 'content',
      key: 'mode',
    })
    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ definition: { mode: 'creative' } })
  })

  it('takes one name as a settings key and a definition key for no collision', async () => {
    const axes = definitionSection('axes', { mode: 'adventure' })
    const odd = makeSection('odd', 'generation', ['odd'], { mode: 'x' } as never)
    const session = mountSession({ children: sectionsOf(axes, odd) })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('committed')
  })

  it('leaves a section whose definition draft moved during its own commit dirty', async () => {
    const releases: (() => void)[] = []
    const draft = { current: 'A keep.' }
    const axes = definitionSection('axes', {})
    axes.getDefinitionPatch!.mockImplementation(() => ({ setting: draft.current }))
    const session = mountSession({
      children: sectionsOf(axes),
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })

    let inFlight: Promise<SaveOutcome> | undefined
    await act(async () => {
      inFlight = session.api().save()
    })
    draft.current = 'A drowned city.'
    await act(async () => {
      releases.forEach((release) => release())
      await inFlight
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ definition: { setting: 'A keep.' } })
    expect(axes.reset).not.toHaveBeenCalled()
  })

  // "authoring-aids" sorts before "definition", so the rank alone puts the definition first.
  it('hands the core a section’s rank and its confirm note', () => {
    const flag = (key: string): FlaggedField => ({ key, label: key, consequence: key })
    const aids: SectionFixture = {
      ...makeSection('authoring-aids', 'generation', ['wrap point of view']),
      flaggedFields: [flag('composerWrapPov')],
      confirmNote: 'the composer’s note',
    }
    const definition = definitionSection(
      'definition',
      { mode: 'adventure' },
      { rank: -1, flaggedFields: [flag('mode')], confirmNote: 'the mode’s note' },
    )
    const session = mountSession({ children: sectionsOf(aids, definition) })

    expect(session.api().snapshot).toEqual({
      dirtyFields: ['mode', 'wrap point of view'],
      flaggedFields: [flag('mode'), flag('composerWrapPov')],
      confirmNotes: ['the mode’s note', 'the composer’s note'],
    })
  })
})

describe('StorySettingsSaveSessionProvider — a refused save', () => {
  const refusingOnce = () =>
    vi
      .fn<() => Promise<unknown>>(() => Promise.resolve())
      .mockRejectedValueOnce(new StorySettingsInvalidSaveError('needs a lead'))

  it('reads as invalid, not failed, and leaves the drafts and Save as they were', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const axes = makeSection('axes', 'generation', ['mode'])
    const session = mountSession({ children: sectionsOf(axes), onCommit: refusingOnce() })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'invalid' })
    expect(session.onSaveFailed).not.toHaveBeenCalled()
    expect(session.onSaved).not.toHaveBeenCalled()
    expect(axes.reset).not.toHaveBeenCalled()
    expect(session.api().snapshot.dirtyFields).toEqual(['mode'])
    // No section published a reason, so nothing reads invalid and Save stays live for a retry.
    expect(session.api().snapshot.invalid).toBeUndefined()
    expect(warn).toHaveBeenCalledWith('action_layer.story_settings_save_blocked', {
      sectionId: undefined,
      cause: 'refused',
    })
  })

  it.each([
    ['save', 1, 2],
    ['discard', 1, 1],
    ['cancel', 0, 1],
  ] as const)('keeps a waiting leave, which %s then answers', async (answer, leaves, commits) => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const axes = makeSection('axes', 'generation', ['mode'])
    const session = mountSession({ children: sectionsOf(axes), onCommit: refusingOnce() })
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))

    await act(async () => {
      session.api().resolveLeave('save')
    })
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)

    await act(async () => {
      session.api().resolveLeave(answer)
    })
    expect(session.api().pendingLeave).toBe(false)
    expect(proceed).toHaveBeenCalledTimes(leaves)
    expect(session.onCommit).toHaveBeenCalledTimes(commits)
  })
})

describe('StorySettingsSaveSessionProvider — definitional confirmation', () => {
  const wrap: FlaggedField = {
    key: 'composerWrapPov',
    label: 'wrap point of view',
    consequence: 'c',
  }

  it('asks for confirmation instead of committing when a flagged field is dirty', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'confirm' })
    expect(session.api().pendingConfirmation).toBe(true)
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('commits once the confirmation is accepted, and settles a waiting leave', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('save'))
    await act(async () => {})
    expect(session.api().pendingConfirmation).toBe(true)
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => {
      session.api().resolveConfirmation('save')
    })

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({
      settings: { composerWrapPov: 'first' },
    })
    expect(session.api().pendingConfirmation).toBe(false)
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('cancelling the confirmation returns to the editor and drops a queued leave', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('save'))
    await act(async () => {})
    act(() => session.api().resolveConfirmation('cancel'))

    expect(session.api().pendingConfirmation).toBe(false)
    expect(session.api().pendingLeave).toBe(false)
    expect(proceed).not.toHaveBeenCalled()
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(aids.reset).not.toHaveBeenCalled()
  })

  it('does not ask when the story has no turns yet', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: false })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
  })

  it('reads confirmFlagged at save time, not at mount', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const options: MountOptions = { children: sectionsOf(aids), confirmFlagged: false }
    const session = mountSession(options)

    options.confirmFlagged = true
    act(() => session.rerenderWith(sectionsOf(aids)))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'confirm' })
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('does not ask when the dirty fields are not flagged', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })

    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
  })

  it('holds the confirmation through its commit, then lets a queued leave through once', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({
      children: sectionsOf(aids),
      confirmFlagged: true,
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('save'))
    await act(async () => {
      session.api().resolveConfirmation('save')
    })

    expect(session.api().saving).toBe(true)
    expect(session.api().pendingConfirmation).toBe(true)
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => {
      releases.forEach((release) => release())
    })

    expect(session.api().saving).toBe(false)
    expect(session.api().pendingConfirmation).toBe(false)
    expect(session.api().pendingLeave).toBe(false)
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('refuses a cancel that arrives while the confirmed commit is in flight', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({
      children: sectionsOf(aids),
      confirmFlagged: true,
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveLeave('save'))
    await act(async () => {
      session.api().resolveConfirmation('save')
    })
    act(() => session.api().resolveConfirmation('cancel'))

    expect(session.api().pendingConfirmation).toBe(true)
    expect(session.api().pendingLeave).toBe(true)

    await act(async () => {
      releases.forEach((release) => release())
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it.each<[string, Partial<SectionFixture>]>([
    ['nothing to write', { dirtyFields: [], flaggedFields: undefined }],
    ['a draft it cannot write', { invalidReason: 'dup' }],
  ])('closes the confirmation when the accepted save finds %s', async (_situation, change) => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })
    await act(async () => {
      await session.api().save()
    })
    expect(session.api().pendingConfirmation).toBe(true)

    act(() => session.rerenderWith(sectionsOf({ ...aids, ...change })))
    await act(async () => {
      session.api().resolveConfirmation('save')
    })

    expect(session.api().pendingConfirmation).toBe(false)
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('drops a pending confirmation when the drafts are discarded', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })
    await act(async () => {
      await session.api().save()
    })

    act(() => session.api().discard())

    expect(aids.reset).toHaveBeenCalledTimes(1)
    expect(session.api().pendingConfirmation).toBe(false)
  })

  it('ignores an accept when no confirmation is pending', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })

    await act(async () => {
      session.api().resolveConfirmation('save')
    })

    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('ignores a cancel when no confirmation is pending, keeping a queued leave', () => {
    const aids = makeSection('authoring-aids', 'generation', ['suggestions'], {
      suggestionsEnabled: true,
    })
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })
    const proceed = vi.fn()

    act(() => session.api().requestLeave(proceed))
    act(() => session.api().resolveConfirmation('cancel'))

    expect(session.api().pendingLeave).toBe(true)
  })

  it('republishes a section whose flagged fields change under the same dirty labels', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    const session = mountSession({ children: sectionsOf(aids), confirmFlagged: true })
    act(() => session.rerenderWith(sectionsOf({ ...aids, flaggedFields: [wrap] })))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'confirm' })
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('clears the confirmation when onSaveFailed throws during the confirmed commit', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({
      children: sectionsOf(aids),
      confirmFlagged: true,
      onCommit: vi.fn(() => Promise.reject(new Error('write failed'))),
      onSaveFailed: vi.fn(() => {
        throw new Error('toast blew up')
      }),
    })
    await act(async () => {
      await session.api().save()
    })

    await act(async () => {
      session.api().resolveConfirmation('save')
    })

    expect(session.onSaveFailed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingConfirmation).toBe(false)
    expect(session.api().saving).toBe(false)
  })

  it('refuses a discard that arrives while the confirmed commit is in flight', async () => {
    const releases: (() => void)[] = []
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const session = mountSession({
      children: sectionsOf(aids),
      confirmFlagged: true,
      onCommit: vi.fn(() => new Promise<void>((resolve) => releases.push(resolve))),
    })
    await act(async () => {
      await session.api().save()
    })
    await act(async () => {
      session.api().resolveConfirmation('save')
    })

    act(() => session.api().discard())

    expect(aids.reset).not.toHaveBeenCalled()
    expect(session.api().pendingConfirmation).toBe(true)

    await act(async () => {
      releases.forEach((release) => release())
    })

    expect(session.onCommit).toHaveBeenCalledTimes(1)
    expect(session.api().pendingConfirmation).toBe(false)
  })

  it('keeps a parked save parked when confirmFlagged drops before the next save', async () => {
    const aids = makeSection('authoring-aids', 'generation', ['wrap point of view'], {
      composerWrapPov: 'first',
    })
    aids.flaggedFields = [wrap]
    const options: MountOptions = { children: sectionsOf(aids), confirmFlagged: true }
    const session = mountSession(options)
    await act(async () => {
      await session.api().save()
    })

    options.confirmFlagged = false
    act(() => session.rerenderWith(sectionsOf(aids)))
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'confirm' })
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(session.api().pendingConfirmation).toBe(true)
  })
})

// `__DEV__` is false in production and in both E2E launch modes, so the logging
// branch is the one users actually run — and the dev throw above is the only arm
// the suite reached. The shallow merge here is deliberate (the screen doc assigns
// each top-level key to one tab, and `stories` carries no delta to undo a clobber),
// so this pins that choice rather than arguing with it.
describe('reportKeyCollision in production', () => {
  it('records the first owner of every key without complaining', () => {
    const owners = new Map<string, string>()

    expect(() =>
      reportKeyCollision(owners, 'authoring-aids', { suggestionsEnabled: true }, false),
    ).not.toThrow()

    expect(owners.get('suggestionsEnabled')).toBe('authoring-aids')
  })

  it('merges rather than refusing when a second section claims the same key', () => {
    const owners = new Map<string, string>([['translation', 'composer']])

    expect(() => reportKeyCollision(owners, 'languages', { translation: {} }, false)).not.toThrow()

    // The first owner stands, so a third section collides against it too.
    expect(owners.get('translation')).toBe('composer')
  })

  it('still throws under dev checks, which is what refuses the save', () => {
    const owners = new Map<string, string>([['translation', 'composer']])

    expect(() => reportKeyCollision(owners, 'languages', { translation: {} }, true)).toThrow(
      COLLISION,
    )
  })
})
