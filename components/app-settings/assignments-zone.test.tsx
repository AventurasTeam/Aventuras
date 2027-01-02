// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useMemo, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SelectProps } from '@/components/ui/select'
import { commitAppSettingsOps } from '@/lib/actions'
import type { LiveAgentId } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ModelProfile,
} from '@/lib/db'
import { failingFromSelect } from '@/lib/db/__tests__/failing-select'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { t } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { agentLabel, AssignmentsZone } from './assignments-zone'
import { storedAssignmentRows } from './profiles-panel-state'
import {
  AppSettingsSaveSession,
  useAppSettingsSaveSession,
  type AppSettingsSaveSessionApi,
} from './save-session'
import { useHeldEdits } from './use-held-edits'

// Wrapped, not replaced: the commit runs for real over the test db, and a test can hold or fail one.
vi.mock('@/lib/actions', async (importOriginal) => {
  const actual = await importOriginal<{ commitAppSettingsOps: typeof commitAppSettingsOps }>()
  return { ...actual, commitAppSettingsOps: vi.fn(actual.commitAppSettingsOps) }
})
const commitSpy = vi.mocked(commitAppSettingsOps)
const realCommit = commitSpy.getMockImplementation()!

const selects = vi.hoisted(() => new Map<string, unknown>())
const Nothing = vi.hoisted(() => () => null)

// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('@/components/ui/select', () => ({
  Select: (props: SelectProps) => {
    selects.set(props.label ?? '', props)
    return null
  },
}))
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/components/ui/heading', () => ({ Heading: Nothing }))
vi.mock('@/components/ui/text', () => ({ Text: Nothing }))
vi.mock('@/components/shells/settings-pane-scroll', () => ({ useSettingsPaneScroll: () => null }))

const profile = (id: string): ModelProfile => ({ id, name: id, kind: 'agent' })
const CLASSIFIER = agentLabel('classifier')
const CLASSIFIER_DIRTY = t('settings:profiles.assignments.dirty', { agent: CLASSIFIER })

let ctx: DbCtx
beforeEach(async () => {
  const { db, runInTransaction } = await createTestDb()
  ctx = { db, runInTransaction }
  await db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    profiles: [profile('fast'), profile('heavy')],
    assignments: { classifier: 'fast' },
  })
  await rehydrateAppSettings(db)
})
afterEach(() => {
  cleanup()
  selects.clear()
  resetAllStores()
})

function mountZone() {
  const held: { current: AppSettingsSaveSessionApi | null } = { current: null }
  function Zone() {
    const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
    const stored = appSettingsStore.useAppSettings((s) => s.assignments)
    const rows = useMemo(() => storedAssignmentRows(stored), [stored])
    const picks = useHeldEdits(rows)
    return (
      <AssignmentsZone
        profiles={profiles}
        stored={stored}
        draft={picks.edits}
        onPick={(agent, profileId) => picks.edit(() => ({ [agent]: profileId }))}
        onReset={picks.reset}
        modelOf={() => null}
        providers={[]}
        rowRef={() => () => {}}
      />
    )
  }
  function Capture() {
    held.current = useAppSettingsSaveSession()
    return null
  }
  render(
    <AppSettingsSaveSession ctx={ctx}>
      <Zone />
      <Capture />
    </AppSettingsSaveSession>,
  )
  const row = (agent: LiveAgentId) => selects.get(agentLabel(agent)) as SelectProps
  return {
    api: () => held.current!,
    shown: () => row('classifier').value,
    pick: (profileId: string, agent: LiveAgentId = 'classifier') =>
      act(() => row(agent).onValueChange(profileId)),
    stored: () => appSettingsStore.getAppSettings().assignments.classifier,
  }
}

const unread: typeof commitAppSettingsOps = (ops, commitCtx) =>
  realCommit(ops, { ...commitCtx, db: failingFromSelect(commitCtx.db, 1) })

/** `heavy` picked and its save out, `fast` picked back meanwhile, then a leave asked for. */
async function pickBackMidSave(commit: typeof commitAppSettingsOps = realCommit) {
  const zone = mountZone()
  const gate = Promise.withResolvers<void>()
  commitSpy.mockImplementationOnce(async (ops, commitCtx) => {
    await gate.promise
    return commit(ops, commitCtx)
  })
  zone.pick('heavy')
  let saving: Promise<unknown> = Promise.resolve()
  act(() => {
    saving = zone.api().save()
  })
  zone.pick('fast')
  const proceed = vi.fn<() => void>()
  act(() => zone.api().requestLeave(proceed))
  await act(async () => {
    gate.resolve()
    await saving
  })
  return { zone, proceed }
}

describe('an assignment picked back while its save is out', () => {
  it('is an edit over the one that save wrote, and holds the leave', async () => {
    const { zone, proceed } = await pickBackMidSave()

    expect(zone.stored()).toBe('heavy')
    expect(zone.shown()).toBe('fast')
    expect(zone.api().snapshot.dirtyFields).toEqual([CLASSIFIER_DIRTY])
    expect(zone.api().pendingLeave).toBe(true)
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => zone.api().resolveLeave('save'))
    await vi.waitFor(() => expect(proceed).toHaveBeenCalledTimes(1))
    expect(zone.stored()).toBe('fast')
  })

  it('leaves the draft once that save fails, so the row follows the store again', async () => {
    const { zone, proceed } = await pickBackMidSave(() => Promise.reject(new Error('disk full')))
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(zone.shown()).toBe('fast')

    await act(async () => {
      await commitAppSettingsOps(
        [{ kind: 'set-assignment', agent: 'classifier', profileId: 'heavy' }],
        ctx,
      )
    })
    expect(zone.shown()).toBe('heavy')
    expect(zone.api().snapshot.dirtyFields).toEqual([])
  })

  it('is left to Discard alone when the store cannot be re-read', async () => {
    const { zone, proceed } = await pickBackMidSave(unread)
    expect(zone.stored()).toBe('fast')
    expect(zone.api().snapshot.dirtyFields).toEqual([])
    expect(zone.api().pendingLeave).toBe(true)
    commitSpy.mockClear()

    await act(async () => zone.api().resolveLeave('save'))
    expect(commitSpy).not.toHaveBeenCalled()
    expect(proceed).not.toHaveBeenCalled()

    act(() => zone.api().resolveLeave('discard'))
    expect(proceed).toHaveBeenCalledTimes(1)
  })
})

describe('an assignment picked back while another row’s save is out', () => {
  it('follows the store to the profile an earlier save left unread', async () => {
    const zone = mountZone()
    zone.pick('heavy')
    commitSpy.mockImplementationOnce(unread)
    await act(() => zone.api().save())
    expect(zone.shown()).toBe('fast')

    const gate = Promise.withResolvers<void>()
    commitSpy.mockImplementationOnce(async (ops, commitCtx) => {
      await gate.promise
      return realCommit(ops, commitCtx)
    })
    zone.pick('heavy', 'suggestion')
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = zone.api().save()
    })
    zone.pick('heavy')
    zone.pick('fast')
    await act(async () => {
      gate.resolve()
      await saving
    })

    expect(zone.stored()).toBe('heavy')
    expect(zone.shown()).toBe('heavy')
    expect(zone.api().snapshot.dirtyFields).toEqual([])
  })
})
