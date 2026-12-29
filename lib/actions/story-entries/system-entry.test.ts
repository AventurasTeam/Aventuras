import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { branches, stories, storyEntries, type SystemFailureMeta } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { entriesStore, undoRedoStore } from '@/lib/stores'

import { clearSystemEntry, raiseSystemEntry, writeSystemEntry } from './system-entry'
import { redoLastAction, undoLastAction } from './undo'
import { applyDeltaAction } from '../delta/apply-delta-action'

let ctx: {
  db: Awaited<ReturnType<typeof createTestDb>>['db']
  runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']
}

beforeEach(async () => {
  const { db, runInTransaction } = await createTestDb()
  ctx = { db, runInTransaction }
  await db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
  await db.insert(storyEntries).values([
    { id: 'e1', branchId: 'b1', position: 1, kind: 'opening', content: 'once', createdAt: 1 },
    { id: 'e2', branchId: 'b1', position: 2, kind: 'user_action', content: 'go', createdAt: 2 },
  ])
})
afterEach(() => {
  ctx = undefined as never
  entriesStore.__reset()
  undoRedoStore.__reset()
})

const systemRows = () => ctx.db.select().from(storyEntries).where(eq(storyEntries.kind, 'system'))

describe('writeSystemEntry', () => {
  it('inserts a kind=system entry at the branch tail with null metadata', async () => {
    const id = await writeSystemEntry({ branchId: 'b1', content: 'config broken' }, ctx)
    const rows = await systemRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id,
      kind: 'system',
      content: 'config broken',
      position: 3,
      metadata: null,
    })
  })

  it('leaves the count null, since a system row sits outside the region', async () => {
    await writeSystemEntry({ branchId: 'b1', content: 'config broken' }, ctx)
    const [row] = await systemRows()
    expect(row.contentTokens).toBeNull()
  })

  it('is a singleton — a second write replaces the first at the new tail', async () => {
    await writeSystemEntry({ branchId: 'b1', content: 'first' }, ctx)
    await writeSystemEntry({ branchId: 'b1', content: 'second' }, ctx)
    const rows = await systemRows()
    expect(rows).toHaveLength(1)
    expect(rows[0].content).toBe('second')
    expect(rows[0].position).toBe(3) // prior system entry cleared before MAX(position) recomputed
  })

  it('persists the failure discriminant and submission in metadata', async () => {
    const failure = {
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      detail: 'narrative has no profile',
      submission: { content: 'go north', composerMode: 'do' },
    }
    await writeSystemEntry({ branchId: 'b1', content: 'no profile', failure }, ctx)
    const rows = await systemRows()
    expect(rows[0].metadata?.systemFailure).toEqual(failure)
    // Inert placeholders — system entries are excluded from worldTime inheritance.
    expect(rows[0].metadata?.worldTime).toBe(0)
  })

  it('inserts at position 1 on an empty branch (COALESCE guard)', async () => {
    await ctx.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'empty', createdAt: 1 })
    const id = await writeSystemEntry({ branchId: 'b2', content: 'empty branch' }, ctx)
    const rows = await ctx.db.select().from(storyEntries).where(eq(storyEntries.branchId, 'b2'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id, position: 1 })
  })
})

describe('clearSystemEntry', () => {
  it('removes the system entry', async () => {
    await writeSystemEntry({ branchId: 'b1', content: 'x' }, ctx)
    await clearSystemEntry('b1', ctx)
    expect(await systemRows()).toHaveLength(0)
  })

  it('is a no-op when no system entry exists', async () => {
    await clearSystemEntry('b1', ctx)
    expect(await systemRows()).toHaveLength(0)
    expect((await ctx.db.select().from(storyEntries)).length).toBe(2) // content entries untouched
  })

  describe('the reader store', () => {
    const hydrateAll = async () =>
      entriesStore.hydrate('b1', await ctx.db.select().from(storyEntries))
    const heldIds = (branchId: string) => [...entriesStore.getEntries(branchId).keys()].sort()

    // A card the store kept would offer a Retry for a row that's gone, and Dismiss reloads nothing.
    it('takes the card out with the row, and nothing else', async () => {
      await writeSystemEntry({ branchId: 'b1', content: 'x' }, ctx)
      await hydrateAll()
      expect(heldIds('b1')).toHaveLength(3)

      await clearSystemEntry('b1', ctx)

      expect(heldIds('b1')).toEqual(['e1', 'e2'])
    })

    it('leaves the card standing when the delete rejects', async () => {
      const id = await writeSystemEntry({ branchId: 'b1', content: 'x' }, ctx)
      await hydrateAll()
      const refusing = { ...ctx, runInTransaction: () => Promise.reject(new Error('db gone')) }

      await expect(clearSystemEntry('b1', refusing)).rejects.toThrow('db gone')

      expect(heldIds('b1')).toContain(id)
    })

    it("leaves a held branch's card alone when clearing another branch", async () => {
      const id = await writeSystemEntry({ branchId: 'b1', content: 'x' }, ctx)
      await hydrateAll()
      await ctx.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'o', createdAt: 1 })

      await clearSystemEntry('b2', ctx)

      expect(heldIds('b1')).toContain(id)
    })
  })
})

describe('raiseSystemEntry', () => {
  const HELD = { content: 'I go north.', composerMode: 'do' }

  // A close's failure as the reader writes it; the held text is raiseSystemEntry's to add.
  const CLOSE_FAILURE = {
    kind: 'config-resolver',
    failure: 'tool-calling-off',
    target: 'lore-mgmt',
    close: 'failed',
  } satisfies Omit<SystemFailureMeta, 'submission'>

  const hydrateAll = async () =>
    entriesStore.hydrate('b1', await ctx.db.select().from(storyEntries))
  const heldIds = (branchId: string) => [...entriesStore.getEntries(branchId).keys()].sort()
  const failureOf = async (id: string) =>
    (await ctx.db.select().from(storyEntries).where(eq(storyEntries.id, id)))[0]?.metadata
      ?.systemFailure

  it("carries a standing entry's held text onto the entry it raises", async () => {
    await writeSystemEntry(
      { branchId: 'b1', content: 'turn failed', failure: { kind: 'provider', submission: HELD } },
      ctx,
    )

    const id = await raiseSystemEntry(
      { branchId: 'b1', content: "Chapter close can't run.", failure: CLOSE_FAILURE },
      ctx,
    )

    const rows = await systemRows()
    expect(rows.map((r) => r.id)).toEqual([id])
    expect(rows[0].content).toBe("Chapter close can't run.")
    expect(rows[0].metadata?.systemFailure).toEqual({ ...CLOSE_FAILURE, submission: HELD })
  })

  it('raises no held text when none stands, or the standing entry holds none', async () => {
    const first = await raiseSystemEntry(
      { branchId: 'b1', content: 'first', failure: CLOSE_FAILURE },
      ctx,
    )
    expect(await failureOf(first)).toEqual(CLOSE_FAILURE)

    const second = await raiseSystemEntry(
      { branchId: 'b1', content: 'second', failure: CLOSE_FAILURE },
      ctx,
    )
    expect(await failureOf(second)).toEqual(CLOSE_FAILURE)
  })

  it("never carries another branch's held text", async () => {
    await ctx.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'o', createdAt: 1 })
    await writeSystemEntry(
      { branchId: 'b2', content: 'turn failed', failure: { kind: 'provider', submission: HELD } },
      ctx,
    )

    const id = await raiseSystemEntry(
      { branchId: 'b1', content: 'close failed', failure: CLOSE_FAILURE },
      ctx,
    )

    expect(await failureOf(id)).toEqual(CLOSE_FAILURE)
  })

  it("takes the held text from the standing entry alone, never the caller's failure", async () => {
    // A full SystemFailureMeta still type-checks as the argument, its submission included.
    const stray: SystemFailureMeta = {
      ...CLOSE_FAILURE,
      submission: { content: 'Not the user’s text.', composerMode: 'say' },
    }

    const unheld = await raiseSystemEntry(
      { branchId: 'b1', content: 'close failed', failure: stray },
      ctx,
    )
    expect(await failureOf(unheld)).toEqual(CLOSE_FAILURE)

    await writeSystemEntry(
      { branchId: 'b1', content: 'turn failed', failure: { kind: 'provider', submission: HELD } },
      ctx,
    )
    const held = await raiseSystemEntry(
      { branchId: 'b1', content: 'close failed', failure: stray },
      ctx,
    )
    expect(await failureOf(held)).toEqual({ ...CLOSE_FAILURE, submission: HELD })
  })

  it("puts the entry in a loaded branch's store in place of the standing one", async () => {
    const standing = await writeSystemEntry({ branchId: 'b1', content: 'turn failed' }, ctx)
    await hydrateAll()

    const id = await raiseSystemEntry(
      { branchId: 'b1', content: 'close failed', failure: CLOSE_FAILURE },
      ctx,
    )

    expect(heldIds('b1')).toEqual(['e1', 'e2', id].sort())
    expect(heldIds('b1')).not.toContain(standing)
    const [row] = await ctx.db.select().from(storyEntries).where(eq(storyEntries.id, id))
    expect(entriesStore.getById('b1', id)).toEqual(row)
  })

  // A close whose pre-flight fails raises its card with no delta, so the redo stack stands.
  it('stays last when a redo restores the turns undone before it', async () => {
    const land = async (id: string, position: number, kind: 'user_action' | 'ai_reply') =>
      applyDeltaAction(
        {
          action: {
            kind: 'createStoryEntry',
            source: 'user_edit',
            payload: {
              entry: { id, branchId: 'b1', position, kind, content: id, createdAt: position },
            },
          },
          actionId: `act_${id}`,
          branchId: 'b1',
        },
        ctx,
      )
    await hydrateAll()
    expect(await land('r1', 3, 'ai_reply')).toMatchObject({ status: 'ok' })
    expect(await land('u2', 4, 'user_action')).toMatchObject({ status: 'ok' })
    expect(await undoLastAction('b1', ctx)).toEqual({ status: 'ok' })
    expect(await undoLastAction('b1', ctx)).toEqual({ status: 'ok' })
    const inOrder = async () =>
      (
        await ctx.db
          .select({ id: storyEntries.id, position: storyEntries.position })
          .from(storyEntries)
          .where(eq(storyEntries.branchId, 'b1'))
          .orderBy(asc(storyEntries.position))
      ).map(({ id, position }) => [id, position])
    expect(await inOrder()).toEqual([
      ['e1', 1],
      ['e2', 2],
    ])

    const card = await raiseSystemEntry(
      { branchId: 'b1', content: 'close failed', failure: CLOSE_FAILURE },
      ctx,
    )
    expect(await redoLastAction('b1', ctx)).toEqual({ status: 'ok' })
    expect(await redoLastAction('b1', ctx)).toEqual({ status: 'ok' })

    expect(await inOrder()).toEqual([
      ['e1', 1],
      ['e2', 2],
      ['r1', 3],
      ['u2', 4],
      [card, 5],
    ])
  })

  it('leaves the store alone when it holds another branch', async () => {
    await ctx.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'o', createdAt: 1 })
    entriesStore.hydrate('b2', [])

    await raiseSystemEntry({ branchId: 'b1', content: 'close failed', failure: CLOSE_FAILURE }, ctx)

    expect(entriesStore.getLoadedBranch()).toBe('b2')
    expect(heldIds('b2')).toEqual([])
    expect(await systemRows()).toHaveLength(1)
  })
})
