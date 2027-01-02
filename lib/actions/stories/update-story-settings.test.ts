import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import {
  branches,
  buildStorySettings,
  entities,
  setDefinitionKeysOps,
  setSwapTargetOp,
  stories,
  storyDefinitionSchema,
  storyEntries,
  storySettingsSchema,
  type DbCtx,
  type NewEntity,
  type SqlOp,
  type StoryDefinition,
  type StorySettings,
} from '@/lib/db'
import { failingFromSelect } from '@/lib/db/__tests__/failing-select'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'
import { PER_TURN_KIND, SUGGESTION_REFRESH_KIND } from '@/lib/pipeline'
import {
  currentStoryStore,
  generationStore,
  rehydrateStories,
  resetAllStores,
  storiesStore,
  undoRedoStore,
  type RunState,
} from '@/lib/stores'

import { loadOpenStory, setStoryFavorite } from './operational'
import { unsetBranchLead, withBranchLeadLock } from './set-lead'
import {
  saveStorySettingsSession,
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  updateStorySettings,
  type StorySettingsPatch,
  type StorySettingsSessionPatch,
} from './update-story-settings'
import { reserveRunAfterGateCheck } from '../delta/__tests__/gate-race'
import { __redoGroupForTest } from '../delta/redo'

const STORY_DEFINITION = storyDefinitionSchema.parse({
  mode: 'adventure',
  narration: 'third',
  genre: { label: 'Fantasy', promptBody: 'high fantasy' },
  tone: { label: 'Wry', promptBody: 'wry' },
  setting: 'A keep on a hill.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
})

const CREATIVE_THIRD: StoryDefinition = { ...STORY_DEFINITION, mode: 'creative' }

afterEach(() => {
  vi.restoreAllMocks()
  resetAllStores()
})

// classifierCadence and suggestionCount must stay different from
// STORY_SETTINGS_DEFAULTS (5 and 3): the merge assertions can only tell a
// preserved value from a re-defaulted one while those differ.
async function seed() {
  const { db, sqlite, runInTransaction } = await createTestDb()
  const settings = buildStorySettings('adventure', {
    defaultStorySettings: {
      classifierCadence: 2,
      suggestionCount: 6,
      // Pinned false so the currentStoryStore test below can observe a real
      // false→true transition; the new story-creation default is true.
      suggestionsEnabled: false,
      models: {
        narrative: { providerId: 'prov-1', modelId: 'model-a' },
        classifier: { providerId: 'prov-1', modelId: 'model-b' },
      },
    },
    embeddingModelId: 'embed-a',
    embeddingProviderId: null,
    defaultSuggestionCategories: { adventure: [], creative: [] },
  })
  await db.insert(stories).values({
    id: 'story_1',
    title: 'Aria',
    status: 'active',
    currentBranchId: 'branch_1',
    definition: STORY_DEFINITION,
    settings,
    createdAt: 1,
    updatedAt: 1,
  })
  await db
    .insert(branches)
    .values({ id: 'branch_1', storyId: 'story_1', name: 'main', createdAt: 1 })
  return { db, sqlite, runInTransaction, settings }
}

type Seeded = Awaited<ReturnType<typeof seed>>

/** What a save can write, its blobs as text: a column's own mapper throws on one that isn't JSON. */
function storedText({ sqlite }: Pick<Seeded, 'sqlite'>) {
  return sqlite
    .prepare(`SELECT title, settings, definition, updated_at FROM stories WHERE id = 'story_1'`)
    .get() as {
    title: string
    settings: string | null
    definition: string | null
    updated_at: number
  }
}

function startRun(kind: string, gateBehavior: RunState['gateBehavior']): void {
  generationStore.startRun({
    runId: `run-${kind}`,
    kind,
    gateBehavior,
    interruptible: null,
    beforeTurn: false,
    actionId: `action-${kind}`,
    storyId: 'story_1',
    branchId: 'branch_1',
    abortController: new AbortController(),
    currentPhase: 'running',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  })
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

/**
 * `db`, whose re-read of the stories starts only once `meanwhile` has run. `fails`: that read
 * throws, or with 'every' each later one too.
 */
function rereadAfter<T extends object>(
  db: T,
  meanwhile: () => Promise<unknown>,
  fails?: 'once' | 'every',
): T {
  return new Proxy(db, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown
      if (typeof value !== 'function') return value
      if (prop !== 'select') return value.bind(target) as unknown
      const select = value.bind(target) as (columns: object) => {
        from: (table: unknown) => PromiseLike<unknown>
      }
      return (columns: object) => {
        if (!('title' in columns)) {
          if (fails === 'every') throw new Error('read failed')
          return select(columns)
        }
        return {
          from: async (table: unknown) => {
            await meanwhile()
            if (fails !== undefined) throw new Error('read failed')
            return select(columns).from(table)
          },
        }
      }
    },
  })
}

/**
 * `db`, calling `onRead` as each select starts: `stories` for the store's re-read, else the columns
 * it names, or `whole row`.
 */
function watchingSelects<T extends object>(db: T, onRead: (read: string) => void): T {
  return new Proxy(db, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown
      if (typeof value !== 'function') return value
      if (prop !== 'select') return value.bind(target) as unknown
      return (columns?: object) => {
        const names = Object.keys(columns ?? {})
        onRead(names.includes('title') ? 'stories' : names.join('+') || 'whole row')
        return (value as (columns?: object) => unknown).call(target, columns)
      }
    },
  })
}

/** The story open on `settings`, its row in the store. */
async function open(
  db: Seeded['db'],
  settings: StorySettings,
  definition: StoryDefinition = STORY_DEFINITION,
) {
  await rehydrateStories(db)
  currentStoryStore.set({ storyId: 'story_1', branchId: 'branch_1', definition, settings })
}

const held = () => ({
  row: storiesStore.getStories().rows[0]?.settings,
  open: currentStoryStore.getCurrentStory()?.settings,
})

describe('updateStorySettings', () => {
  it.each([PER_TURN_KIND, PERIODIC_CLASSIFIER_KIND, 'chapter-close', SUGGESTION_REFRESH_KIND])(
    'rejects settings writes while %s owns the hard gate',
    async (kind) => {
      const { db, runInTransaction } = await seed()
      startRun(kind, 'hard-gate')

      const result = await updateStorySettings(
        'story_1',
        { suggestionCount: 2 },
        { db, runInTransaction },
        99,
      )

      expect(result).toEqual({ status: 'rejected', reason: 'generation in flight' })
      const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
      expect(row.settings?.suggestionCount).toBe(6)
      expect(row.updatedAt).toBe(1)
    },
  )

  it('merges the patch without clobbering sibling fields', async () => {
    const { db, runInTransaction, settings } = await seed()

    const next = await updateStorySettings(
      'story_1',
      { suggestionCount: 5 },
      { db, runInTransaction },
      99,
    )

    expect(next).toMatchObject({ status: 'ok' })
    if (next.status !== 'ok') throw new Error('expected the settings write to succeed')
    expect(next.settings.suggestionCount).toBe(5)
    expect(next.settings.classifierCadence).toBe(2)
    expect(next.settings.embedding_model_id).toBe(settings.embedding_model_id)

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.suggestionCount).toBe(5)
    expect(row.settings?.classifierCadence).toBe(2)
    expect(row.updatedAt).toBe(99)

    const mirrored = storiesStore.getStories().rows.find((r) => r.id === 'story_1')
    expect(mirrored?.settings?.suggestionCount).toBe(5)
    expect(mirrored?.updatedAt).toBe(99)
  })

  it('replaces nested objects wholesale rather than merging them', async () => {
    const { db, runInTransaction, settings } = await seed()
    expect(settings.models).toEqual({
      narrative: { providerId: 'prov-1', modelId: 'model-a' },
      classifier: { providerId: 'prov-1', modelId: 'model-b' },
    })

    const next = await updateStorySettings(
      'story_1',
      { models: { narrative: { providerId: 'prov-1', modelId: 'model-c' } } },
      { db, runInTransaction },
      99,
    )

    expect(next).toMatchObject({ status: 'ok' })
    if (next.status !== 'ok') throw new Error('expected the settings write to succeed')
    expect(next.settings.models).toEqual({
      narrative: { providerId: 'prov-1', modelId: 'model-c' },
    })
  })

  it('a save landing mid-swap leaves the swap marker keys intact', async () => {
    const { db, runInTransaction } = await seed()

    // Injects the swap's phase-1 marker write between the action's validation
    // and its own write — the exact interleave a read-merge-write loses.
    const interleaved: typeof runInTransaction = async (ops) => {
      await runInTransaction([
        setSwapTargetOp(
          'story_1',
          { modelId: 'target-model', backend: 'provider', providerId: 'prov_1' },
          50,
        ),
      ])
      await runInTransaction(ops)
    }

    const result = await updateStorySettings(
      'story_1',
      { suggestionCount: 2 },
      { db, runInTransaction: interleaved },
      99,
    )

    expect(result).toMatchObject({ status: 'ok' })
    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.suggestionCount).toBe(2)
    expect(row.settings?.embedding_swap_target).toBe('target-model')
    expect(row.settings?.embedding_swap_backend).toBe('provider')
    expect(row.settings?.embedding_swap_provider_id).toBe('prov_1')
  })

  // json_patch would delete the key, and activePackId is required-nullable, so
  // the next read would report the whole blob corrupt.
  it('writes an explicit null without deleting the key', async () => {
    const { db, sqlite, runInTransaction } = await seed()

    const result = await updateStorySettings(
      'story_1',
      { activePackId: null },
      { db, runInTransaction },
      99,
    )

    expect(result).toMatchObject({ status: 'ok', settings: { activePackId: null } })
    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.activePackId).toBeNull()
    const [stored] = sqlite
      .prepare(
        `SELECT json_type(settings, '$.activePackId') AS t FROM stories WHERE id = 'story_1'`,
      )
      .all() as { t: string | null }[]
    expect(stored.t).toBe('null')
  })

  it('refreshes currentStoryStore when the updated story is open', async () => {
    const { db, runInTransaction, settings } = await seed()
    currentStoryStore.set({
      storyId: 'story_1',
      branchId: 'branch_1',
      definition: STORY_DEFINITION,
      settings,
    })

    expect(settings.suggestionsEnabled).toBe(false)

    await updateStorySettings('story_1', { suggestionsEnabled: true }, { db, runInTransaction }, 99)

    expect(currentStoryStore.getCurrentStory()?.settings.suggestionsEnabled).toBe(true)
    expect(currentStoryStore.getCurrentStory()?.settings.classifierCadence).toBe(2)
    expect(currentStoryStore.getCurrentStory()?.branchId).toBe('branch_1')
    expect(currentStoryStore.getCurrentStory()?.definition).toEqual(STORY_DEFINITION)
  })

  it('leaves currentStoryStore alone when a different story is open', async () => {
    const { db, runInTransaction, settings } = await seed()
    currentStoryStore.set({
      storyId: 'story_other',
      branchId: 'branch_other',
      definition: STORY_DEFINITION,
      settings,
    })

    await updateStorySettings('story_1', { suggestionCount: 4 }, { db, runInTransaction }, 99)

    expect(currentStoryStore.getCurrentStory()?.storyId).toBe('story_other')
    expect(currentStoryStore.getCurrentStory()?.settings.suggestionCount).toBe(
      settings.suggestionCount,
    )
  })

  it('treats an undefined-valued key as untouched rather than a reset to default', async () => {
    const { db, runInTransaction, settings } = await seed()
    expect(settings.suggestionCount).toBe(6)

    const next = await updateStorySettings(
      'story_1',
      { suggestionCount: undefined, piggybackMode: 'on' },
      { db, runInTransaction },
      99,
    )

    expect(next).toMatchObject({ status: 'ok' })
    if (next.status !== 'ok') throw new Error('expected the settings write to succeed')
    expect(next.settings.suggestionCount).toBe(6)
    expect(next.settings.piggybackMode).toBe('on')

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.suggestionCount).toBe(6)
  })

  // json_set needs at least one path/value pair: without the guard an empty
  // patch emits `json_set(settings, )`, a SQL syntax error.
  it('emits no UPDATE when the patch has nothing to set', async () => {
    const { db, runInTransaction } = await seed()

    const next = await updateStorySettings('story_1', {}, { db, runInTransaction }, 99)

    expect(next).toMatchObject({ status: 'ok' })
    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.updatedAt).toBe(1)
  })

  it('rejects rather than self-heals when the stored settings are corrupt', async () => {
    const { db, sqlite, runInTransaction, settings } = await seed()
    const corrupt = JSON.stringify({ ...settings, classifierCadence: 'broken' })
    sqlite.exec(`UPDATE stories SET settings = '${corrupt}' WHERE id = 'story_1'`)

    await expect(
      updateStorySettings('story_1', { suggestionCount: 5 }, { db, runInTransaction }, 99),
    ).rejects.toThrow(StorySettingsUnreadableError)

    // The corrupt key is outside the patch, so it must survive rather than be
    // rebuilt from defaults by a save that reports failure.
    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.classifierCadence).toBe('broken')
    expect(storiesStore.getStories().openFailures.story_1).toBe('settings-corrupt')
  })

  // The write is key-scoped, so overwriting the corrupt key leaves a readable
  // blob; a stale repair flag strands the story behind attemptOpenStory's gate.
  it('clears the repair flag when the save makes the settings readable again', async () => {
    const { db, sqlite, runInTransaction, settings } = await seed()
    const corrupt = JSON.stringify({ ...settings, classifierCadence: 'broken' })
    sqlite.exec(`UPDATE stories SET settings = '${corrupt}' WHERE id = 'story_1'`)

    await expect(
      updateStorySettings('story_1', { suggestionCount: 5 }, { db, runInTransaction }, 99),
    ).rejects.toThrow(StorySettingsUnreadableError)
    expect(storiesStore.getStories().openFailures.story_1).toBe('settings-corrupt')

    const next = await updateStorySettings(
      'story_1',
      { classifierCadence: 7 },
      { db, runInTransaction },
      100,
    )

    expect(next).toMatchObject({ status: 'ok', settings: { classifierCadence: 7 } })
    expect(storiesStore.getStories().openFailures.story_1).toBeUndefined()
  })

  it('throws for an unknown story', async () => {
    const { db, runInTransaction } = await seed()

    await expect(
      updateStorySettings('story_missing', { suggestionCount: 2 }, { db, runInTransaction }, 99),
    ).rejects.toThrow('Story not found')
  })

  it('rejects an invalid patch without writing', async () => {
    const { db, runInTransaction } = await seed()

    await expect(
      updateStorySettings(
        'story_1',
        { suggestionCount: 'lots' } as never,
        { db, runInTransaction },
        99,
      ),
    ).rejects.toThrow()

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.updatedAt).toBe(1)
  })

  // Zod strips unknown keys, so without an explicit check a typo'd key reports
  // a successful save that wrote nothing.
  it('rejects an unknown key by name instead of silently dropping it', async () => {
    const { db, runInTransaction } = await seed()

    await expect(
      updateStorySettings('story_1', { suggestionCoutn: 4 } as never, { db, runInTransaction }, 99),
    ).rejects.toThrow('suggestionCoutn')

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.updatedAt).toBe(1)
  })

  // `key in shape` passes for every Object.prototype member, so these reached
  // zod, were stripped, and reported a successful save that wrote nothing.
  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty'])(
    'rejects the prototype key %s instead of silently dropping it',
    async (key) => {
      const { db, runInTransaction } = await seed()

      await expect(
        updateStorySettings('story_1', { [key]: 'x' } as never, { db, runInTransaction }, 99),
      ).rejects.toThrow(key)

      const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
      expect(row.updatedAt).toBe(1)
    },
  )

  it('flags the story for repair when the stored settings are unreadable', async () => {
    const { db, sqlite, runInTransaction } = await seed()
    sqlite.exec(`UPDATE stories SET settings = NULL WHERE id = 'story_1'`)

    await expect(
      updateStorySettings('story_1', { suggestionCount: 2 }, { db, runInTransaction }, 99),
    ).rejects.toThrow()

    expect(storiesStore.getStories().openFailures.story_1).toBe('settings-corrupt')
  })

  // The user must not be told their changes were lost: the write landed. The store's re-read is the
  // first select after it, the action's own read of the row the second.
  it.each([
    ["the store's re-read", 1],
    ['every read after it', Infinity],
  ])('reports a stale store, not a failed save, when %s fails', async (_read, failing) => {
    const { db, runInTransaction, settings } = await seed()

    await expect(
      updateStorySettings(
        'story_1',
        { suggestionCount: 2 },
        { db: failingFromSelect(db, 1, failing), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.suggestionCount).toBe(2)
    expect(row.updatedAt).toBe(99)
    expect(settings.suggestionCount).toBe(6)
  })

  it.each([
    ["the store's re-read", 1],
    ['every read after it', Infinity],
  ])(
    'hands the saved settings to the open story and its row when %s fails',
    async (_read, failing) => {
      const { db, runInTransaction, settings } = await seed()
      await rehydrateStories(db)
      currentStoryStore.set({
        storyId: 'story_1',
        branchId: 'branch_1',
        definition: STORY_DEFINITION,
        settings,
      })
      const saved = { ...settings, suggestionsEnabled: true }

      await expect(
        updateStorySettings(
          'story_1',
          { suggestionsEnabled: true },
          { db: failingFromSelect(db, 1, failing), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

      expect(currentStoryStore.getCurrentStory()).toMatchObject({
        storyId: 'story_1',
        branchId: 'branch_1',
        settings: saved,
      })
      expect(storiesStore.getStories().rows[0]?.settings).toEqual(saved)
    },
  )

  it.each(['once', 'every'] as const)(
    'ends on the later of two saves of one key when the first fails to re-read, %s',
    async (fails) => {
      const { db, runInTransaction, settings } = await seed()
      await open(db, settings)
      let second: ReturnType<typeof updateStorySettings> | undefined
      const first = updateStorySettings(
        'story_1',
        { suggestionCount: 2 },
        {
          db: rereadAfter(
            db,
            () => {
              second = updateStorySettings(
                'story_1',
                { suggestionCount: 4 },
                { db, runInTransaction },
                100,
              )
              // Time enough for the second to overtake the first, were it let.
              return Promise.race([second, pause()])
            },
            fails,
          ),
          runInTransaction,
        },
        99,
      )

      await expect(first).rejects.toBeInstanceOf(StorySettingsStaleStoreError)
      expect((await second)?.status).toBe('ok')
      const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
      expect(row.settings?.suggestionCount).toBe(4)
      expect(held()).toMatchObject({ row: { suggestionCount: 4 }, open: { suggestionCount: 4 } })
    },
  )

  // The swap takes no turn with the saves: it commits and publishes whenever its engine ends.
  it.each([undefined, 'once', 'every'] as const)(
    'keeps what an embedder swap published before its re-read (failing: %s)',
    async (fails) => {
      const { db, runInTransaction, settings } = await seed()
      await open(db, settings)
      const swap = async () => {
        const target = { modelId: 'target-model', backend: 'local' } as const
        await runInTransaction([setSwapTargetOp('story_1', target, 98)])
        await open(db, { ...settings, embedding_swap_target: 'target-model' })
      }

      const save = updateStorySettings(
        'story_1',
        { suggestionCount: 2 },
        { db: rereadAfter(db, swap, fails), runInTransaction },
        99,
      )
      if (fails) await expect(save).rejects.toBeInstanceOf(StorySettingsStaleStoreError)
      else expect((await save).status).toBe('ok')

      const both = { suggestionCount: 2, embedding_swap_target: 'target-model' }
      expect(held()).toMatchObject({ row: both, open: both })
    },
  )

  it("drops a key the saved row no longer has when the store's re-read fails", async () => {
    const { db, runInTransaction, settings } = await seed()
    const held = { ...settings, embedding_swap_target: 'gone-model' }
    await db.update(stories).set({ settings: held }).where(eq(stories.id, 'story_1'))
    await rehydrateStories(db)
    await db.update(stories).set({ settings }).where(eq(stories.id, 'story_1'))
    currentStoryStore.set({
      storyId: 'story_1',
      branchId: 'branch_1',
      definition: STORY_DEFINITION,
      settings: held,
    })

    await expect(
      updateStorySettings(
        'story_1',
        { suggestionCount: 2 },
        { db: failingFromSelect(db, 1, 1), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

    expect(currentStoryStore.getCurrentStory()?.settings.embedding_swap_target).toBeUndefined()
    expect(storiesStore.getStories().rows[0]?.settings?.embedding_swap_target).toBeUndefined()
  })
})

describe('saveStorySettingsSession', () => {
  it('writes the settings patch and the column patch in ONE transaction', async () => {
    const { db, runInTransaction } = await seed()
    const tx = vi.fn(runInTransaction)

    const result = await saveStorySettingsSession(
      'story_1',
      { settings: { suggestionCount: 2 }, columns: { title: 'Renamed', favorite: true } },
      { db, runInTransaction: tx },
      99,
    )

    expect(result.status).toBe('ok')
    expect(tx).toHaveBeenCalledTimes(1)
    const ops = tx.mock.calls[0]?.[0] ?? []
    expect(ops.map((op) => op.sql.slice(0, 30))).toEqual([
      'UPDATE stories SET settings = ',
      'UPDATE stories SET title = ?, ',
    ])
    const [row] = await db
      .select({ title: stories.title, favorite: stories.favorite, settings: stories.settings })
      .from(stories)
      .where(eq(stories.id, 'story_1'))
    expect(row).toMatchObject({ title: 'Renamed', favorite: 1 })
    expect(row?.settings?.suggestionCount).toBe(2)
    expect(storiesStore.getStories().rows[0]?.title).toBe('Renamed')
  })

  it('rolls the settings patch back when the transaction fails after it', async () => {
    const { db, runInTransaction, settings } = await seed()
    // Only the batch carrying the column write fails, so a settings UPDATE
    // committed in a separate transaction would survive it.
    const failing = (ops: { sql: string; params: unknown[] }[]) =>
      runInTransaction(
        ops.some((op) => op.sql.startsWith('UPDATE stories SET title'))
          ? [...ops, { sql: 'INSERT INTO stories (id) VALUES (NULL)', params: [] }]
          : ops,
      )

    await expect(
      saveStorySettingsSession(
        'story_1',
        { settings: { suggestionCount: 2 }, columns: { title: 'Renamed' } },
        { db, runInTransaction: failing },
        99,
      ),
    ).rejects.toThrow('NOT NULL constraint failed: stories.id')

    const [row] = await db
      .select({ title: stories.title, settings: stories.settings })
      .from(stories)
      .where(eq(stories.id, 'story_1'))
    expect(row?.title).toBe('Aria')
    expect(row?.settings?.suggestionCount).toBe(settings.suggestionCount)
  })

  it('refuses a column patch on a draft story without touching settings', async () => {
    const { db, runInTransaction, settings } = await seed()
    await db.update(stories).set({ status: 'draft' }).where(eq(stories.id, 'story_1'))

    const result = await saveStorySettingsSession(
      'story_1',
      { settings: { suggestionCount: 2 }, columns: { status: 'archived' } },
      { db, runInTransaction },
      99,
    )

    expect(result).toEqual({ status: 'rejected', reason: 'draft story' })
    const [row] = await db
      .select({ settings: stories.settings, updatedAt: stories.updatedAt })
      .from(stories)
      .where(eq(stories.id, 'story_1'))
    expect(row?.settings?.suggestionCount).toBe(settings.suggestionCount)
    expect(row?.updatedAt).toBe(1)
  })

  it('updateStorySettings is the settings-only form of the same commit', async () => {
    const { db, runInTransaction } = await seed()
    const result = await updateStorySettings(
      'story_1',
      { suggestionCount: 4 },
      { db, runInTransaction },
      99,
    )
    expect(result.status).toBe('ok')
    expect(storiesStore.getStories().rows[0]?.settings?.suggestionCount).toBe(4)
  })

  it('refuses a save when a run starts while the status is being read', async () => {
    const { db, runInTransaction } = await seed()
    // Starts the run inside the status read, after a gate checked up front would have passed.
    const racingDb = new Proxy(db, {
      get(target, prop) {
        const value = Reflect.get(target, prop) as unknown
        if (prop !== 'select' || typeof value !== 'function') {
          return typeof value === 'function' ? value.bind(target) : value
        }
        return (...args: unknown[]) => {
          startRun(PER_TURN_KIND, 'hard-gate')
          return (value as (...a: unknown[]) => unknown).apply(target, args)
        }
      },
    })

    const result = await saveStorySettingsSession(
      'story_1',
      { settings: { suggestionCount: 2 }, columns: { title: 'Renamed' } },
      { db: racingDb, runInTransaction },
      99,
    )

    expect(result).toEqual({ status: 'rejected', reason: 'generation in flight' })
    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.title).toBe('Aria')
    expect(row.updatedAt).toBe(1)
  })

  // generation-pipeline.md → A run's settings: a run settles a save that passed the gate before its
  // pre-flight reads the open story, so nothing changes the settings while it is in flight.
  it('makes a run reserving right after the gate wait for the save to publish', async () => {
    const { db, runInTransaction, settings } = await seed()
    currentStoryStore.set({
      storyId: 'story_1',
      branchId: 'branch_1',
      definition: STORY_DEFINITION,
      settings,
    })
    const race = reserveRunAfterGateCheck(1, () => startRun(PER_TURN_KIND, 'hard-gate'))
    try {
      const saving = updateStorySettings(
        'story_1',
        { suggestionCount: 4 },
        { db, runInTransaction },
        99,
      )
      await race.settled
      // Read as the run's wait ends, where its pre-flight reads the open story's settings.
      expect(currentStoryStore.getCurrentStory()?.settings.suggestionCount).toBe(4)
      expect(race.checks()).toBe(1)
      expect(await saving).toMatchObject({ status: 'ok' })
    } finally {
      race.restore()
    }
  })

  it('makes that run wait for a save still behind another one of the story', async () => {
    const { db, runInTransaction, settings } = await seed()
    await open(db, settings)
    // The second save's check: by then it waits for the first.
    const race = reserveRunAfterGateCheck(2, () => startRun(PER_TURN_KIND, 'hard-gate'))
    try {
      const saves = [
        updateStorySettings(
          'story_1',
          { suggestionCount: 4 },
          { db: rereadAfter(db, pause), runInTransaction },
          99,
        ),
        updateStorySettings('story_1', { classifierCadence: 9 }, { db, runInTransaction }, 100),
      ]
      await race.settled
      expect(held().open).toMatchObject({ suggestionCount: 4, classifierCadence: 9 })
      expect((await Promise.all(saves)).map((result) => result.status)).toEqual(['ok', 'ok'])
    } finally {
      race.restore()
    }
  })

  it('writes nothing when the column patch fails validation', async () => {
    const { db, runInTransaction, settings } = await seed()

    await expect(
      saveStorySettingsSession(
        'story_1',
        { settings: { suggestionCount: 2 }, columns: { title: '   ' } },
        { db, runInTransaction },
        99,
      ),
    ).rejects.toThrow(/title/)

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.settings?.suggestionCount).toBe(settings.suggestionCount)
    expect(row.updatedAt).toBe(1)
  })

  // The surface keys its copy off the class: a plain Error here reads as a lost
  // save, and the columns below prove that claim false.
  it('rehydrates the committed columns before throwing on a corrupt read-back', async () => {
    const { db, sqlite, runInTransaction, settings } = await seed()
    const corrupt = JSON.stringify({ ...settings, classifierCadence: 'broken' })
    sqlite.exec(`UPDATE stories SET settings = '${corrupt}' WHERE id = 'story_1'`)
    await rehydrateStories(db)

    const error = await saveStorySettingsSession(
      'story_1',
      { columns: { title: 'Renamed' } },
      { db, runInTransaction },
      99,
    ).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(StorySettingsUnreadableError)
    expect(error).not.toBeInstanceOf(StorySettingsStaleStoreError)

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.title).toBe('Renamed')
    const mirrored = storiesStore.getStories().rows.find((r) => r.id === 'story_1')
    expect(mirrored?.title).toBe('Renamed')
    expect(storiesStore.getStories().openFailures.story_1).toBe('settings-corrupt')
  })
})

describe('saveStorySettingsSession with a definition', () => {
  it('writes settings, columns and definition keys in ONE transaction', async () => {
    const { db, runInTransaction } = await seed()
    const tx = vi.fn(runInTransaction)

    const result = await saveStorySettingsSession(
      'story_1',
      {
        settings: { suggestionCount: 2 },
        columns: { title: 'Renamed' },
        definition: { mode: 'creative', genre: { label: 'Noir', promptBody: 'rain and regret' } },
      },
      { db, runInTransaction: tx },
      99,
    )

    expect(result.status).toBe('ok')
    expect(tx).toHaveBeenCalledTimes(1)
    const ops = tx.mock.calls[0]?.[0] ?? []
    expect(ops.map((op) => op.sql.slice(0, 30))).toEqual([
      'UPDATE stories SET settings = ',
      'UPDATE stories SET title = ?, ',
      'UPDATE stories SET definition ',
    ])
    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row).toMatchObject({ title: 'Renamed', updatedAt: 99 })
    expect(row.settings?.suggestionCount).toBe(2)
    expect(row.definition).toStrictEqual({
      mode: 'creative',
      narration: 'third',
      genre: { label: 'Noir', promptBody: 'rain and regret' },
      tone: { label: 'Wry', promptBody: 'wry' },
      setting: 'A keep on a hill.',
      calendarSystemId: 'gregorian',
      worldTimeOrigin: { year: 0 },
    })
  })

  // `stories` has other writers, so the merge it checks is never what it writes.
  it('leaves a key it was not given as another writer put it mid-save', async () => {
    const { db, runInTransaction } = await seed()
    const grim = { label: 'Grim', promptBody: 'grim' }
    const interleaved: typeof runInTransaction = async (ops) => {
      await runInTransaction(setDefinitionKeysOps('story_1', { tone: grim }, 50))
      await runInTransaction(ops)
    }

    await saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'creative' } },
      { db, runInTransaction: interleaved },
      99,
    )

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.definition).toEqual({ ...CREATIVE_THIRD, tone: grim })
  })

  it('takes an undefined value as untouched, and drops what the schema does not hold', async () => {
    const { db, runInTransaction } = await seed()
    const genre = { label: 'Noir', promptBody: 'rain and regret', legacy: 'old' }

    await saveStorySettingsSession(
      'story_1',
      { definition: { mode: undefined, genre } },
      { db, runInTransaction },
      99,
    )

    const [row] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
    expect(row.definition?.mode).toBe('adventure')
    expect(row.definition?.genre).toStrictEqual({ label: 'Noir', promptBody: 'rain and regret' })
  })

  it.each<[string, StorySettingsSessionPatch, string[]]>([
    ['settings alone', { settings: { suggestionCount: 2 } }, ['stories']],
    ['columns', { columns: { title: 'Renamed' } }, ['status+currentBranchId', 'stories']],
    ['a definition of undefined values', { definition: { mode: undefined } }, ['stories']],
  ])('reads no stored definition for a save of %s', async (_parts, patch, expected) => {
    const { db, runInTransaction } = await seed()
    const reads: string[] = []

    const result = await saveStorySettingsSession(
      'story_1',
      patch,
      { db: watchingSelects(db, (read) => reads.push(read)), runInTransaction },
      99,
    )

    expect(result.status).toBe('ok')
    expect(reads).toEqual(expected)
  })

  it('refuses an unknown definition key by name before any read', async () => {
    const seeded = await seed()
    const before = storedText(seeded)

    await expect(
      saveStorySettingsSession(
        'story_1',
        {
          settings: { suggestionCount: 2 },
          definition: { setting: 'A drowned city.', mood: 'grim' } as Partial<StoryDefinition>,
        },
        { db: failingFromSelect(seeded.db, 1), runInTransaction: seeded.runInTransaction },
        99,
      ),
    ).rejects.toThrow('Unknown story-definition key(s): mood')

    expect(storedText(seeded)).toEqual(before)
  })

  it('refuses a value the schema does not take, writing nothing', async () => {
    const seeded = await seed()
    const before = storedText(seeded)

    await expect(
      saveStorySettingsSession(
        'story_1',
        { settings: { suggestionCount: 2 }, definition: { mode: 'epic' } as never },
        seeded,
        99,
      ),
    ).rejects.toThrow(/mode/)

    expect(storedText(seeded)).toEqual(before)
  })

  it.each<[string, string | null]>([
    ['is missing', null],
    ['has an off-enum mode', JSON.stringify({ ...STORY_DEFINITION, mode: 'epic' })],
    ['has no genre', JSON.stringify({ ...STORY_DEFINITION, genre: undefined })],
    ['is not JSON', 'not json {'],
  ])('refuses the whole save when the stored definition %s', async (_why, text) => {
    const seeded = await seed()
    seeded.sqlite.prepare(`UPDATE stories SET definition = ? WHERE id = 'story_1'`).run(text)
    const before = storedText(seeded)

    const refused = await saveStorySettingsSession(
      'story_1',
      {
        settings: { suggestionCount: 2 },
        columns: { title: 'Renamed' },
        definition: { setting: 'A drowned city.' },
      },
      seeded,
      99,
    )

    expect(refused).toEqual({ status: 'rejected', reason: 'definition unreadable' })
    expect(storedText(seeded)).toEqual(before)

    const settingsOnly = await updateStorySettings('story_1', { suggestionCount: 2 }, seeded, 100)
    expect(settingsOnly).toMatchObject({ status: 'ok', settings: { suggestionCount: 2 } })
    expect(storedText(seeded).definition).toBe(text)
  })

  it('refuses a definition patch on a draft story, settings and all', async () => {
    const seeded = await seed()
    await seeded.db.update(stories).set({ status: 'draft' }).where(eq(stories.id, 'story_1'))
    const before = storedText(seeded)

    const result = await saveStorySettingsSession(
      'story_1',
      { settings: { suggestionCount: 2 }, definition: { mode: 'creative' } },
      seeded,
      99,
    )

    expect(result).toEqual({ status: 'rejected', reason: 'draft story' })
    expect(storedText(seeded)).toEqual(before)
  })

  it('throws for a story with no current branch, and for one that is not there', async () => {
    const seeded = await seed()
    await seeded.db.update(stories).set({ currentBranchId: null }).where(eq(stories.id, 'story_1'))
    const before = storedText(seeded)
    const patch = { definition: { mode: 'creative' } } satisfies StorySettingsSessionPatch

    await expect(saveStorySettingsSession('story_1', patch, seeded, 99)).rejects.toThrow(
      'Story has no current branch',
    )
    await expect(saveStorySettingsSession('story_missing', patch, seeded, 99)).rejects.toThrow(
      'Story not found',
    )

    expect(storedText(seeded)).toEqual(before)
  })

  it('refuses a save when a run starts while the stored definition is read', async () => {
    const seeded = await seed()
    const before = storedText(seeded)
    const racingDb = watchingSelects(seeded.db, (read) => {
      if (read === 'definition') startRun(PER_TURN_KIND, 'hard-gate')
    })

    const result = await saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'creative' } },
      { db: racingDb, runInTransaction: seeded.runInTransaction },
      99,
    )

    expect(result).toEqual({ status: 'rejected', reason: 'generation in flight' })
    expect(storedText(seeded)).toEqual(before)
  })

  it('hands the open story the definition beside the settings, in one write', async () => {
    const { db, runInTransaction, settings } = await seed()
    await open(db, settings)
    const publish = vi.spyOn(currentStoryStore, 'set')

    await saveStorySettingsSession(
      'story_1',
      { settings: { suggestionCount: 2 }, definition: { mode: 'creative' } },
      { db, runInTransaction },
      99,
    )

    expect(publish).toHaveBeenCalledTimes(1)
    expect(currentStoryStore.getCurrentStory()).toEqual({
      storyId: 'story_1',
      branchId: 'branch_1',
      definition: CREATIVE_THIRD,
      settings: { ...settings, suggestionCount: 2 },
    })
    expect(storiesStore.getStories().rows[0]?.definition).toEqual(CREATIVE_THIRD)
  })

  it("leaves the open story's definition the same object when the save wrote none", async () => {
    const { db, runInTransaction, settings } = await seed()
    await open(db, settings)
    const before = currentStoryStore.getCurrentStory()?.definition

    await updateStorySettings('story_1', { suggestionCount: 2 }, { db, runInTransaction }, 99)

    expect(currentStoryStore.getCurrentStory()?.settings.suggestionCount).toBe(2)
    expect(currentStoryStore.getCurrentStory()?.definition).toBe(before)
  })

  it('leaves another open story as it is', async () => {
    const { db, runInTransaction, settings } = await seed()
    const other = {
      storyId: 'story_other',
      branchId: 'branch_other',
      definition: STORY_DEFINITION,
      settings,
    }
    currentStoryStore.set(other)

    await saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'creative' } },
      { db, runInTransaction },
      99,
    )

    expect(currentStoryStore.getCurrentStory()).toBe(other)
  })

  it('saves an emptied genre as blank text, and the story opens on it', async () => {
    const { db, runInTransaction } = await seed()
    const blank = { label: '', promptBody: '' }

    const result = await saveStorySettingsSession(
      'story_1',
      { definition: { genre: blank } },
      { db, runInTransaction },
      99,
    )

    expect(result.status).toBe('ok')
    expect(await loadOpenStory('branch_1', { db, runInTransaction })).toEqual({
      status: 'ok',
      storyId: 'story_1',
      branchId: 'branch_1',
    })
    expect(currentStoryStore.getCurrentStory()?.definition).toEqual({
      ...STORY_DEFINITION,
      genre: blank,
    })
  })

  // Unparseable settings throw, but the definition reads on its own, and the next turn would
  // otherwise run on the old one.
  it.each([
    ['lands', (db: Seeded['db']) => db],
    ['fails', (db: Seeded['db']) => failingFromSelect(db, 5, 1)],
  ] as [string, (db: Seeded['db']) => Seeded['db']][])(
    "hands the open story the definition over settings that don't parse, when the re-read %s",
    async (_reread, reading) => {
      const { db, sqlite, runInTransaction, settings } = await seed()
      await open(db, settings)
      const corrupt = JSON.stringify({ ...settings, classifierCadence: 'broken' })
      sqlite.exec(`UPDATE stories SET settings = '${corrupt}' WHERE id = 'story_1'`)

      await expect(
        saveStorySettingsSession(
          'story_1',
          { settings: { suggestionCount: 2 }, definition: { mode: 'creative' } },
          { db: reading(db), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsUnreadableError)

      expect(currentStoryStore.getCurrentStory()?.definition).toEqual(CREATIVE_THIRD)
      expect(currentStoryStore.getCurrentStory()?.settings).toBe(settings)
      expect(storiesStore.getStories().rows[0]?.definition).toEqual(CREATIVE_THIRD)
      expect(storiesStore.getStories().openFailures.story_1).toBe('settings-corrupt')
    },
  )
})

describe('saveStorySettingsSession and the lead', () => {
  const character = (id: string, branchId: string, isLead: 0 | 1): NewEntity => ({
    id,
    branchId,
    kind: 'character',
    name: id,
    status: 'active',
    injectionMode: 'auto',
    isLead,
    createdAt: 1,
    updatedAt: 1,
  })

  /** The seeded story on `definition`, its current branch's `leads` flagged. */
  async function seedCast(definition: StoryDefinition, leads: readonly string[]) {
    const seeded = await seed()
    const { db } = seeded
    await db.update(stories).set({ definition }).where(eq(stories.id, 'story_1'))
    await db
      .insert(branches)
      .values({ id: 'branch_2', storyId: 'story_1', name: 'fork', createdAt: 1 })
    // The fork's rows first, its lead flagged: a read of the wrong branch finds one.
    await db
      .insert(entities)
      .values([
        character('char_kael', 'branch_2', 1),
        ...['char_kael', 'char_mira'].map((id) =>
          character(id, 'branch_1', leads.includes(id) ? 1 : 0),
        ),
      ])
    return seeded
  }

  async function storedDefinition(db: Seeded['db']) {
    const [row] = await db
      .select({ definition: stories.definition })
      .from(stories)
      .where(eq(stories.id, 'story_1'))
    return row?.definition
  }

  async function leadsOf(db: Seeded['db']) {
    const rows = await db
      .select({ id: entities.id })
      .from(entities)
      .where(and(eq(entities.branchId, 'branch_1'), eq(entities.isLead, 1)))
    return rows.map((row) => row.id)
  }

  /** `run`, held once `entered` resolves until `release`. */
  function heldTransaction(run: DbCtx['runInTransaction']) {
    const entered = Promise.withResolvers<void>()
    const gate = Promise.withResolvers<void>()
    return {
      entered: entered.promise,
      release: () => gate.resolve(),
      runInTransaction: async (ops: SqlOp[]) => {
        entered.resolve()
        await gate.promise
        await run(ops)
      },
    }
  }

  describe('a change that makes the story need one', () => {
    it.each<[string, Partial<StoryDefinition>, string[]]>([
      ['adventure, with no lead on the branch', { mode: 'adventure' }, []],
      ['first person, with no lead on the branch', { narration: 'first' }, []],
      ['adventure, with two flagged characters', { mode: 'adventure' }, ['char_kael', 'char_mira']],
    ])('is refused whole: %s', async (_change, definition, leads) => {
      vi.spyOn(logger, 'error').mockImplementation(() => {})
      const seeded = await seedCast(CREATIVE_THIRD, leads)
      const before = storedText(seeded)

      const result = await saveStorySettingsSession(
        'story_1',
        { settings: { suggestionCount: 2 }, columns: { title: 'Renamed' }, definition },
        seeded,
        99,
      )

      expect(result).toEqual({ status: 'rejected', reason: 'needs lead' })
      expect(storedText(seeded)).toEqual(before)
    })

    it('saves with a lead on the branch', async () => {
      const seeded = await seedCast(CREATIVE_THIRD, ['char_kael'])

      const result = await saveStorySettingsSession(
        'story_1',
        { definition: { mode: 'adventure' } },
        seeded,
        99,
      )

      expect(result.status).toBe('ok')
      expect((await storedDefinition(seeded.db))?.mode).toBe('adventure')
    })
  })

  // principles.md → Composer mode: a branch without the lead it needs refuses its next turn instead.
  it.each<[string, StorySettingsSessionPatch, Partial<StoryDefinition>]>([
    ['settings alone', { settings: { suggestionCount: 2 } }, {}],
    [
      'a genre',
      { definition: { genre: { label: 'Noir', promptBody: 'rain and regret' } } },
      { genre: { label: 'Noir', promptBody: 'rain and regret' } },
    ],
    ['second person for first', { definition: { narration: 'second' } }, { narration: 'second' }],
  ])('saves %s on a story that already needed the lead it lacks', async (_what, patch, written) => {
    const stored: StoryDefinition = { ...STORY_DEFINITION, narration: 'first' }
    const seeded = await seedCast(stored, [])

    const result = await saveStorySettingsSession('story_1', patch, seeded, 99)

    expect(result.status).toBe('ok')
    expect(storedText(seeded).updated_at).toBe(99)
    expect(await storedDefinition(seeded.db)).toEqual({ ...stored, ...written })
  })

  // The settings save runs while the definition save waits, so that one holds no turn among the
  // story's saves as it does: the lead's lock always comes first.
  it('waits for the lead lock before it reads, and a settings-only save does not', async () => {
    const { db, runInTransaction } = await seedCast(CREATIVE_THIRD, ['char_kael'])
    const lock = Promise.withResolvers<void>()
    // The lock outlives the test: a failed assertion below would leave every later case waiting on it.
    onTestFinished(() => lock.resolve())
    const holding = withBranchLeadLock('branch_1', () => lock.promise)
    const reads: string[] = []
    const saving = saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'adventure' } },
      { db: watchingSelects(db, (read) => reads.push(read)), runInTransaction },
      99,
    )
    await pause()

    const settings = await updateStorySettings(
      'story_1',
      { suggestionCount: 2 },
      { db, runInTransaction },
      98,
    )
    expect(settings.status).toBe('ok')
    expect(reads).toEqual(['status+currentBranchId'])
    expect((await storedDefinition(db))?.mode).toBe('creative')

    lock.resolve()
    await holding
    expect((await saving).status).toBe('ok')
    // The two `id` reads are a changed mode's: whether the story has a turn, and its branches.
    expect(reads).toEqual([
      'status+currentBranchId',
      'definition',
      'id',
      'whole row',
      'id',
      'stories',
    ])
  })

  it('refuses behind an unset that clears the lead first', async () => {
    const { db, runInTransaction } = await seedCast(CREATIVE_THIRD, ['char_kael'])
    const tx = heldTransaction(runInTransaction)

    const unsetting = unsetBranchLead('branch_1', { db, runInTransaction: tx.runInTransaction })
    const saving = saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'adventure' } },
      { db, runInTransaction },
      99,
    )
    await tx.entered
    // Time enough for the save to read the lead still flagged, and write, were it let.
    await pause()
    tx.release()

    expect(await unsetting).toEqual({ status: 'ok' })
    expect(await saving).toEqual({ status: 'rejected', reason: 'needs lead' })
    expect(await leadsOf(db)).toEqual([])
    expect((await storedDefinition(db))?.mode).toBe('creative')
  })

  it('has an unset behind it refuse, by the definition it wrote', async () => {
    const { db, runInTransaction } = await seedCast(CREATIVE_THIRD, ['char_kael'])
    const tx = heldTransaction(runInTransaction)

    const saving = saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'adventure' } },
      { db, runInTransaction: tx.runInTransaction },
      99,
    )
    await tx.entered
    const unsetting = unsetBranchLead('branch_1', { db, runInTransaction })
    // Time enough for the unset to read the old definition, and write, were it let.
    await pause()
    tx.release()

    expect((await saving).status).toBe('ok')
    expect(await unsetting).toEqual({ status: 'rejected', code: 'needs-lead' })
    expect(await leadsOf(db)).toEqual(['char_kael'])
    expect((await storedDefinition(db))?.mode).toBe('adventure')
  })

  it('holds the lock until the open story has what it read back', async () => {
    const { db, runInTransaction, settings } = await seed()
    await open(db, settings)
    const reread = Promise.withResolvers<void>()
    const saving = saveStorySettingsSession(
      'story_1',
      { definition: { setting: 'A drowned city.' } },
      { db: rereadAfter(db, () => reread.promise), runInTransaction },
      99,
    )
    await pause()
    const next = withBranchLeadLock(
      'branch_1',
      async () => currentStoryStore.getCurrentStory()?.definition.setting,
    )
    await pause()
    reread.resolve()

    expect(await next).toBe('A drowned city.')
    expect((await saving).status).toBe('ok')
  })

  it('lays its changes over those of the definition save before it', async () => {
    const { db, runInTransaction, settings } = await seed()
    await open(db, settings)
    const grim = { label: 'Grim', promptBody: 'grim' }

    // No read after the second's write works, so what it hands over is its own merge.
    const [first, second] = await Promise.allSettled([
      saveStorySettingsSession(
        'story_1',
        { definition: { setting: 'A drowned city.' } },
        { db, runInTransaction },
        99,
      ),
      saveStorySettingsSession(
        'story_1',
        { definition: { tone: grim } },
        { db: failingFromSelect(db, 3), runInTransaction },
        100,
      ),
    ])

    expect(first).toMatchObject({ status: 'fulfilled', value: { status: 'ok' } })
    expect(second).toMatchObject({
      status: 'rejected',
      reason: expect.any(StorySettingsStaleStoreError),
    })
    const both = { ...STORY_DEFINITION, setting: 'A drowned city.', tone: grim }
    expect(currentStoryStore.getCurrentStory()?.definition).toEqual(both)
    expect(storiesStore.getStories().rows[0]?.definition).toEqual(both)
  })

  it('refuses for a run reserved while it waits for the lock', async () => {
    const seeded = await seedCast(CREATIVE_THIRD, ['char_kael'])
    const before = storedText(seeded)
    const lock = Promise.withResolvers<void>()
    const holding = withBranchLeadLock('branch_1', () => lock.promise)
    const saving = saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'adventure' } },
      seeded,
      99,
    )
    await pause()

    startRun(PER_TURN_KIND, 'hard-gate')
    lock.resolve()
    await holding

    expect(await saving).toEqual({ status: 'rejected', reason: 'generation in flight' })
    expect(storedText(seeded)).toEqual(before)
  })

  it('makes a run reserving right after its gate check wait, and find the new definition', async () => {
    const { db, runInTransaction, settings } = await seedCast(CREATIVE_THIRD, ['char_kael'])
    await open(db, settings, CREATIVE_THIRD)
    const race = reserveRunAfterGateCheck(1, () => startRun(PER_TURN_KIND, 'hard-gate'))
    try {
      const saving = saveStorySettingsSession(
        'story_1',
        { definition: { mode: 'adventure' } },
        { db, runInTransaction },
        99,
      )
      await race.settled
      // Read as the run's wait ends, where its pre-flight reads the open story.
      expect(currentStoryStore.getCurrentStory()?.definition.mode).toBe('adventure')
      expect(race.checks()).toBe(1)
      expect((await saving).status).toBe('ok')
    } finally {
      race.restore()
    }
  })

  // Not a logged change, so nothing it writes can make a redo inexact, on any branch.
  it("leaves the redo of the current branch and of the story's other one", async () => {
    const seeded = await seedCast(CREATIVE_THIRD, ['char_kael'])
    const current = __redoGroupForTest('branch_1')
    const sibling = __redoGroupForTest('branch_2')
    undoRedoStore.pushRedoGroup(current)
    undoRedoStore.pushRedoGroup(sibling)

    const result = await saveStorySettingsSession(
      'story_1',
      { definition: { narration: 'first', mode: 'creative' } },
      seeded,
      99,
    )

    expect(result.status).toBe('ok')
    expect(undoRedoStore.peekRedoGroup('branch_1')).toBe(current)
    expect(undoRedoStore.peekRedoGroup('branch_2')).toBe(sibling)
  })
})

// story-settings.md → Orthogonal axes: the mode is set once the story has its first turn.
describe('saveStorySettingsSession and the mode', () => {
  /** The seeded story, in adventure, with a fork and one entry on it. */
  async function seedEntry(kind: 'user_action' | 'ai_reply' | 'opening' | 'system') {
    const seeded = await seed()
    await seeded.db
      .insert(branches)
      .values({ id: 'branch_2', storyId: 'story_1', name: 'fork', createdAt: 1 })
    await seeded.db.insert(storyEntries).values({
      id: 'entry_1',
      branchId: 'branch_2',
      position: 1,
      kind,
      content: 'The tide goes out.',
      metadata: { sceneEntities: [], currentLocationId: null, worldTime: 0 },
      createdAt: 1,
    })
    return seeded
  }

  it.each(['user_action', 'ai_reply'] as const)(
    'refuses a changed mode whole once any branch has a turn: %s',
    async (kind) => {
      const seeded = await seedEntry(kind)
      const before = storedText(seeded)
      const redo = __redoGroupForTest('branch_1')
      undoRedoStore.pushRedoGroup(redo)

      const result = await saveStorySettingsSession(
        'story_1',
        {
          settings: { suggestionCount: 2 },
          columns: { title: 'Renamed' },
          definition: { mode: 'creative', narration: 'first' },
        },
        seeded,
        99,
      )

      expect(result).toEqual({ status: 'rejected', reason: 'mode locked' })
      expect(storedText(seeded)).toEqual(before)
      expect(undoRedoStore.peekRedoGroup('branch_1')).toBe(redo)
    },
  )

  it.each(['opening', 'system'] as const)('changes it over no more than: %s', async (kind) => {
    const seeded = await seedEntry(kind)

    const result = await saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'creative' } },
      seeded,
      99,
    )

    expect(result.status).toBe('ok')
    expect(JSON.parse(storedText(seeded).definition ?? '')).toEqual(CREATIVE_THIRD)
  })

  it('takes the stored mode beside another change, turns or not', async () => {
    const seeded = await seedEntry('ai_reply')

    const result = await saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'adventure', setting: 'A drowned keep.' } },
      seeded,
      99,
    )

    expect(result.status).toBe('ok')
    expect(JSON.parse(storedText(seeded).definition ?? '')).toEqual({
      ...STORY_DEFINITION,
      setting: 'A drowned keep.',
    })
  })

  // An undone turn is no turn, so the mode can change; its redo would bring it back in the other.
  it("drops every branch's redo with a changed mode, and another story's never", async () => {
    const seeded = await seedEntry('opening')
    for (const branchId of ['branch_1', 'branch_2', 'branch_elsewhere'])
      undoRedoStore.pushRedoGroup(__redoGroupForTest(branchId))

    const result = await saveStorySettingsSession(
      'story_1',
      { definition: { mode: 'creative' } },
      seeded,
      99,
    )

    expect(result.status).toBe('ok')
    expect(undoRedoStore.__branches()).toEqual(['branch_elsewhere'])
  })

  it('keeps the redo when the write fails', async () => {
    const { db } = await seedEntry('opening')
    undoRedoStore.pushRedoGroup(__redoGroupForTest('branch_1'))

    await expect(
      saveStorySettingsSession(
        'story_1',
        { definition: { mode: 'creative' } },
        { db, runInTransaction: () => Promise.reject(new Error('disk full')) },
        99,
      ),
    ).rejects.toThrow('disk full')

    expect(undoRedoStore.hasRedo('branch_1')).toBe(true)
  })
})

// The embedder's own writers check what a save doesn't: that a provider is still stored, say.
// The patch's type refuses these keys too, so the cases cast past it.
describe("the embedder's own settings keys", () => {
  const EMBEDDER_PATCHES: [string, Partial<StorySettings>][] = [
    ['embeddingBackend', { embeddingBackend: 'provider' }],
    ['embedding_model_id', { embedding_model_id: 'embed-b' }],
    ['embedding_provider_id', { embedding_provider_id: 'prov-1' }],
    ['effectiveDim', { effectiveDim: 256 }],
    ['embedding_swap_target', { embedding_swap_target: 'embed-b' }],
    ['embedding_swap_backend', { embedding_swap_backend: 'provider' }],
    ['embedding_swap_provider_id', { embedding_swap_provider_id: 'prov-1' }],
    ['embedding_swap_source_dim', { embedding_swap_source_dim: 384 }],
    ['embedding_swap_target_dim', { embedding_swap_target_dim: 768 }],
  ]

  it.each(EMBEDDER_PATCHES)('refuses %s from either entry, writing nothing', async (key, set) => {
    const patch = set as StorySettingsPatch
    const seeded = await seed()
    const before = storedText(seeded)
    const named = `Story-settings key(s) only the embedder writes: ${key}`

    await expect(
      updateStorySettings('story_1', { suggestionCount: 2, ...patch }, seeded, 99),
    ).rejects.toThrow(named)
    await expect(
      saveStorySettingsSession(
        'story_1',
        { settings: patch, columns: { title: 'Renamed' }, definition: { mode: 'creative' } },
        seeded,
        99,
      ),
    ).rejects.toThrow(named)

    expect(storedText(seeded)).toEqual(before)
  })

  it('names every one of them in one error, and no other key', async () => {
    const seeded = await seed()

    await expect(
      updateStorySettings(
        'story_1',
        {
          embedding_model_id: 'embed-b',
          suggestionCount: 2,
          effectiveDim: 256,
        } as Partial<StorySettings> as StorySettingsPatch,
        seeded,
        99,
      ),
    ).rejects.toThrow(
      'Story-settings key(s) only the embedder writes: embedding_model_id, effectiveDim',
    )
  })

  it('still saves the declined upgrade', async () => {
    const seeded = await seed()

    const result = await updateStorySettings(
      'story_1',
      { embedding_upgrade_declined: 'embed-b' },
      seeded,
      99,
    )

    expect(result).toMatchObject({
      status: 'ok',
      settings: { embedding_upgrade_declined: 'embed-b' },
    })
  })
})

// Select counts: with columns, the status read is 1st, the store's re-read 2nd, the row read 3rd.
// A definition save also reads the stored one before writing, so the last two move one later, and
// two more where it changes the mode: the turns and the branches.
describe('saveStorySettingsSession when the store cannot be re-read', () => {
  type TestDb = Awaited<ReturnType<typeof seed>>['db']

  const rowOf = (id: string) => storiesStore.getStories().rows.find((row) => row.id === id)

  async function seedBesideAnother() {
    const seeded = await seed()
    await seeded.db.insert(stories).values({
      id: 'story_2',
      title: 'Bram',
      status: 'active',
      settings: seeded.settings,
      createdAt: 1,
      updatedAt: 1,
    })
    return seeded
  }

  /** What the save can write, as the database holds it. */
  async function onDisk(db: TestDb) {
    const [stored] = await db
      .select({
        title: stories.title,
        description: stories.description,
        tags: stories.tags,
        accentColor: stories.accentColor,
        status: stories.status,
        favorite: stories.favorite,
        updatedAt: stories.updatedAt,
        settings: stories.settings,
      })
      .from(stories)
      .where(eq(stories.id, 'story_1'))
    return stored
  }

  describe.each([
    ['that read alone', 1],
    ['every read after it too', Infinity],
  ])('failing %s', (_reads, failing) => {
    it('hands the row every column and setting written, and the open story the settings', async () => {
      const { db, runInTransaction, settings } = await seedBesideAnother()
      await open(db, settings)
      const other = rowOf('story_2')
      expect(other).toBeDefined()

      await expect(
        saveStorySettingsSession(
          'story_1',
          {
            settings: { suggestionCount: 2 },
            columns: {
              title: '  Renamed  ',
              description: 'A blurb',
              tags: [' noir ', 'heist'],
              accentColor: '#abc',
              status: 'archived',
              favorite: true,
            },
          },
          { db: failingFromSelect(db, 2, failing), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

      const saved = { ...settings, suggestionCount: 2 }
      expect(rowOf('story_1')).toMatchObject({
        title: 'Renamed',
        description: 'A blurb',
        tags: ['noir', 'heist'],
        accentColor: '#abc',
        status: 'archived',
        favorite: 1,
        updatedAt: 99,
        settings: saved,
      })
      expect(rowOf('story_1')).toMatchObject(await onDisk(db))
      expect(rowOf('story_2')).toBe(other)
      expect(currentStoryStore.getCurrentStory()).toEqual({
        storyId: 'story_1',
        branchId: 'branch_1',
        definition: STORY_DEFINITION,
        settings: saved,
      })
    })

    it('hands over values that clear a column as the database stores them', async () => {
      const { db, runInTransaction, settings } = await seedBesideAnother()
      await db
        .update(stories)
        .set({ description: 'A courier.', tags: ['moody'], accentColor: '#abc', favorite: 1 })
        .where(eq(stories.id, 'story_1'))
      await open(db, settings)
      expect(rowOf('story_1')).toMatchObject({ tags: ['moody'], favorite: 1 })

      await expect(
        saveStorySettingsSession(
          'story_1',
          {
            columns: {
              description: null,
              tags: [],
              accentColor: null,
              status: 'archived',
              favorite: false,
            },
          },
          { db: failingFromSelect(db, 2, failing), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

      expect(rowOf('story_1')).toMatchObject({
        title: 'Aria',
        description: null,
        tags: [],
        accentColor: null,
        status: 'archived',
        favorite: 0,
        settings,
      })
      expect(rowOf('story_1')).toMatchObject(await onDisk(db))
    })

    it('hands over every part of a save: the row equals the stored one', async () => {
      const { db, runInTransaction, settings } = await seed()
      await open(db, settings)
      // Each part must change what the seed stores, or the row can't show it was left out.
      const everyPart = {
        settings: { suggestionCount: 2 },
        columns: { title: 'Renamed' },
        definition: { mode: 'creative' },
      } satisfies Required<StorySettingsSessionPatch>

      await expect(
        saveStorySettingsSession(
          'story_1',
          everyPart,
          { db: failingFromSelect(db, 5, failing), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

      const [stored] = await db.select().from(stories).where(eq(stories.id, 'story_1'))
      expect(rowOf('story_1')).toEqual(stored)
    })

    it('hands the row and the open story the definition whole', async () => {
      const { db, runInTransaction, settings } = await seed()
      await open(db, settings)

      await expect(
        saveStorySettingsSession(
          'story_1',
          { definition: { mode: 'creative', setting: 'A drowned city.' } },
          { db: failingFromSelect(db, 5, failing), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

      const saved = { ...CREATIVE_THIRD, setting: 'A drowned city.' }
      expect(rowOf('story_1')).toMatchObject({ settings, updatedAt: 99 })
      expect(rowOf('story_1')?.definition).toEqual(saved)
      expect(currentStoryStore.getCurrentStory()).toEqual({
        storyId: 'story_1',
        branchId: 'branch_1',
        definition: saved,
        settings,
      })
    })

    it('leaves both definitions the same objects when the save wrote none', async () => {
      const { db, runInTransaction, settings } = await seed()
      await open(db, settings)
      const row = rowOf('story_1')?.definition
      const openStory = currentStoryStore.getCurrentStory()?.definition
      expect(row).toBeDefined()

      await expect(
        updateStorySettings(
          'story_1',
          { suggestionCount: 2 },
          { db: failingFromSelect(db, 1, failing), runInTransaction },
          99,
        ),
      ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

      expect(rowOf('story_1')?.definition).toBe(row)
      expect(currentStoryStore.getCurrentStory()?.definition).toBe(openStory)
    })
  })

  it('hands the row the settings as stored, and the open story as parsed', async () => {
    const { db, sqlite, runInTransaction, settings } = await seed()
    await open(db, settings)
    sqlite.exec(
      `UPDATE stories SET settings = json_set(json_remove(settings, '$.suggestionCount'), '$.unknown_key', 'kept') WHERE id = 'story_1'`,
    )

    await expect(
      saveStorySettingsSession(
        'story_1',
        { columns: { title: 'Renamed' } },
        { db: failingFromSelect(db, 2, 1), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

    const { suggestionCount: _absent, ...kept } = settings
    expect(rowOf('story_1')?.settings).toStrictEqual({ ...kept, unknown_key: 'kept' })
    expect(currentStoryStore.getCurrentStory()?.settings).toStrictEqual({
      ...settings,
      suggestionCount: 3,
    })
  })

  it('hands the row the definition as stored, and the open story as parsed', async () => {
    const { db, sqlite, runInTransaction, settings } = await seed()
    await open(db, settings)
    sqlite.exec(
      `UPDATE stories SET definition = json_set(definition, '$.unknown_key', 'kept') WHERE id = 'story_1'`,
    )

    await expect(
      saveStorySettingsSession(
        'story_1',
        { definition: { mode: 'creative' } },
        { db: failingFromSelect(db, 5, 1), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

    expect(rowOf('story_1')?.definition).toStrictEqual({ ...CREATIVE_THIRD, unknown_key: 'kept' })
    expect(currentStoryStore.getCurrentStory()?.definition).toStrictEqual(CREATIVE_THIRD)
  })

  it('hands a row with no settings the columns alone', async () => {
    const { db, sqlite, runInTransaction } = await seedBesideAnother()
    sqlite.exec(`UPDATE stories SET settings = NULL WHERE id = 'story_1'`)
    await rehydrateStories(db)

    await expect(
      saveStorySettingsSession(
        'story_1',
        { columns: { title: 'Renamed' } },
        { db: failingFromSelect(db, 2), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

    expect(rowOf('story_1')).toMatchObject({ title: 'Renamed', settings: null })
  })

  it("leaves the row's updatedAt alone when an empty patch wrote nothing", async () => {
    const { db, runInTransaction, settings } = await seed()
    await open(db, settings)

    await expect(
      updateStorySettings('story_1', {}, { db: failingFromSelect(db, 1), runInTransaction }, 99),
    ).rejects.toBeInstanceOf(StorySettingsStaleStoreError)

    expect(rowOf('story_1')?.updatedAt).toBe(1)
  })

  it('lays nothing over a re-read that landed, though its settings no longer parse', async () => {
    const { db, sqlite, runInTransaction, settings } = await seed()
    await open(db, settings)
    const corrupt = JSON.stringify({ ...settings, classifierCadence: 'broken' })
    sqlite.exec(`UPDATE stories SET settings = '${corrupt}' WHERE id = 'story_1'`)
    // The library's star takes no turn with the saves.
    const unstar = () => setStoryFavorite('story_1', false, { db, runInTransaction })

    await expect(
      saveStorySettingsSession(
        'story_1',
        { columns: { favorite: true } },
        { db: rereadAfter(db, unstar), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsUnreadableError)

    expect(rowOf('story_1')?.favorite).toBe(0)
  })

  it('hands the row settings that no longer parse, with the columns, and the open story nothing', async () => {
    const { db, sqlite, runInTransaction, settings } = await seedBesideAnother()
    await open(db, settings)
    const other = rowOf('story_2')
    const openStory = currentStoryStore.getCurrentStory()
    const corrupt = JSON.stringify({ ...settings, classifierCadence: 'broken' })
    sqlite.exec(`UPDATE stories SET settings = '${corrupt}' WHERE id = 'story_1'`)

    await expect(
      saveStorySettingsSession(
        'story_1',
        { columns: { title: 'Renamed', favorite: true } },
        { db: failingFromSelect(db, 2, 1), runInTransaction },
        99,
      ),
    ).rejects.toBeInstanceOf(StorySettingsUnreadableError)

    const row = rowOf('story_1')
    expect(row).toMatchObject({ title: 'Renamed', favorite: 1, updatedAt: 99 })
    expect(row?.settings).toMatchObject({ classifierCadence: 'broken' })
    expect(storySettingsSchema.safeParse(row?.settings).success).toBe(false)
    expect(rowOf('story_2')).toBe(other)
    expect(currentStoryStore.getCurrentStory()).toBe(openStory)
    expect(storiesStore.getStories().openFailures.story_1).toBe('settings-corrupt')
  })
})
