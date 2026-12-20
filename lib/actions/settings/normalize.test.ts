import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  DEFAULT_NARRATIVE_PROFILE_ID,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import { normalizeAppSettingsRow } from './normalize'

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

beforeEach(async () => {
  ;({ db, runInTransaction } = await createTestDb())
})

const readRow = async () => {
  const rows = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return rows[0]
}

describe('normalizeAppSettingsRow', () => {
  it('materializes schema-added defaults missing from a stored column', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      // Pre-showJumpToBottom row shape.
      appearance: {} as never,
    })
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res).toEqual({ status: 'normalized', columns: ['appearance'] })
    expect((await readRow())?.appearance).toEqual(APP_SETTINGS_DEFAULTS.appearance)
    expect((await readRow())?.appearance.showJumpToBottom).toBe(true)
  })

  it('stamps updated_at when it writes, and leaves it on a noop', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      appearance: {} as never,
      updatedAt: 5,
    })
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    onTestFinished(() => {
      vi.restoreAllMocks()
    })

    await normalizeAppSettingsRow({ db, runInTransaction })
    expect((await readRow())?.updatedAt).toBe(1_800_000_000_000)

    vi.spyOn(Date, 'now').mockReturnValue(1_900_000_000_000)
    expect(await normalizeAppSettingsRow({ db, runInTransaction })).toEqual({ status: 'noop' })
    expect((await readRow())?.updatedAt).toBe(1_800_000_000_000)
  })

  it('adds missing defaults add-only — unknown keys and stored values survive', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      // Missing themeId/readerFontScale/density; carries a user value and an
      // unknown key from a newer build.
      appearance: { showJumpToBottom: false, unknownKey: 1 } as never,
    })
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res.status).toBe('normalized')
    expect((await readRow())?.appearance).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      showJumpToBottom: false,
      unknownKey: 1,
    })
  })

  it('is a noop when a column only carries an unknown key (nothing to add)', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      appearance: { ...APP_SETTINGS_DEFAULTS.appearance, unknownKey: 1 } as never,
    })
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res).toEqual({ status: 'noop' })
    expect((await readRow())?.appearance).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      unknownKey: 1,
    })
  })

  it('is a noop on an already-canonical row', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
    })
    await normalizeAppSettingsRow({ db, runInTransaction })
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res).toEqual({ status: 'noop' })
  })

  it('leaves a corrupt row untouched', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      providers: 'not-an-array' as never,
    })
    const before = await readRow()
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res).toEqual({ status: 'skipped-corrupt' })
    expect(await readRow()).toEqual(before)
  })

  it('skips a bad diagnostics column while still normalizing config columns', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      appearance: {} as never,
      diagnostics: { enabled: 'garbage' } as never,
    })
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res).toEqual({ status: 'normalized', columns: ['appearance'] })
    // Bad diagnostics stays inspectable, not clobbered with defaults.
    expect((await readRow())?.diagnostics).toEqual({ enabled: 'garbage' })
  })

  it('returns no-row when the singleton is absent', async () => {
    expect(await normalizeAppSettingsRow({ db, runInTransaction })).toEqual({ status: 'no-row' })
  })

  it('never materializes defaultStorySettings — absent keys keep tracking defaults', async () => {
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
    })
    await normalizeAppSettingsRow({ db, runInTransaction })
    expect((await readRow())?.defaultStorySettings).toEqual(
      APP_SETTINGS_DEFAULTS.defaultStorySettings,
    )
  })

  // The three provider fields carry no default, so a stored provider gains nothing at boot.
  it('adds nothing to a provider stored without customHeaders, embedBatchTokenLimit or capabilityOverrides', async () => {
    const provider = {
      id: 'p1',
      type: 'openai-compatible' as const,
      displayName: 'Local',
      apiKey: 'sk-x',
      endpoint: 'http://localhost:1234/v1',
      favoriteModelIds: [],
    }
    await db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      providers: [provider],
    })
    const res = await normalizeAppSettingsRow({ db, runInTransaction })
    expect(res.status === 'normalized' ? res.columns : []).not.toContain('providers')
    expect((await readRow())?.providers).toStrictEqual([provider])
  })

  describe('the narrative profile', () => {
    const UNSET_NARRATIVE = {
      id: DEFAULT_NARRATIVE_PROFILE_ID,
      kind: 'narrative',
      name: 'Narrative',
    }

    it('appends the unset narrative profile to a row that holds none', async () => {
      await db.insert(appSettings).values({
        id: APP_SETTINGS_SINGLETON_ID,
        ...APP_SETTINGS_DEFAULTS,
        profiles: [],
      })
      expect(await normalizeAppSettingsRow({ db, runInTransaction })).toEqual({
        status: 'normalized',
        columns: ['profiles'],
      })
      expect((await readRow())?.profiles).toStrictEqual([UNSET_NARRATIVE])
    })

    it('appends it after the agent profiles a row holds, keeping them as stored', async () => {
      const agent = { id: 'prof-agent', kind: 'agent', name: 'Fast tasks', unknownKey: 1 }
      await db.insert(appSettings).values({
        id: APP_SETTINGS_SINGLETON_ID,
        ...APP_SETTINGS_DEFAULTS,
        profiles: [agent] as never,
      })
      expect(await normalizeAppSettingsRow({ db, runInTransaction })).toEqual({
        status: 'normalized',
        columns: ['profiles'],
      })
      expect((await readRow())?.profiles).toStrictEqual([agent, UNSET_NARRATIVE])
    })

    it('keeps the profiles of a row that holds a narrative profile', async () => {
      const profiles = [
        {
          id: 'prof-mine',
          kind: 'narrative' as const,
          name: 'Mine',
          modelRef: { providerId: 'p1', modelId: 'm1' },
        },
        { id: 'prof-agent', kind: 'agent' as const, name: 'Fast tasks' },
      ]
      await db.insert(appSettings).values({
        id: APP_SETTINGS_SINGLETON_ID,
        ...APP_SETTINGS_DEFAULTS,
        profiles,
      })
      expect(await normalizeAppSettingsRow({ db, runInTransaction })).toEqual({ status: 'noop' })
      expect((await readRow())?.profiles).toStrictEqual(profiles)
    })

    it('writes nothing into a row the schema rejects, though it holds no narrative profile', async () => {
      await db.insert(appSettings).values({
        id: APP_SETTINGS_SINGLETON_ID,
        ...APP_SETTINGS_DEFAULTS,
        profiles: [],
        providers: 'not-an-array' as never,
      })
      const before = await readRow()
      expect(await normalizeAppSettingsRow({ db, runInTransaction })).toEqual({
        status: 'skipped-corrupt',
      })
      expect(await readRow()).toEqual(before)
    })
  })
})
