import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  setAccentOverride,
  setAppearanceDensity,
  setAppearanceThemeId,
  setReaderFontScale,
  setReaderRailCollapsed,
  setShowJumpToBottom,
} from './appearance'

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

beforeEach(async () => {
  ;({ db, sqlite, runInTransaction } = await createTestDb())
  await db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  await rehydrateAppSettings(db)
})
afterEach(() => {
  resetAllStores()
})

async function readAppearance() {
  const rows = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return rows[0]?.appearance
}

const storedRailCollapsed = () => appSettingsStore.getAppSettings().appearance.readerRailCollapsed
const storedAppearance = () => appSettingsStore.getAppSettings().appearance

describe('setAppearanceThemeId', () => {
  it('persists the id, preserves sibling appearance keys, and rehydrates the store', async () => {
    await setAppearanceThemeId('tokyo-night', { db, runInTransaction })
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    expect(rows[0]?.appearance).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      themeId: 'tokyo-night',
    })
    expect(appSettingsStore.getAppSettings().appearance.themeId).toBe('tokyo-night')
  })

  it('merges off the DB row, not a stale store cache', async () => {
    // Mutate a sibling appearance key directly in the DB without rehydrating —
    // the store is now stale. A store-based read-modify-write would revert it.
    const staleFree = { ...APP_SETTINGS_DEFAULTS.appearance, showJumpToBottom: false }
    await db
      .update(appSettings)
      .set({ appearance: staleFree })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))

    await setAppearanceThemeId('tokyo-night', { db, runInTransaction })

    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    expect(rows[0]?.appearance).toEqual({ ...staleFree, themeId: 'tokyo-night' })
  })

  it('keeps a stored accent override', async () => {
    await setAccentOverride('#16a34a', { db, runInTransaction })

    await setAppearanceThemeId('parchment', { db, runInTransaction })

    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      themeId: 'parchment',
      accentOverride: '#16a34a',
    })
    expect(storedAppearance()).toMatchObject({ themeId: 'parchment', accentOverride: '#16a34a' })
  })
})

describe('setReaderRailCollapsed', () => {
  it('starts open on a first-launch row', () => {
    expect(storedRailCollapsed()).toBe(false)
  })

  it('persists either value, preserves sibling appearance keys, and rehydrates the store', async () => {
    await setReaderRailCollapsed(true, { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      readerRailCollapsed: true,
    })
    expect(storedRailCollapsed()).toBe(true)

    await setReaderRailCollapsed(false, { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      readerRailCollapsed: false,
    })
    expect(storedRailCollapsed()).toBe(false)
  })

  it('merges off the DB row, not a stale store cache', async () => {
    const stale = { ...APP_SETTINGS_DEFAULTS.appearance, themeId: 'tokyo-night' }
    await db
      .update(appSettings)
      .set({ appearance: stale })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))

    await setReaderRailCollapsed(true, { db, runInTransaction })

    expect(await readAppearance()).toEqual({ ...stale, readerRailCollapsed: true })
  })

  it('reads a row written before the key existed as open, and adds the key on write', async () => {
    await setReaderRailCollapsed(true, { db, runInTransaction })
    const { readerRailCollapsed: _absent, ...legacy } = APP_SETTINGS_DEFAULTS.appearance
    await db
      .update(appSettings)
      .set({ appearance: legacy as never })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    await rehydrateAppSettings(db)
    expect(storedRailCollapsed()).toBe(false)

    await setReaderRailCollapsed(true, { db, runInTransaction })
    expect(await readAppearance()).toEqual({ ...legacy, readerRailCollapsed: true })
  })

  it('propagates a failed write and leaves the store untouched', async () => {
    const failingTransaction = async (): Promise<void> => {
      throw new Error('disk full')
    }

    await expect(
      setReaderRailCollapsed(true, { db, runInTransaction: failingTransaction }),
    ).rejects.toThrow('disk full')

    expect(storedRailCollapsed()).toBe(false)
    expect((await readAppearance())?.readerRailCollapsed).toBe(false)
  })
})

describe('setAppearanceDensity', () => {
  it('persists each density, preserves sibling appearance keys, and rehydrates the store', async () => {
    await setAppearanceDensity('comfortable', { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      density: 'comfortable',
    })
    expect(storedAppearance().density).toBe('comfortable')

    await setAppearanceDensity('compact', { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      density: 'compact',
    })
    expect(storedAppearance().density).toBe('compact')
  })
})

describe('setReaderFontScale', () => {
  it('persists each step, preserves sibling appearance keys, and rehydrates the store', async () => {
    await setReaderFontScale('lg', { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      readerFontScale: 'lg',
    })
    expect(storedAppearance().readerFontScale).toBe('lg')

    await setReaderFontScale('sm', { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      readerFontScale: 'sm',
    })
    expect(storedAppearance().readerFontScale).toBe('sm')
  })
})

describe('setShowJumpToBottom', () => {
  it('persists either value, preserves sibling appearance keys, and rehydrates the store', async () => {
    await setShowJumpToBottom(false, { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      showJumpToBottom: false,
    })
    expect(storedAppearance().showJumpToBottom).toBe(false)

    await setShowJumpToBottom(true, { db, runInTransaction })
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      showJumpToBottom: true,
    })
    expect(storedAppearance().showJumpToBottom).toBe(true)
  })
})

describe('setAccentOverride', () => {
  it('stores lowercase #rrggbb, preserves sibling appearance keys, and rehydrates the store', async () => {
    await setAccentOverride('#16A34A', { db, runInTransaction })

    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      accentOverride: '#16a34a',
    })
    expect(storedAppearance().accentOverride).toBe('#16a34a')
  })

  it('expands #RGB to #rrggbb', async () => {
    await setAccentOverride('#ABC', { db, runInTransaction })

    expect((await readAppearance())?.accentOverride).toBe('#aabbcc')
    expect(storedAppearance().accentOverride).toBe('#aabbcc')
  })

  it('clears by removing the key, never by storing null', async () => {
    await setAccentOverride('#16a34a', { db, runInTransaction })
    await setAccentOverride(null, { db, runInTransaction })

    const stored = await readAppearance()
    expect(Object.keys(stored ?? {})).not.toContain('accentOverride')
    expect(stored).toEqual(APP_SETTINGS_DEFAULTS.appearance)
    expect(storedAppearance().accentOverride).toBeUndefined()
  })

  it('rejects a non-hex string before any statement, leaving the row and the store as they were', async () => {
    await setAccentOverride('#16a34a', { db, runInTransaction })
    const transaction = vi.fn(runInTransaction)

    await expect(setAccentOverride('red', { db, runInTransaction: transaction })).rejects.toThrow(
      'setAccentOverride: not a hex color: red',
    )

    expect(transaction).not.toHaveBeenCalled()
    expect(await readAppearance()).toEqual({
      ...APP_SETTINGS_DEFAULTS.appearance,
      accentOverride: '#16a34a',
    })
    expect(storedAppearance().accentOverride).toBe('#16a34a')
  })
})

describe('a write that lands but whose re-read fails', () => {
  it.each([
    [
      'setAppearanceThemeId',
      () => setAppearanceThemeId('tokyo-night', { db, runInTransaction }),
      { themeId: 'tokyo-night' },
    ],
    [
      'setAppearanceDensity',
      () => setAppearanceDensity('comfortable', { db, runInTransaction }),
      { density: 'comfortable' },
    ],
    [
      'setReaderFontScale',
      () => setReaderFontScale('xl', { db, runInTransaction }),
      { readerFontScale: 'xl' },
    ],
    [
      'setShowJumpToBottom',
      () => setShowJumpToBottom(false, { db, runInTransaction }),
      { showJumpToBottom: false },
    ],
    [
      'setAccentOverride',
      () => setAccentOverride('#16a34a', { db, runInTransaction }),
      { accentOverride: '#16a34a' },
    ],
    [
      'setReaderRailCollapsed',
      () => setReaderRailCollapsed(true, { db, runInTransaction }),
      { readerRailCollapsed: true },
    ],
  ] as const)(
    '%s throws AppSettingsStaleStoreError, the value on disk and the store as it was',
    async (_name, write, landed) => {
      // A column the schema rejects, outside the appearance object the write merges into.
      sqlite.exec(`UPDATE app_settings SET assignments = json('{"narrative":1}')`)

      await expect(write()).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')

      expect(await readAppearance()).toEqual({ ...APP_SETTINGS_DEFAULTS.appearance, ...landed })
      expect(storedAppearance()).toEqual(APP_SETTINGS_DEFAULTS.appearance)
    },
  )
})
