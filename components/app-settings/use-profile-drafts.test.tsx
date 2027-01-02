// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ModelSettingsDraft } from '@/components/compounds/model-settings-draft'
import type { AppSettingsOp } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, type ModelProfile, type ProviderInstance } from '@/lib/db'
import { appSettingsStore, hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { ProfileDraftSection } from './profile-draft-section'
import {
  profileCardDraftOf,
  profileFormChange,
  type ProfileDraftFields,
} from './profiles-panel-state'
import {
  AppSettingsSaveSessionProvider,
  useAppSettingsSaveSession,
  type AppSettingsSaveSessionApi,
} from './save-session'
import { profilesAsDrafted, useProfileDrafts, type ProfileDrafts } from './use-profile-drafts'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov_local', modelId: 'qwen-a' },
}
// A stored timeout past the form's bounds, as an earlier build could write it.
const FAST: ModelProfile = {
  id: 'prof_fast',
  kind: 'agent',
  name: 'Fast tasks',
  modelRef: { providerId: 'prov_local', modelId: 'qwen-b' },
  timeout: 900,
}
const HEAVY: ModelProfile = {
  id: 'prof_heavy',
  kind: 'agent',
  name: 'Heavy reasoning',
  modelRef: { providerId: 'prov_local', modelId: 'qwen-c' },
}

type Probe = { drafts: ProfileDrafts; session: AppSettingsSaveSessionApi }
let latest: Probe | null = null

function probe(): Probe {
  if (latest === null) throw new Error('the harness has not rendered')
  return latest
}

/** The Profiles panel's draft holder and sections, without its cards. */
function Sections() {
  const stored = appSettingsStore.useAppSettings((s) => s.profiles)
  const drafts = useProfileDrafts(stored)
  latest = { drafts, session: useAppSettingsSaveSession() }
  const ids = [...new Set([...stored.map((profile) => profile.id), ...drafts.held.keys()])]
  const draftedProfiles = profilesAsDrafted(stored, drafts.held)
  return (
    <>
      {ids.map((id, rank) => {
        const profile = stored.find((candidate) => candidate.id === id)
        const held = drafts.held.get(id)
        if (profile !== undefined) {
          return (
            <ProfileDraftSection
              key={id}
              stored={profile}
              held={held}
              draftedProfiles={draftedProfiles}
              rank={rank}
              onReset={drafts.resetDraft}
            />
          )
        }
        return held === undefined ? null : (
          <ProfileDraftSection
            key={id}
            held={held}
            draftedProfiles={draftedProfiles}
            rank={rank}
            onReset={drafts.resetDraft}
          />
        )
      })}
    </>
  )
}

async function storeProfiles(profiles: ModelProfile[]): Promise<void> {
  await act(async () => {
    expect(
      await hydrateAppSettings(async () => ({
        ...APP_SETTINGS_DEFAULTS,
        providers: [LOCAL],
        profiles,
      })),
    ).toEqual({ status: 'ok' })
  })
}

function mount(onCommit = vi.fn(async (_ops: AppSettingsOp[]) => {})) {
  render(
    <AppSettingsSaveSessionProvider onCommit={onCommit}>
      <Sections />
    </AppSettingsSaveSessionProvider>,
  )
  return onCommit
}

function edit(profile: ModelProfile, change: Partial<ProfileDraftFields>): void {
  act(() => probe().drafts.edit(profile, change))
}

beforeEach(async () => {
  latest = null
  await storeProfiles([NARRATIVE, FAST, HEAVY])
})
afterEach(() => {
  cleanup()
  resetAllStores()
})

describe('useProfileDrafts with its sections', () => {
  it('shows the stored values and holds nothing until an edit', () => {
    mount()
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().drafts.draftFor(FAST)).toEqual(profileCardDraftOf(FAST))
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('holds an edit and lists each changed field under the profile name', () => {
    mount()
    edit(FAST, { name: 'Fast', temperature: 0.4 })
    expect(probe().drafts.held.get(FAST.id)?.lastSeen).toEqual(FAST)
    expect(probe().session.snapshot.dirtyFields).toEqual([
      'Fast tasks profile name',
      'Fast tasks profile temperature',
    ])
    expect(probe().session.snapshot.invalid?.reason).toBeUndefined()
  })

  it('reads a field named like its profile apart from the name', () => {
    mount()
    edit(HEAVY, { reasoning: 'low' })
    expect(probe().session.snapshot.dirtyFields).toEqual(['Heavy reasoning profile reasoning'])
  })

  it('names its profile in a fault reason, so the bar says which card it means', () => {
    mount()
    edit(HEAVY, { name: ' fast TASKS' })
    expect(probe().session.snapshot.invalid?.reason).toBe(
      'Heavy reasoning: Another profile already has this name.',
    )
  })

  it('refuses two cards drafted to one name, though no stored profile has it', () => {
    mount()
    edit(FAST, { name: 'Quick' })
    edit(HEAVY, { name: ' quick ' })
    expect(probe().session.snapshot.invalid?.reason).toBe(
      'Fast tasks: Another profile already has this name.',
    )
  })

  it('lets two cards swap names: the names saved stay unique', async () => {
    const onCommit = mount()
    edit(FAST, { name: 'Heavy reasoning' })
    edit(HEAVY, { name: 'fast tasks' })
    expect(probe().session.snapshot.invalid?.reason).toBeUndefined()
    await act(async () => {
      await probe().session.save()
    })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0][0]).toStrictEqual([
      {
        kind: 'patch-profile',
        profileId: 'prof_fast',
        patch: { set: { name: 'Heavy reasoning' } },
      },
      { kind: 'patch-profile', profileId: 'prof_heavy', patch: { set: { name: 'fast tasks' } } },
    ])
  })

  it('keeps a dirty draft whose profile left the store: invalid, named, cleared by Discard', async () => {
    const onCommit = mount()
    edit(HEAVY, { temperature: 0.3 })
    await storeProfiles([NARRATIVE, FAST])

    expect(probe().drafts.held.has(HEAVY.id)).toBe(true)
    const reason = "Heavy reasoning was deleted, so its unsaved edits can't be saved. Discard them."
    expect(probe().session.snapshot.dirtyFields).toEqual(['Heavy reasoning profile temperature'])
    expect(probe().session.snapshot.invalid?.reason).toBe(reason)

    let outcome: unknown
    await act(async () => {
      outcome = await probe().session.save()
    })
    expect(outcome).toEqual({ status: 'invalid', reason })
    expect(onCommit).not.toHaveBeenCalled()

    act(() => probe().session.discard())
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('drops a dirty draft and its section on dropDraft, so a delete made here leaves nothing', async () => {
    mount()
    edit(HEAVY, { temperature: 0.3 })
    act(() => probe().drafts.dropDraft(HEAVY.id))
    expect(probe().drafts.held.has(HEAVY.id)).toBe(false)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
    await storeProfiles([NARRATIVE, FAST])
    expect(probe().session.snapshot.dirtyFields).toEqual([])
    expect(probe().session.snapshot.invalid?.reason).toBeUndefined()
  })

  it('drops a clean held draft once its profile leaves the store', async () => {
    mount()
    edit(HEAVY, { name: 'Heavy reasoning ' })
    expect(probe().drafts.held.has(HEAVY.id)).toBe(true)
    await storeProfiles([NARRATIVE, FAST])
    expect(probe().drafts.held.has(HEAVY.id)).toBe(false)
  })

  it('tells a held draft that matches the store from a dirty one', () => {
    mount()
    expect(probe().drafts.isDirty(FAST.id)).toBe(false)
    edit(FAST, { name: 'Fast tasks ' })
    expect(probe().drafts.held.has(FAST.id)).toBe(true)
    expect(probe().drafts.isDirty(FAST.id)).toBe(false)
    edit(FAST, { temperature: 0.4 })
    expect(probe().drafts.isDirty(FAST.id)).toBe(true)
  })

  it('follows a rename in the store beside its own edit, and names the profile by it', async () => {
    mount()
    edit(FAST, { temperature: 0.4 })
    const renamed = { ...FAST, name: 'Quick' }
    await storeProfiles([NARRATIVE, renamed, HEAVY])
    expect(probe().drafts.draftFor(renamed)).toMatchObject({
      name: 'Quick',
      form: { settings: { temperature: 0.4 } },
    })
    expect(probe().session.snapshot.dirtyFields).toEqual(['Quick profile temperature'])
  })

  it('follows a setting typed back to what is stored, and keeps one cleared', async () => {
    const warm = { ...FAST, temperature: 0.7 }
    await storeProfiles([NARRATIVE, warm, HEAVY])
    mount()
    edit(warm, { temperature: 0.4 })
    edit(warm, { temperature: 0.7 })
    edit(warm, { timeout: undefined })

    const cool = { ...warm, temperature: 0.2 }
    await storeProfiles([NARRATIVE, cool, HEAVY])

    const { settings } = probe().drafts.draftFor(cool).form
    expect(settings.temperature).toBe(0.2)
    expect(settings).not.toHaveProperty('timeout')
    expect(probe().session.snapshot.dirtyFields).toEqual(['Fast tasks profile timeout'])
  })

  // The form hands a whole draft built on the one it drew, so its second still has the first's old
  // temperature, and its third is the drawn one again.
  it('takes each change for the field the model form names, before the card redraws', async () => {
    const warm = { ...FAST, temperature: 0.7 }
    await storeProfiles([NARRATIVE, warm, HEAVY])
    mount()
    const { drafts } = probe()
    const { form } = drafts.draftFor(warm)
    const withSettings = (settings: ModelSettingsDraft['settings']) => ({
      ...form,
      settings: { ...form.settings, ...settings },
    })
    act(() => {
      drafts.edit(warm, profileFormChange(withSettings({ temperature: 0.4 }), 'temperature'))
      drafts.edit(warm, profileFormChange(withSettings({ maxOutput: 512 }), 'maxOutput'))
      drafts.edit(warm, profileFormChange(form, 'temperature'))
    })

    expect(probe().drafts.draftFor(warm).form.settings).toMatchObject({
      temperature: 0.7,
      maxOutput: 512,
    })
    expect(probe().session.snapshot.dirtyFields).toEqual(['Fast tasks profile max output'])
  })

  it('takes the last of two keys in the name before the card redraws', () => {
    mount()
    const { drafts } = probe()
    act(() => {
      drafts.edit(FAST, { name: 'Fast taskss' })
      drafts.edit(FAST, { name: 'Fast tasks' })
    })

    expect(probe().drafts.draftFor(FAST).name).toBe('Fast tasks')
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('keeps an edit typed under a Save, the same text as one that read clean before it', async () => {
    const gate = Promise.withResolvers<void>()
    mount(vi.fn(async (_ops: AppSettingsOp[]) => gate.promise))
    edit(FAST, { name: 'Fast tasks ', temperature: 0.4 })
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = probe().session.save()
    })
    const renamed = { ...FAST, name: 'Quick' }
    await storeProfiles([NARRATIVE, renamed, HEAVY])
    edit(renamed, { name: 'Fast tasks ' })
    await act(async () => {
      gate.resolve()
      await saving
    })

    expect(probe().session.snapshot.dirtyFields).toContain('Quick profile name')
  })

  it('commits the draft as one profile patch against the stored profile, then resets', async () => {
    // As commitAppSettingsOps does: the store reloads before the commit resolves.
    const onCommit = mount(
      vi.fn(async (_ops: AppSettingsOp[]) => {
        await hydrateAppSettings(async () => ({
          ...APP_SETTINGS_DEFAULTS,
          providers: [LOCAL],
          profiles: [NARRATIVE, { ...FAST, temperature: 0.4 }, HEAVY],
        }))
      }),
    )
    edit(FAST, { temperature: 0.4 })

    let outcome: unknown
    await act(async () => {
      outcome = await probe().session.save()
    })

    expect(onCommit).toHaveBeenCalledTimes(1)
    // The stored timeout of 900 is outside the form's bounds and unchanged: not judged, not sent.
    expect(onCommit.mock.calls[0][0]).toStrictEqual([
      { kind: 'patch-profile', profileId: 'prof_fast', patch: { set: { temperature: 0.4 } } },
    ])
    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('re-derives a reset draft from the store', () => {
    mount()
    edit(FAST, { temperature: 0.4 })
    act(() => probe().drafts.resetDraft(FAST.id))
    expect(probe().drafts.held.has(FAST.id)).toBe(false)
    expect(probe().drafts.draftFor(FAST)).toEqual(profileCardDraftOf(FAST))
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })
})
