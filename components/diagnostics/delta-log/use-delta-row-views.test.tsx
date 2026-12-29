// @vitest-environment jsdom
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DiffLoaderProvider } from '@/components/history/diff-loader'
import { STORY_DEFINITION } from '@/lib/actions/turns/__tests__/fixtures'
import { createQueryClient } from '@/lib/cache'
import { STORY_SETTINGS_DEFAULTS, type Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  createDiffCache,
  type DeltaLookups,
  type DeltaRefIds,
  type DiffCacheEntry,
  type DiffWalk,
} from '@/lib/history'
import { i18n } from '@/lib/i18n'
import { currentStoryStore, diagnosticsHubStore } from '@/lib/stores'

import type { HubStackRoute } from './readers-beneath'
import { __setDeltaLogReads, type DeltaLogReads } from './reads'
import { useDeltaRowViews } from './use-delta-row-views'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return {
    NavigationContext: createContext<unknown>(undefined),
    NavigationRouteContext: createContext<unknown>(undefined),
    CommonActions: {
      setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }),
    },
  }
})
const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  dismiss: vi.fn<(count?: number) => void>(),
}))
vi.mock('expo-router', () => ({ useRouter: () => router }))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const HOUR = 3_600_000

const RENAME: Delta = {
  id: 'delta_1',
  branchId: 'br_main',
  entryId: null,
  actionId: 'act_1',
  logPosition: 9,
  source: 'user_edit',
  targetTable: 'entities',
  targetId: 'ent_kael',
  op: 'update',
  undoPayload: { description: 'calm' },
  encodingVersion: 1,
  createdAt: Date.now() - 2 * HOUR,
}
const CREATE: Delta = {
  ...RENAME,
  id: 'delta_2',
  op: 'create',
  source: 'ai_classifier',
  entryId: 'entry_12',
  undoPayload: null,
}

type Named = Readonly<Record<string, string>>
type BranchRows = { targets: Named; rows?: Named; entries?: Named; chapters?: Named }

const ROWS: Readonly<Record<string, BranchRows>> = {
  br_main: {
    targets: {
      'entities:ent_kael': 'Entity · Kael',
      'happening_awareness:haw_1': 'Awareness · Kael · The fire',
      'story_entries:entry_12': 'Entry · entry #12',
    },
    rows: { loc_inn: 'Kettle Inn' },
    entries: { entry_12: 'entry #12' },
    chapters: { chap_1: 'Chapter 1 · The Keep' },
  },
  br_fork: {
    targets: { 'entities:ent_kael': 'Entity · Kael Vex' },
    entries: { entry_12: 'entry #3' },
  },
}

function answer(branchId: string, refs: DeltaRefIds): DeltaLookups {
  const { targets, rows = {}, entries = {}, chapters = {} } = ROWS[branchId]
  const named = (ids: readonly string[], names: Named): ReadonlyMap<string, string | null> =>
    new Map(ids.map((id) => [id, names[id] ?? null]))
  return {
    targetNames: new Map(
      refs.targets.map(({ table, id }) => {
        const key = `${table}:${id}` as const
        return [key, targets[key] ?? 'Unknown row']
      }),
    ),
    viewers: new Map(),
    rowNames: named(refs.rows, rows),
    entryLabels: named(refs.entries, entries),
    chapterLabels: named(refs.chapters, chapters),
    clock: null,
  }
}

const diffOf = (old: Record<string, unknown>, now: Record<string, unknown>): DiffCacheEntry => ({
  old,
  new: now,
  names: {},
})

type Walked = Awaited<ReturnType<DiffWalk>>
const walked = (entries: Record<string, DiffCacheEntry>): Walked => ({
  entries: new Map(Object.entries(entries)),
  gone: new Set(),
})
const NEVER: DiffWalk = () => new Promise<never>(() => {})
const dispatch = vi.fn<(action: object) => void>()

const HOME: HubStackRoute = { key: 'home', name: 'index' }
const HUB = { key: 'hub', name: 'diagnostics/index' }
const READER: HubStackRoute = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_main' },
}

type Setup = {
  walk?: DiffWalk
  branchLabels?: boolean
  /** The stack the hub is in; none gives neither context. */
  stack?: { routes: readonly HubStackRoute[] }
}

function renderViews(deltas: readonly Delta[], { walk = NEVER, branchLabels, stack }: Setup = {}) {
  const client = createQueryClient()
  const diffs = createDiffCache({ walk })
  const navigation =
    stack === undefined
      ? undefined
      : ({
          getState: () => ({ routes: stack.routes, index: stack.routes.length - 1 }),
          dispatch,
          isFocused: () => true,
          addListener: () => () => {},
        } as unknown as NavigationValue)
  return renderHook(() => useDeltaRowViews(deltas, { branchLabels }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <DiffLoaderProvider value={diffs}>
          <NavigationContext.Provider value={navigation}>
            <NavigationRouteContext.Provider value={stack === undefined ? undefined : HUB}>
              {children}
            </NavigationRouteContext.Provider>
          </NavigationContext.Provider>
        </DiffLoaderProvider>
      </QueryClientProvider>
    ),
  })
}

function openBranch(branchId: string): void {
  currentStoryStore.open({
    storyId: 'story_1',
    branchId,
    definition: STORY_DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

async function selectStory(forkName = 'fork-1'): Promise<void> {
  const branch = { parentBranchId: null, forkEntryId: null, storyId: 'story_1' }
  diagnosticsHubStore.__setReads(
    createHubStoryReads({
      stories: [{ id: 'story_1', currentBranchId: 'br_main' }],
      branches: [
        { ...branch, id: 'br_main', name: 'main', createdAt: 1 },
        { ...branch, id: 'br_fork', name: forkName, createdAt: 2 },
      ],
    }),
  )
  await act(() => diagnosticsHubStore.pickStory('story_1', HUB_STORY_DB))
}

beforeEach(() => {
  dispatch.mockReset()
  router.dismiss.mockReset()
  __setDeltaLogReads({ lookups: async (branchId, refs) => answer(branchId, refs) })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  __setDeltaLogReads()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  currentStoryStore.__reset()
  vi.restoreAllMocks()
})

describe('useDeltaRowViews', () => {
  it('gives every delta a view at once, in order, and names it when its lookups land', async () => {
    const landing = Promise.withResolvers<void>()
    const lookups: DeltaLogReads['lookups'] = async (branchId, refs) => {
      await landing.promise
      return answer(branchId, refs)
    }
    __setDeltaLogReads({ lookups })
    const deltas = [CREATE, RENAME]
    const { result } = renderViews(deltas)
    const shown = () => result.current.map(({ key, row }) => [key, row.targetDisplayName])
    expect(shown()).toEqual([
      ['br_main:delta_2', 'Entity'],
      ['br_main:delta_1', 'Entity'],
    ])
    expect(result.current.map(({ delta }) => delta)).toEqual(deltas)
    expect(result.current.map(({ row }) => row.summary)).toEqual([
      'Created',
      'Modified Description',
    ])
    expect(result.current.map(({ entry }) => entry)).toEqual([null, null])

    await act(async () => landing.resolve())
    await waitFor(() =>
      expect(shown()).toEqual([
        ['br_main:delta_2', 'Entity · Kael'],
        ['br_main:delta_1', 'Entity · Kael'],
      ]),
    )
  })

  it('words the times again as minutes pass', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(RENAME.createdAt + 2 * 60_000)
    const deltas = [RENAME]
    const { result } = renderViews(deltas)
    // The lookups land first, or their own rebuild would word the time again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(result.current[0].row.targetDisplayName).toBe('Entity · Kael')
    expect(result.current[0].row.createdAtRelative).toBe('2m ago')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })

    expect(result.current[0].row.createdAtRelative).toBe('3m ago')
    expect(result.current[0].sheetTitle).toContain('3m ago')
  })

  it('upgrades an update to prose when its diff lands', async () => {
    const walk = Promise.withResolvers<Walked>()
    const deltas = [RENAME]
    const { result } = renderViews(deltas, { walk: () => walk.promise })
    await waitFor(() => expect(result.current[0].row.targetDisplayName).toBe('Entity · Kael'))
    expect(result.current[0].row.summary).toBe('Modified Description')

    await act(async () =>
      walk.resolve(walked({ delta_1: diffOf({ description: 'calm' }, { description: 'wary' }) })),
    )
    await waitFor(() => expect(result.current[0].row.summary).toBe('Description: "calm" → "wary"'))
  })

  it.each<[string, Delta, DiffCacheEntry, keyof DeltaRefIds, string, string]>([
    [
      'a chapter',
      {
        ...RENAME,
        targetTable: 'story_entries',
        targetId: 'entry_12',
        undoPayload: { chapterId: null },
      },
      diffOf({ chapterId: null }, { chapterId: 'chap_1' }),
      'chapters',
      'Modified Chapter',
      'Chapter: none → Chapter 1 · The Keep',
    ],
    [
      'an entity',
      { ...RENAME, undoPayload: { state: { current_location_id: null } } },
      diffOf(
        { state: { current_location_id: null } },
        { state: { current_location_id: 'loc_inn' } },
      ),
      'rows',
      'Modified Current location',
      'Current location: none → Kettle Inn',
    ],
  ])(
    'keeps the field-name summary while %s its prose names is unread',
    async (_what, delta, diff, kind, summary, prose) => {
      const landing = Promise.withResolvers<void>()
      const lookups = vi.fn<DeltaLogReads['lookups']>(async (branchId, refs) => {
        if (refs[kind].length > 0) await landing.promise
        return answer(branchId, refs)
      })
      __setDeltaLogReads({ lookups })
      const deltas = [delta]
      const { result } = renderViews(deltas, { walk: async () => walked({ delta_1: diff }) })
      // The diff has landed once the ids its prose names are asked for.
      await waitFor(() =>
        expect(lookups.mock.calls.some(([, refs]) => refs[kind].length > 0)).toBe(true),
      )
      expect(result.current[0].row.summary).toBe(summary)

      await act(async () => landing.resolve())
      await waitFor(() => expect(result.current[0].row.summary).toBe(prose))
    },
  )

  it('words a retrieval bump', async () => {
    const deltas: Delta[] = [
      {
        ...RENAME,
        source: 'periodic_classifier',
        targetTable: 'happening_awareness',
        targetId: 'haw_1',
        undoPayload: { retrievalCount: 3 },
      },
    ]
    const { result } = renderViews(deltas, {
      walk: async () => walked({ delta_1: diffOf({ retrievalCount: 3 }, { retrievalCount: 4 }) }),
    })
    await waitFor(() => expect(result.current[0].row.summary).toBe('Retrieval count: 3 → 4'))
  })

  it("keeps a fork's copy apart from the delta it copies", async () => {
    const deltas = [RENAME, { ...RENAME, branchId: 'br_fork' }]
    const { result } = renderViews(deltas, {
      walk: async ([delta]) =>
        walked({
          delta_1: diffOf(
            { description: 'calm' },
            { description: delta.branchId === 'br_fork' ? 'reckless' : 'wary' },
          ),
        }),
    })
    await waitFor(() =>
      expect(
        result.current.map(({ key, row }) => [key, row.targetDisplayName, row.summary]),
      ).toEqual([
        ['br_main:delta_1', 'Entity · Kael', 'Description: "calm" → "wary"'],
        ['br_fork:delta_1', 'Entity · Kael Vex', 'Description: "calm" → "reckless"'],
      ]),
    )
  })

  it('names the entry, and nothing for a row with no anchor or one off its branch', async () => {
    const deltas: Delta[] = [
      CREATE,
      { ...CREATE, id: 'delta_3', entryId: null },
      { ...CREATE, id: 'delta_4', entryId: 'entry_gone' },
    ]
    const { result } = renderViews(deltas)
    await waitFor(() => expect(result.current[0].entry?.label).toBe('entry #12'))
    expect(result.current.slice(1).map(({ entry }) => entry)).toEqual([null, null])
  })

  it('links no entry outside a navigator', async () => {
    openBranch('br_main')
    const deltas = [CREATE]
    const { result } = renderViews(deltas)
    await waitFor(() => expect(result.current[0].entry).toEqual({ label: 'entry #12', open: null }))
  })

  it('links the entry while a reader of its branch is beneath the hub', async () => {
    openBranch('br_main')
    const stack = { routes: [HOME, READER, HUB] }
    const deltas = [CREATE]
    const { result } = renderViews(deltas, { stack })
    await waitFor(() => expect(result.current[0].entry?.open).toBeTypeOf('function'))

    // Another story opened above the covered hub drops the reader; focus is what the hub hears.
    stack.routes = [HOME, HUB]
    act(() => diagnosticsHubStore.bumpFocusTick())
    expect(result.current[0].entry).toEqual({ label: 'entry #12', open: null })
  })

  it("presses through to the reader of the row's own branch, on its entry", async () => {
    openBranch('br_main')
    const stack = { routes: [HOME, READER, HUB] }
    const deltas = [CREATE, { ...CREATE, branchId: 'br_fork' }]
    const { result } = renderViews(deltas, { stack })
    await waitFor(() =>
      expect(result.current.map(({ entry }) => entry?.label)).toEqual(['entry #12', 'entry #3']),
    )
    expect(result.current[1].entry?.open).toBeNull()

    result.current[0].entry?.open?.()
    expect(dispatch.mock.calls).toEqual([
      [{ type: 'SET_PARAMS', payload: { params: { entry: 'entry_12' } }, source: 'reader' }],
    ])
    expect(router.dismiss.mock.calls).toEqual([[1]])
  })

  it("labels each row with its branch's name in a list that spans branches", async () => {
    await selectStory()
    const deltas = [RENAME, { ...RENAME, branchId: 'br_fork' }]
    const { result } = renderViews(deltas, { branchLabels: true })
    await waitFor(() =>
      expect(result.current.map(({ row, sheetTitle }) => [row.branchLabel, sheetTitle])).toEqual([
        ['main', 'Delta · main · update · Entity · Kael · 2h ago'],
        ['fork-1', 'Delta · fork-1 · update · Entity · Kael Vex · 2h ago'],
      ]),
    )
  })

  it.each([
    [
      'a name of 20 whole',
      'The lantern gate two',
      'Delta · The lantern gate two · update · Entity · Kael Vex · 2h ago',
    ],
    [
      'one of 21 cut',
      'The lantern gate two!',
      'Delta · The lantern gate two… · update · Entity · Kael Vex · 2h ago',
    ],
    [
      'no space before the ellipsis',
      'The lantern gate at dawn',
      'Delta · The lantern gate at… · update · Entity · Kael Vex · 2h ago',
    ],
    [
      'an emoji at the cut kept whole',
      'The lantern gate tw🔥 burns',
      'Delta · The lantern gate tw🔥… · update · Entity · Kael Vex · 2h ago',
    ],
  ])('cuts a long branch in the sheet title alone: %s', async (_case, name, title) => {
    await selectStory(name)
    const deltas = [{ ...RENAME, branchId: 'br_fork' }]
    const { result } = renderViews(deltas, { branchLabels: true })
    await waitFor(() => expect(result.current[0].sheetTitle).toBe(title))
    expect(result.current[0].row.branchLabel).toBe(name)
  })

  it('labels its rows once a selection lands after them', async () => {
    const deltas = [RENAME]
    const { result } = renderViews(deltas, { branchLabels: true })
    // Settled first, or the names' landing would word the row again and hide a missed label.
    await waitFor(() => expect(result.current[0].row.targetDisplayName).toBe('Entity · Kael'))
    expect(result.current[0].row.branchLabel).toBeNull()

    await selectStory()
    expect(result.current[0].row.branchLabel).toBe('main')
  })

  it("words the sheet title's op through history:op", () => {
    i18n.addResource('en', 'history', 'op.update', 'edited')
    try {
      const deltas = [RENAME]
      const { result } = renderViews(deltas)
      expect(result.current[0].sheetTitle).toBe('Delta · edited · Entity · 2h ago')
    } finally {
      i18n.addResource('en', 'history', 'op.update', 'update')
    }
  })

  it('leaves the branch out in one branch, and where the selection lacks it', async () => {
    await selectStory()
    const deltas = [RENAME]
    const one = renderViews(deltas)
    await waitFor(() => expect(one.result.current[0].row.targetDisplayName).toBe('Entity · Kael'))
    expect(one.result.current[0].row.branchLabel).toBeNull()
    expect(one.result.current[0].sheetTitle).toBe('Delta · update · Entity · Kael · 2h ago')

    act(() => diagnosticsHubStore.reset())
    const unselected = renderViews(deltas, { branchLabels: true })
    await waitFor(() =>
      expect(unselected.result.current[0].row.targetDisplayName).toBe('Entity · Kael'),
    )
    expect(unselected.result.current[0].row.branchLabel).toBeNull()
    expect(unselected.result.current[0].sheetTitle).toBe('Delta · update · Entity · Kael · 2h ago')
  })

  // Read by the rows a list has mounted: the rest of a long log would block a phone at each landing.
  it('words no row until something reads it', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const mistyped = diffOf({ description: 'calm' }, { description: 7 })
    const deltas = [RENAME, { ...RENAME, id: 'delta_2', logPosition: 2 }]
    const { result } = renderViews(deltas, {
      walk: async () => walked({ delta_1: mistyped, delta_2: mistyped }),
    })
    await waitFor(() => {
      expect(result.current[1].row.targetDisplayName).toBe('Entity · Kael')
      expect(warn).toHaveBeenCalled()
    })
    expect(warn.mock.calls.map(([, fields]) => fields?.deltaId)).toEqual(['delta_2'])
  })

  it('warns once for a value of the wrong type, and keeps the field-name summary', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const deltas = [RENAME]
    const { result } = renderViews(deltas, {
      walk: async () => walked({ delta_1: diffOf({ description: 'calm' }, { description: 7 }) }),
    })
    await waitFor(() => {
      expect(result.current[0].row.summary).toBe('Modified Description')
      expect(warn).toHaveBeenCalledTimes(1)
    })
    const before = result.current
    act(() => diagnosticsHubStore.bumpFocusTick())
    expect(result.current).not.toBe(before)
    expect(result.current[0].row.summary).toBe('Modified Description')
    await act(async () => {})
    expect(warn.mock.calls).toEqual([
      [
        'history.diff_prose_mistyped',
        { branchId: 'br_main', deltaId: 'delta_1', path: 'description' },
      ],
    ])
  })
})
