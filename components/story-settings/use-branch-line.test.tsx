// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { drizzle } from 'drizzle-orm/sqlite-proxy'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { flushReads } from '@/lib/cache/__tests__/flush-reads'
import {
  branches,
  chapters,
  dbSchema,
  stories,
  storyEntries,
  type DbCtx,
  type NewStoryEntry,
} from '@/lib/db'
import { failingFromSelect } from '@/lib/db/__tests__/failing-select'
import { createTestDb, makeCallback } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'
import { generationStore } from '@/lib/stores'

import { useBranchLine, type BranchLine, type BranchLineInput } from './use-branch-line'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

const FAILED_KIND = 'action_layer.story_settings_branch_line_failed'
const SELECTS_PER_READ = 3

const mainWith = (entries: number): BranchLine => ({
  status: 'ready',
  branches: 2,
  current: { name: 'main', entries, chapters: 1 },
})
const MAIN = mainWith(2)
const FORK: BranchLine = {
  status: 'ready',
  branches: 2,
  current: { name: 'fork', entries: 1, chapters: 0 },
}
const NO_CURRENT: BranchLine = { status: 'ready', branches: 2, current: null }

const entry = (branchId: string, position: number, kind: NewStoryEntry['kind']): NewStoryEntry => ({
  id: `e${position}`,
  branchId,
  position,
  kind,
  content: 'x',
  createdAt: position,
})

let testDb: TestDb

beforeEach(async () => {
  testDb = await createTestDb()
  await testDb.db.insert(stories).values([
    { id: 's1', title: 'S', createdAt: 0, updatedAt: 0 },
    { id: 's2', title: 'Other', createdAt: 0, updatedAt: 0 },
  ])
  await testDb.db.insert(branches).values([
    { id: 'br_main', storyId: 's1', name: 'main', createdAt: 0 },
    { id: 'br_fork', storyId: 's1', name: 'fork', createdAt: 1 },
    { id: 'br_other', storyId: 's2', name: 'other', createdAt: 0 },
  ])
  await testDb.db
    .insert(storyEntries)
    .values([
      entry('br_main', 1, 'opening'),
      entry('br_main', 2, 'user_action'),
      entry('br_main', 3, 'system'),
      entry('br_fork', 1, 'opening'),
    ])
  await testDb.db.insert(chapters).values({
    id: 'ch1',
    branchId: 'br_main',
    sequenceNumber: 1,
    title: 'T',
    summary: 'S',
    theme: 'H',
    startEntryId: 'e1',
    endEntryId: 'e2',
    tokenCount: 10,
    closedAt: 1,
    createdAt: 1,
    updatedAt: 1,
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const quietErrors = () => vi.spyOn(logger, 'error').mockImplementation(() => {})

// A falling reversal flag is one of the points settleCount bumps at; it needs no run fixture.
function settleARun() {
  act(() => {
    generationStore.setReversalInProgress(true)
    generationStore.setReversalInProgress(false)
  })
}

/** The test database, whose every query first waits for `gate`; a rejected gate fails it. */
function gated(gate: Promise<void>): DbCtx['db'] {
  const query = makeCallback(testDb.sqlite)
  return drizzle(
    async (...call: Parameters<typeof query>) => {
      await gate
      return query(...call)
    },
    { schema: dbSchema },
  )
}

/** The hook as the route holds it, with the line of every render and the branch it was for. */
function renderLine(initial: Partial<BranchLineInput> = {}) {
  const client = createQueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const seen: { branchId: string | null; line: BranchLine }[] = []
  let input: BranchLineInput = {
    storyId: 's1',
    branchId: 'br_main',
    active: true,
    db: testDb.db,
    ...initial,
  }
  const { result, rerender, unmount } = renderHook(
    (props: BranchLineInput) => {
      const line = useBranchLine(props)
      seen.push({ branchId: props.branchId, line })
      return line
    },
    { wrapper, initialProps: input },
  )
  const change = (next: Partial<BranchLineInput>) => {
    input = { ...input, ...next }
    rerender(input)
  }
  return { result, seen, change, unmount }
}

describe('useBranchLine', () => {
  it('is loading until the read lands, then names the branch and counts it', async () => {
    const { result } = renderLine()
    expect(result.current).toEqual({ status: 'loading' })
    await waitFor(() => expect(result.current).toEqual(MAIN))
  })

  it.each([null, 'br_other', 'br_gone'])(
    'has no current branch for %s, and still counts the branches',
    async (branchId) => {
      const { result } = renderLine({ branchId })
      await waitFor(() => expect(result.current).toEqual(NO_CURRENT))
    },
  )

  it.each<[string, Partial<BranchLineInput>]>([
    ['the tab is not shown', { active: false }],
    ['the route names no story', { storyId: undefined }],
  ])('reads nothing while %s', async (_when, input) => {
    const error = quietErrors()
    const { result } = renderLine({ ...input, db: failingFromSelect(testDb.db, 1) })
    await flushReads()
    expect(result.current).toEqual({ status: 'loading' })
    expect(error).not.toHaveBeenCalled()
  })

  it('reads again each time the tab shows, its figures standing meanwhile', async () => {
    const { result, seen, change } = renderLine()
    await waitFor(() => expect(result.current).toEqual(MAIN))

    change({ active: false })
    await testDb.db.insert(storyEntries).values(entry('br_main', 4, 'ai_reply'))
    await flushReads()
    expect(result.current).toEqual(MAIN)

    change({ active: true })
    await waitFor(() => expect(result.current).toEqual(mainWith(3)))
    const firstReady = seen.findIndex(({ line }) => line.status === 'ready')
    expect(seen.slice(firstReady).map(({ line }) => line.status)).not.toContain('loading')
  })

  it('reads again when a run settles while the tab shows, its figures standing meanwhile', async () => {
    const { result, seen } = renderLine()
    await waitFor(() => expect(result.current).toEqual(MAIN))

    await testDb.db.insert(storyEntries).values(entry('br_main', 4, 'ai_reply'))
    settleARun()
    await waitFor(() => expect(result.current).toEqual(mainWith(3)))
    const firstReady = seen.findIndex(({ line }) => line.status === 'ready')
    expect(seen.slice(firstReady).map(({ line }) => line.status)).not.toContain('loading')
  })

  it('reads nothing when a run settles while the tab is hidden', async () => {
    const error = quietErrors()
    const { result, change } = renderLine()
    await waitFor(() => expect(result.current).toEqual(MAIN))

    change({ active: false, db: failingFromSelect(testDb.db, 1) })
    settleARun()
    await flushReads()
    expect(result.current).toEqual(MAIN)
    expect(error).not.toHaveBeenCalled()
  })

  it('is failed after a failed read, logged once, until the next visit reads again', async () => {
    const error = quietErrors()
    const { result, change } = renderLine({ db: failingFromSelect(testDb.db, 1, 1) })
    await waitFor(() => expect(result.current).toEqual({ status: 'failed' }))
    await flushReads()
    expect(error).toHaveBeenCalledExactlyOnceWith(FAILED_KIND, {
      storyId: 's1',
      branchId: 'br_main',
      error: 'read failed',
    })

    change({ active: false })
    change({ active: true })
    await waitFor(() => expect(result.current).toEqual(MAIN))
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('is failed after a refresh that failed, not the figures from before it', async () => {
    quietErrors()
    const db = failingFromSelect(testDb.db, SELECTS_PER_READ + 1, 1)
    const { result, change } = renderLine({ db })
    await waitFor(() => expect(result.current).toEqual(MAIN))

    change({ active: false })
    change({ active: true })
    await waitFor(() => expect(result.current).toEqual({ status: 'failed' }))
  })

  it("is failed after a settle's read that failed, not the figures from before it", async () => {
    quietErrors()
    const db = failingFromSelect(testDb.db, SELECTS_PER_READ + 1, 1)
    const { result } = renderLine({ db })
    await waitFor(() => expect(result.current).toEqual(MAIN))

    settleARun()
    await waitFor(() => expect(result.current).toEqual({ status: 'failed' }))
  })

  it("never shows one branch's figures under another", async () => {
    const { result, seen, change } = renderLine()
    await waitFor(() => expect(result.current).toEqual(MAIN))

    change({ branchId: 'br_fork' })
    expect(result.current).toEqual({ status: 'loading' })
    await waitFor(() => expect(result.current).toEqual(FORK))
    expect(seen.filter(({ branchId }) => branchId === 'br_fork')).not.toContainEqual({
      branchId: 'br_fork',
      line: MAIN,
    })
  })

  it("never shows one story's branches under another", async () => {
    // Neither names a current branch, so only the story tells the two reads apart.
    const { result, change } = renderLine({ branchId: null })
    await waitFor(() => expect(result.current).toEqual(NO_CURRENT))

    change({ storyId: 's2' })
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'ready', branches: 1, current: null }),
    )
  })

  // Neither story names a current branch, so only the story tells its two reads apart.
  it.each<[string, Partial<BranchLineInput>, BranchLine, Partial<BranchLineInput>, BranchLine]>([
    ['branch', {}, MAIN, { branchId: 'br_fork' }, FORK],
    [
      'story',
      { branchId: null },
      NO_CURRENT,
      { storyId: 's2' },
      { status: 'ready', branches: 1, current: null },
    ],
  ])(
    "never shows the last %s's figures, standing over a settle's read, after a change",
    async (_what, input, before, next, after) => {
      const { result, seen, change } = renderLine(input)
      await waitFor(() => expect(result.current).toEqual(before))

      change({ db: gated(new Promise(() => {})) })
      settleARun()
      expect(result.current).toEqual(before)

      const changedAt = seen.length
      change({ ...next, db: testDb.db })
      expect(result.current).toEqual({ status: 'loading' })
      await waitFor(() => expect(result.current).toEqual(after))
      expect(seen.slice(changedAt).map(({ line }) => line)).not.toContainEqual(before)
    },
  )

  it('logs nothing for a read a branch change overtook', async () => {
    const error = quietErrors()
    const out = Promise.withResolvers<void>()
    const { result, change } = renderLine({ db: gated(out.promise) })
    await flushReads()
    expect(result.current).toEqual({ status: 'loading' })

    change({ branchId: 'br_fork', db: testDb.db })
    await waitFor(() => expect(result.current).toEqual(FORK))
    await act(async () => out.reject(new Error('busy')))
    await flushReads()

    expect(error).not.toHaveBeenCalled()
    expect(result.current).toEqual(FORK)
  })

  it('logs nothing for a read a settle overtook', async () => {
    const error = quietErrors()
    const out = Promise.withResolvers<void>()
    const { result, change } = renderLine({ db: gated(out.promise) })
    await flushReads()

    change({ db: testDb.db })
    settleARun()
    await waitFor(() => expect(result.current).toEqual(MAIN))
    await act(async () => out.reject(new Error('busy')))
    await flushReads()

    expect(error).not.toHaveBeenCalled()
    expect(result.current).toEqual(MAIN)
  })

  it('logs nothing for a read the screen left behind', async () => {
    const error = quietErrors()
    const out = Promise.withResolvers<void>()
    const { unmount } = renderLine({ db: gated(out.promise) })
    await flushReads()

    unmount()
    await act(async () => out.reject(new Error('busy')))
    await flushReads()

    expect(error).not.toHaveBeenCalled()
  })
})
