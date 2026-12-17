import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LiveAgentId } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ModelProfile,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { createProfile, type CreateProfileInput, deleteProfile, duplicateProfile } from './profiles'

const NARRATIVE: ModelProfile = {
  id: 'prof_narrative-fixture',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov-1', modelId: 'm-narrative' },
  temperature: 0.8,
}
const FAST: ModelProfile = {
  id: 'prof_fast-fixture',
  kind: 'agent',
  name: 'Fast tasks',
  description: 'Cheap routine agents',
  modelRef: { providerId: 'prov-1', modelId: 'm-fast' },
  temperature: 0.3,
  maxOutput: 2048,
  structuredOutput: 'force-on',
  customJson: { top_p: 0.9, stop: null },
}
const HEAVY: ModelProfile = {
  id: 'prof_heavy-fixture',
  kind: 'agent',
  name: 'Heavy reasoning',
  modelRef: { providerId: 'prov-1', modelId: 'm-heavy' },
  reasoning: 'high',
}
const SPARE: ModelProfile = { id: 'prof_spare-fixture', kind: 'agent', name: 'Spare' }
const ASSIGNMENTS = { classifier: FAST.id, suggestion: FAST.id, 'lore-mgmt': HEAVY.id }
const FAST_IMPACT = { liveAgents: ['classifier', 'suggestion'] } as const
const NO_IMPACT = { liveAgents: [] } as const

let t: Awaited<ReturnType<typeof createTestDb>>

beforeEach(async () => {
  t = await createTestDb()
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    profiles: [NARRATIVE, FAST, HEAVY, SPARE],
    assignments: ASSIGNMENTS,
  })
  expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
})
afterEach(() => {
  resetAllStores()
})

function ctx() {
  return { db: t.db, runInTransaction: t.runInTransaction }
}

function counted() {
  const runInTransaction = vi.fn((ops: SqlOp[]) => t.runInTransaction(ops))
  return { ctx: { db: t.db, runInTransaction }, runInTransaction }
}

function row(): { profiles: string; assignments: string } {
  const stored = t.sqlite
    .prepare('SELECT profiles, assignments FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID)
  return { profiles: String(stored?.profiles), assignments: String(stored?.assignments) }
}

function rowProfiles(): ModelProfile[] {
  return JSON.parse(row().profiles) as ModelProfile[]
}

function rowAssignments(): Record<string, string> {
  return JSON.parse(row().assignments) as Record<string, string>
}

function rowProfile(id: string): ModelProfile | undefined {
  return rowProfiles().find((profile) => profile.id === id)
}

function storeProfile(id: string): ModelProfile | undefined {
  return appSettingsStore.getAppSettings().profiles.find((profile) => profile.id === id)
}

// The store's re-read fails while the writer's own column still lands: the schema rejects this density.
function corruptAppearance(): void {
  t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
}

describe('createProfile', () => {
  it('appends an agent profile without modelRef under a fresh id, and returns the id', async () => {
    const id = await createProfile({ name: 'Drafting', description: 'Long-form help' }, ctx())

    expect(id).toMatch(/^prof_[0-9a-f-]{36}$/)
    const created = { id, kind: 'agent', name: 'Drafting', description: 'Long-form help' }
    expect(rowProfile(id)).toStrictEqual(created)
    expect(storeProfile(id)).toStrictEqual(created)
    expect(rowProfiles().slice(0, 4)).toStrictEqual([NARRATIVE, FAST, HEAVY, SPARE])
    expect(rowAssignments()).toStrictEqual(ASSIGNMENTS)
  })

  it('carries the fields it is given, modelRef and a customJson null included', async () => {
    const id = await createProfile(
      {
        name: 'Tuned',
        modelRef: { providerId: 'prov-1', modelId: 'm-tuned' },
        temperature: 0.5,
        customJson: { seed: null },
      },
      ctx(),
    )

    expect(rowProfile(id)).toStrictEqual({
      id,
      kind: 'agent',
      name: 'Tuned',
      modelRef: { providerId: 'prov-1', modelId: 'm-tuned' },
      temperature: 0.5,
      customJson: { seed: null },
    })
  })

  it('creates an agent profile under its own id whatever id or kind the input carries', async () => {
    const input = {
      name: 'Sneaky',
      id: 'prof_forced',
      kind: 'narrative',
    } as unknown as CreateProfileInput

    const id = await createProfile(input, ctx())

    expect(id).not.toBe('prof_forced')
    expect(rowProfile(id)).toStrictEqual({ id, kind: 'agent', name: 'Sneaky' })
    expect(rowProfiles().filter((profile) => profile.kind === 'narrative')).toStrictEqual([
      NARRATIVE,
    ])
  })

  it('refuses a key outside the profile schema, writing nothing', async () => {
    const before = row()
    const { ctx: counting, runInTransaction } = counted()
    const input = { name: 'Drafting', topK: 40 } as unknown as CreateProfileInput

    await expect(createProfile(input, counting)).rejects.toThrow()

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(row()).toStrictEqual(before)
  })
})

describe('createProfile — a name another profile has', () => {
  it('refuses a stored name, trimmed and ignoring case, writing nothing', async () => {
    const before = row()

    await expect(createProfile({ name: ' fast TASKS ' }, ctx())).rejects.toMatchObject({
      name: 'ProfileNameTakenError',
      names: [' fast TASKS '],
    })

    expect(row()).toStrictEqual(before)
  })

  it('refuses a name the row took after the store read it, and reloads the store', async () => {
    t.sqlite.exec(`UPDATE app_settings SET profiles = json_set(profiles, '$[3].name', 'Drafting')`)
    expect(storeProfile(SPARE.id)?.name).toBe('Spare')
    const before = row()

    await expect(createProfile({ name: 'drafting' }, ctx())).rejects.toMatchObject({
      name: 'ProfileNameTakenError',
      names: ['drafting'],
    })

    expect(row()).toStrictEqual(before)
    expect(storeProfile(SPARE.id)?.name).toBe('Drafting')
  })

  it("writes a name that only contains another profile's", async () => {
    const id = await createProfile({ name: 'Fast tasks 2' }, ctx())

    expect(rowProfile(id)).toStrictEqual({ id, kind: 'agent', name: 'Fast tasks 2' })
  })
})

describe('duplicateProfile', () => {
  it('copies every field but id, kind and name under a fresh id, as an agent profile', async () => {
    const id = await duplicateProfile(FAST.id, { name: 'Fast tasks (copy)' }, ctx())

    const { id: _sourceId, name: _sourceName, ...copied } = FAST
    expect(id).not.toBe(FAST.id)
    expect(id).toMatch(/^prof_[0-9a-f-]{36}$/)
    expect(rowProfile(id)).toStrictEqual({
      ...copied,
      id,
      kind: 'agent',
      name: 'Fast tasks (copy)',
    })
    expect(storeProfile(id)).toStrictEqual({
      ...copied,
      id,
      kind: 'agent',
      name: 'Fast tasks (copy)',
    })
    expect(rowProfile(FAST.id)).toStrictEqual(FAST)
  })

  it('copies a narrative source as an agent profile, leaving one narrative profile', async () => {
    const id = await duplicateProfile(NARRATIVE.id, { name: 'Narrative (copy)' }, ctx())

    expect(rowProfile(id)).toStrictEqual({
      id,
      kind: 'agent',
      name: 'Narrative (copy)',
      modelRef: { providerId: 'prov-1', modelId: 'm-narrative' },
      temperature: 0.8,
    })
    expect(rowProfiles().filter((profile) => profile.kind === 'narrative')).toStrictEqual([
      NARRATIVE,
    ])
  })

  it("copies the saved profile, not the store's copy of it, when they differ", async () => {
    t.sqlite.exec(
      `UPDATE app_settings SET profiles = json_set(profiles,
         '$[1].modelRef', json('{"providerId":"prov-2","modelId":"m-saved"}'),
         '$[1].temperature', 0.6)`,
    )
    expect(storeProfile(FAST.id)?.modelRef).toStrictEqual({
      providerId: 'prov-1',
      modelId: 'm-fast',
    })

    const id = await duplicateProfile(FAST.id, { name: 'Fast tasks (copy)' }, ctx())

    expect(rowProfile(id)).toStrictEqual({
      id,
      kind: 'agent',
      name: 'Fast tasks (copy)',
      description: 'Cheap routine agents',
      modelRef: { providerId: 'prov-2', modelId: 'm-saved' },
      temperature: 0.6,
      maxOutput: 2048,
      structuredOutput: 'force-on',
      customJson: { top_p: 0.9, stop: null },
    })
  })

  it('refuses a profile the row lost after the store read it, writing nothing', async () => {
    t.sqlite.exec(`UPDATE app_settings SET profiles = json_remove(profiles, '$[3]')`)
    const before = row()

    await expect(duplicateProfile(SPARE.id, { name: 'Copy' }, ctx())).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProfileIds: [SPARE.id],
    })

    expect(row()).toStrictEqual(before)
    expect(appSettingsStore.getAppSettings().profiles.map((p) => p.id)).toEqual([
      NARRATIVE.id,
      FAST.id,
      HEAVY.id,
    ])
  })

  it('refuses a profile the store does not hold, writing nothing', async () => {
    const before = row()
    const { ctx: counting, runInTransaction } = counted()

    await expect(duplicateProfile('prof_gone', { name: 'Copy' }, counting)).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleReferenceError',
    )

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(row()).toStrictEqual(before)
  })
})

describe('duplicateProfile — a name another profile has', () => {
  it('refuses a stored name, trimmed and ignoring case, writing nothing', async () => {
    const before = row()

    await expect(
      duplicateProfile(FAST.id, { name: 'HEAVY reasoning ' }, ctx()),
    ).rejects.toMatchObject({ name: 'ProfileNameTakenError', names: ['HEAVY reasoning '] })

    expect(row()).toStrictEqual(before)
  })

  it("refuses the source's own name, writing nothing", async () => {
    const before = row()

    await expect(duplicateProfile(FAST.id, { name: 'fast tasks' }, ctx())).rejects.toMatchObject({
      name: 'ProfileNameTakenError',
    })

    expect(row()).toStrictEqual(before)
  })
})

describe('deleteProfile', () => {
  it('removes an agent profile and both of its assignments in one write', async () => {
    const { ctx: counting, runInTransaction } = counted()

    expect(await deleteProfile(FAST.id, FAST_IMPACT, counting)).toStrictEqual({
      status: 'deleted',
      unsetAgents: ['classifier', 'suggestion'],
    })

    expect(runInTransaction).toHaveBeenCalledTimes(1)
    expect(rowProfiles()).toStrictEqual([NARRATIVE, HEAVY, SPARE])
    expect(rowAssignments()).toStrictEqual({ 'lore-mgmt': HEAVY.id })
    const store = appSettingsStore.getAppSettings()
    expect(store.profiles.map((profile) => profile.id)).toStrictEqual([
      NARRATIVE.id,
      HEAVY.id,
      SPARE.id,
    ])
    expect(store.assignments).toStrictEqual({ 'lore-mgmt': HEAVY.id })
  })

  it('removes an unassigned profile, unsetting nothing', async () => {
    expect(await deleteProfile(SPARE.id, NO_IMPACT, ctx())).toStrictEqual({
      status: 'deleted',
      unsetAgents: [],
    })

    expect(rowProfiles()).toStrictEqual([NARRATIVE, FAST, HEAVY])
    expect(rowAssignments()).toStrictEqual(ASSIGNMENTS)
  })

  it('matches in SQL: a slot without a row assigned, and a profile added, since the store was read', async () => {
    const LATE: ModelProfile = { id: 'prof_late-fixture', kind: 'agent', name: 'Late' }
    t.sqlite
      .prepare(
        `UPDATE app_settings SET
           assignments = json_set(assignments, '$.translation', ?, '$.retrieval', ?),
           profiles = json_insert(profiles, '$[#]', json(?))`,
      )
      .run(FAST.id, SPARE.id, JSON.stringify(LATE))

    expect(await deleteProfile(FAST.id, FAST_IMPACT, ctx())).toStrictEqual({
      status: 'deleted',
      unsetAgents: ['classifier', 'suggestion'],
    })

    expect(rowAssignments()).toStrictEqual({ 'lore-mgmt': HEAVY.id, retrieval: SPARE.id })
    expect(rowProfiles()).toStrictEqual([NARRATIVE, HEAVY, SPARE, LATE])
  })

  it('deletes whatever order the confirmed agents come in', async () => {
    await deleteProfile(FAST.id, { liveAgents: ['suggestion', 'classifier'] }, ctx())

    expect(rowAssignments()).toStrictEqual({ 'lore-mgmt': HEAVY.id })
  })

  it.each<[string, string, readonly LiveAgentId[]]>([
    [
      'a live agent assigned to the profile since the confirm',
      `UPDATE app_settings SET assignments = json_set(assignments, '$."wizard-assist"', '${FAST.id}')`,
      ['classifier', 'suggestion'],
    ],
    [
      'a confirmed agent assigned elsewhere since the confirm',
      `UPDATE app_settings SET assignments = json_set(assignments, '$.classifier', '${HEAVY.id}')`,
      ['classifier', 'suggestion'],
    ],
    ['a confirm that named fewer agents than are stored', 'SELECT 1', ['classifier']],
    [
      'a confirm that named as many agents as are stored, one of them another',
      `UPDATE app_settings SET assignments = json_set(assignments, '$.classifier', '${HEAVY.id}')`,
      ['classifier'],
    ],
    [
      'a confirm that named an agent stored elsewhere',
      'SELECT 1',
      ['classifier', 'suggestion', 'lore-mgmt'],
    ],
  ])('refuses %s, writing nothing and reloading the store', async (_label, change, liveAgents) => {
    t.sqlite.exec(change)
    const before = row()

    await expect(deleteProfile(FAST.id, { liveAgents }, ctx())).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleViewError',
    )

    expect(row()).toStrictEqual(before)
    expect(appSettingsStore.getAppSettings().assignments).toStrictEqual(
      JSON.parse(before.assignments),
    )
  })

  it('refuses the narrative profile, writing nothing', async () => {
    const before = row()
    const { ctx: counting, runInTransaction } = counted()

    expect(await deleteProfile(NARRATIVE.id, NO_IMPACT, counting)).toStrictEqual({
      status: 'refused-narrative',
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(row()).toStrictEqual(before)
  })

  it('reports an id the store does not hold as missing, writing nothing', async () => {
    const before = row()
    const { ctx: counting, runInTransaction } = counted()

    expect(await deleteProfile('prof_gone', NO_IMPACT, counting)).toStrictEqual({
      status: 'missing',
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(row()).toStrictEqual(before)
  })
})

describe('the profile writers under a failed re-read', () => {
  const writes: [string, () => Promise<unknown>, () => void][] = [
    [
      'createProfile',
      () => createProfile({ name: 'Late' }, ctx()),
      () => expect(rowProfiles().map((profile) => profile.name)).toContain('Late'),
    ],
    [
      'duplicateProfile',
      () => duplicateProfile(FAST.id, { name: 'Fast copy' }, ctx()),
      () => expect(rowProfiles().map((profile) => profile.name)).toContain('Fast copy'),
    ],
    [
      'deleteProfile',
      () => deleteProfile(FAST.id, FAST_IMPACT, ctx()),
      () => expect(rowProfiles().map((profile) => profile.id)).not.toContain(FAST.id),
    ],
  ]

  it.each(writes)(
    '%s throws the stale-store error, and the row holds its write',
    async (_name, write, landed) => {
      corruptAppearance()

      await expect(write()).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')
      landed()
    },
  )
})

describe('the profile writers refused under a failed re-read', () => {
  const refusals: [string, () => void, () => Promise<unknown>, string][] = [
    [
      'createProfile, for a taken name',
      () => {},
      () => createProfile({ name: 'Spare' }, ctx()),
      'ProfileNameTakenError',
    ],
    [
      'duplicateProfile, for a source the row lost',
      () => t.sqlite.exec(`UPDATE app_settings SET profiles = json_remove(profiles, '$[3]')`),
      () => duplicateProfile(SPARE.id, { name: 'Copy' }, ctx()),
      'AppSettingsStaleReferenceError',
    ],
    [
      'deleteProfile, for a changed impact',
      () => {},
      () => deleteProfile(FAST.id, { liveAgents: ['classifier'] }, ctx()),
      'AppSettingsStaleViewError',
    ],
  ]

  it.each(refusals)(
    '%s says the store was not reloaded, writing nothing',
    async (_label, change, write, name) => {
      change()
      corruptAppearance()
      const before = row()

      await expect(write()).rejects.toMatchObject({ name, storeReloaded: false })

      expect(row()).toStrictEqual(before)
    },
  )

  it('says the store was reloaded when its re-read succeeds', async () => {
    await expect(createProfile({ name: 'Spare' }, ctx())).rejects.toMatchObject({
      name: 'ProfileNameTakenError',
      storeReloaded: true,
    })
  })
})
