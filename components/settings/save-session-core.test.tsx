// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import { logger } from '@/lib/diagnostics'

import {
  createSaveSession,
  type CommitErrorKind,
  type SaveOutcome,
  type SaveSessionApi,
  type SaveSessionConfig,
  type SectionRegistration,
  type SessionPart,
} from './save-session-core'
import { type SectionDirtyState } from './save-session-snapshot'

// The publish loop has two guards: the effect's serialized dirty key, and upsertSection returning
// the same array for an unchanged republish. One test breaks the second to pin the first.
const identity = vi.hoisted(() => ({ broken: false }))

type UpsertSection = (
  sections: readonly SectionDirtyState<Tab>[],
  next: SectionDirtyState<Tab>,
) => readonly SectionDirtyState<Tab>[]

vi.mock('./save-session-snapshot', async (importOriginal) => {
  const actual = (await importOriginal()) as { upsertSection: UpsertSection }
  return {
    ...actual,
    upsertSection: (sections: readonly SectionDirtyState<Tab>[], next: SectionDirtyState<Tab>) => {
      const result = actual.upsertSection(sections, next)
      return identity.broken && result === sections ? [...sections] : result
    },
  }
})

afterEach(() => {
  identity.broken = false
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

type Tab = 'alpha' | 'beta'
type Registration = SectionRegistration<Tab, string>
type Surface = ReturnType<typeof makeSurface>

const TAB_ORDER: Record<Tab, number> = { alpha: 0, beta: 1 }

class StaleStoreError extends Error {}
class UnreadableError extends Error {}
class StaleReferenceError extends Error {}
class RefusedError extends Error {}

function classify(error: unknown): CommitErrorKind {
  if (error instanceof StaleStoreError) return 'stale-store'
  if (error instanceof UnreadableError) return 'unreadable'
  if (error instanceof StaleReferenceError) return 'stale-reference'
  if (error instanceof RefusedError) return 'refused'
  return 'failed'
}

function makeSurface(overrides: Partial<SaveSessionConfig<Tab, string, string>> = {}) {
  return createSaveSession<Tab, string, string>({
    surface: 'Test Surface',
    names: {
      provider: 'TestSessionProvider',
      useSession: 'useTestSession',
      useSection: 'useTestSection',
    },
    logPrefix: 'action_layer.test_surface',
    tabOrder: (tab) => TAB_ORDER[tab],
    merge: (parts) => parts.map((part) => part.contribution).join('|'),
    classifyError: classify,
    ...overrides,
  })
}

/** A dirty section whose contribution is its own id. */
function section(id: string, tab: Tab, overrides: Partial<Registration> = {}): Registration {
  return {
    id,
    tab,
    dirtyFields: [`${id} edit`],
    getContribution: () => id,
    reset: vi.fn(),
    ...overrides,
  }
}

type MountOptions = {
  surface?: Surface
  extra?: ReactNode
  onCommit?: Mock<(payload: string) => Promise<unknown>>
  onSaveFailed?: Mock<(error: unknown) => void>
  confirmFlagged?: boolean
}

function mountSession(sections: readonly Registration[], options: MountOptions = {}) {
  const { SaveSessionProvider, useSaveSession, useSection } = options.surface ?? makeSurface()
  const onCommit =
    options.onCommit ?? vi.fn<(payload: string) => Promise<unknown>>(() => Promise.resolve())
  const onSaved = vi.fn<() => void>()
  const onSaveFailed = options.onSaveFailed ?? vi.fn<(error: unknown) => void>()
  const held: { current: SaveSessionApi<Tab> | null } = { current: null }

  function Section({ registration }: { registration: Registration }) {
    useSection(registration)
    return null
  }
  function Capture() {
    held.current = useSaveSession()
    return null
  }

  const tree = (list: readonly Registration[]) => (
    <SaveSessionProvider
      onCommit={onCommit}
      onSaved={onSaved}
      onSaveFailed={onSaveFailed}
      confirmFlagged={options.confirmFlagged}
    >
      {list.map((registration) => (
        <Section key={registration.id} registration={registration} />
      ))}
      {options.extra}
      <Capture />
    </SaveSessionProvider>
  )

  const view = render(tree(sections))
  return {
    onCommit,
    onSaved,
    onSaveFailed,
    api: () => held.current!,
    rerender: (list: readonly Registration[]) => view.rerender(tree(list)),
  }
}

/** A commit that waits until the test settles it. */
function heldCommit() {
  const pending: { resolve: () => void; reject: (error: unknown) => void }[] = []
  const onCommit = vi.fn<(payload: string) => Promise<unknown>>(
    () =>
      new Promise<unknown>((resolve, reject) => {
        pending.push({ resolve: () => resolve(undefined), reject })
      }),
  )
  return {
    onCommit,
    resolve: () => pending.forEach((commit) => commit.resolve()),
    reject: (error: unknown) => pending.forEach((commit) => commit.reject(error)),
  }
}

describe('createSaveSession — discard by owner', () => {
  it('resets every section of that owner and no other', () => {
    const card = section('a-card', 'alpha', { owner: 'provider:a' })
    const batch = section('a-batch', 'alpha', { owner: 'provider:a' })
    const other = section('b-card', 'alpha', { owner: 'provider:b' })
    const unowned = section('loose', 'alpha')
    const session = mountSession([card, batch, other, unowned])

    act(() => session.api().discardOwner('provider:a'))

    expect(card.reset).toHaveBeenCalledOnce()
    expect(batch.reset).toHaveBeenCalledOnce()
    expect(other.reset).not.toHaveBeenCalled()
    expect(unowned.reset).not.toHaveBeenCalled()
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('changes nothing for an owner with no sections', () => {
    const card = section('a-card', 'alpha', { owner: 'provider:a' })
    const session = mountSession([card])

    act(() => session.api().discardOwner('provider:none'))

    expect(card.reset).not.toHaveBeenCalled()
    expect(session.api().snapshot.dirtyFields).toEqual(['a-card edit'])
  })

  it('is ignored while a commit is in flight', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const commit = heldCommit()
    const card = section('a-card', 'alpha', { owner: 'provider:a' })
    const session = mountSession([card], { onCommit: commit.onCommit })
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = session.api().save()
    })

    act(() => session.api().discardOwner('provider:a'))

    expect(card.reset).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith('action_layer.test_surface_discard_ignored', {
      owner: 'provider:a',
    })
    await act(async () => {
      commit.resolve()
      await saving
    })
  })

  it('drops a parked confirmation once that owner’s sections reset', async () => {
    const flagged = { key: 'k', label: 'k label', consequence: 'rewrites k' }
    const card = section('a-card', 'alpha', { owner: 'provider:a', flaggedFields: [flagged] })
    const session = mountSession([card], { confirmFlagged: true })
    await act(async () => {
      await expect(session.api().save()).resolves.toEqual({ status: 'confirm' })
    })

    act(() => session.api().discardOwner('provider:none'))
    expect(session.api().pendingConfirmation).toBe(true)

    act(() => session.api().discardOwner('provider:a'))
    expect(session.api().pendingConfirmation).toBe(false)
    expect(card.reset).toHaveBeenCalledOnce()
  })
})

describe('createSaveSession — commit errors', () => {
  async function saveAgainst(error: unknown) {
    const registration = section('card', 'alpha')
    const session = mountSession([registration], {
      onCommit: vi.fn<(payload: string) => Promise<unknown>>(() => Promise.reject(error)),
    })
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })
    return { session, proceed, outcome, registration }
  }

  it('reads stale-store as a landed write: the leave settles and the draft stays', async () => {
    const error = new StaleStoreError()
    const { session, proceed, outcome, registration } = await saveAgainst(error)

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: true })
    expect(session.onSaveFailed).toHaveBeenCalledExactlyOnceWith(error)
    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().pendingLeave).toBe(false)
    expect(registration.reset).not.toHaveBeenCalled()
    expect(session.onSaved).not.toHaveBeenCalled()
  })

  it('with resetOnStaleStore, resets the drafts on a stale store and settles the leave, saying nothing saved', async () => {
    const error = new StaleStoreError()
    const registration = section('card', 'alpha')
    const session = mountSession([registration], {
      surface: makeSurface({ resetOnStaleStore: true }),
      onCommit: vi.fn<(payload: string) => Promise<unknown>>(() => Promise.reject(error)),
    })
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: true })
    expect(session.onSaveFailed).toHaveBeenCalledExactlyOnceWith(error)
    expect(session.onSaved).not.toHaveBeenCalled()
    expect(registration.reset).toHaveBeenCalledOnce()
    expect(proceed).toHaveBeenCalledOnce()
  })

  it('reads unreadable as a landed write with nothing left to save', async () => {
    const error = new UnreadableError()
    const { session, proceed, outcome } = await saveAgainst(error)

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(session.onSaveFailed).toHaveBeenCalledExactlyOnceWith(error)
    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().pendingLeave).toBe(false)
  })

  it('reads stale-reference as a refusal: invalid, nothing reported failed, the leave kept', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const { session, proceed, outcome, registration } = await saveAgainst(new StaleReferenceError())

    expect(outcome).toEqual({ status: 'invalid' })
    expect(outcome).not.toHaveProperty('reason')
    expect(session.onSaveFailed).not.toHaveBeenCalled()
    expect(session.onSaved).not.toHaveBeenCalled()
    expect(registration.reset).not.toHaveBeenCalled()
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
    expect(session.api().saving).toBe(false)
    expect(session.api().snapshot.dirtyFields).toEqual(['card edit'])
    expect(warn).toHaveBeenCalledWith('action_layer.test_surface_save_blocked', {
      sectionId: undefined,
      cause: 'stale-reference',
    })
  })

  it('reads refused the same way, and logs it as its own cause', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const { session, proceed, outcome, registration } = await saveAgainst(new RefusedError())

    expect(outcome).toEqual({ status: 'invalid' })
    expect(session.onSaveFailed).not.toHaveBeenCalled()
    expect(session.onSaved).not.toHaveBeenCalled()
    expect(registration.reset).not.toHaveBeenCalled()
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
    expect(session.api().saving).toBe(false)
    expect(session.api().snapshot.dirtyFields).toEqual(['card edit'])
    expect(warn).toHaveBeenCalledWith('action_layer.test_surface_save_blocked', {
      sectionId: undefined,
      cause: 'refused',
    })
  })

  it('refuses the next save before committing once the section publishes its reason', async () => {
    const onCommit = vi.fn<(payload: string) => Promise<unknown>>(() =>
      Promise.reject(new StaleReferenceError()),
    )
    const card = section('card', 'alpha')
    const session = mountSession([card], { onCommit })
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))
    await act(async () => {
      await session.api().save()
    })

    session.rerender([{ ...card, invalidReason: 'Provider Work was removed' }])
    let second: SaveOutcome | undefined
    await act(async () => {
      second = await session.api().save()
    })

    expect(second).toEqual({ status: 'invalid', reason: 'Provider Work was removed' })
    expect(onCommit).toHaveBeenCalledOnce()
    act(() => session.api().resolveLeave('discard'))
    expect(proceed).toHaveBeenCalledOnce()
    expect(card.reset).toHaveBeenCalledOnce()
  })

  it('reports the section’s own reason when it republished while the commit ran', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const commit = heldCommit()
    const card = section('card', 'alpha')
    const session = mountSession([card], { onCommit: commit.onCommit })
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = session.api().save()
    })

    session.rerender([{ ...card, invalidReason: 'Provider Work was removed' }])
    let outcome: SaveOutcome | undefined
    await act(async () => {
      commit.reject(new StaleReferenceError())
      outcome = await saving
    })

    expect(outcome).toEqual({ status: 'invalid', reason: 'Provider Work was removed' })
    expect(warn).toHaveBeenCalledWith('action_layer.test_surface_save_blocked', {
      sectionId: 'card',
      cause: 'stale-reference',
    })
  })

  it('reports any other throw as rejected, after onSaveFailed, keeping the leave', async () => {
    const error = new Error('disk full')
    const { session, proceed, outcome } = await saveAgainst(error)

    expect(outcome).toEqual({ status: 'rejected', error })
    expect(session.onSaveFailed).toHaveBeenCalledExactlyOnceWith(error)
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
  })
})

describe('createSaveSession — confirmFlagged', () => {
  const flagged = { key: 'k', label: 'k label', consequence: 'rewrites k' }

  it('commits a dirty flagged field without asking when confirmFlagged is left out', async () => {
    const session = mountSession([section('card', 'alpha', { flaggedFields: [flagged] })])
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith('card')
    expect(session.api().pendingConfirmation).toBe(false)
  })

  it('asks first when confirmFlagged is on', async () => {
    const session = mountSession([section('card', 'alpha', { flaggedFields: [flagged] })], {
      confirmFlagged: true,
    })
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'confirm' })
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(session.api().pendingConfirmation).toBe(true)
  })
})

describe('createSaveSession — confirm notes', () => {
  it('follows a note that changes alone, and drops it with the section’s edit', () => {
    const card = section('card', 'alpha', { confirmNote: 'one branch' })
    const session = mountSession([card])
    expect(session.api().snapshot.confirmNotes).toEqual(['one branch'])

    session.rerender([{ ...card, confirmNote: 'two branches' }])
    expect(session.api().snapshot.confirmNotes).toEqual(['two branches'])

    session.rerender([{ ...card, confirmNote: 'two branches', dirtyFields: [] }])
    expect(session.api().snapshot.confirmNotes).toEqual([])
  })

  it('raises no confirmation for a note alone', async () => {
    const session = mountSession([section('card', 'alpha', { confirmNote: 'one branch' })], {
      confirmFlagged: true,
    })
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(session.api().pendingConfirmation).toBe(false)
  })
})

describe('createSaveSession — single dirty tab', () => {
  it('throws in dev when sections on two tabs are dirty at once', () => {
    const surface = makeSurface({ singleDirtyTab: true })
    expect(() =>
      mountSession([section('alpha-card', 'alpha'), section('beta-card', 'beta')], { surface }),
    ).toThrow(
      'Test Surface sections "alpha-card" (tab "alpha") and "beta-card" (tab "beta") are dirty at once',
    )
  })

  it('lets two sections on one tab be dirty together', () => {
    const surface = makeSurface({ singleDirtyTab: true })
    const session = mountSession([section('one', 'alpha'), section('two', 'alpha')], { surface })

    expect(session.api().snapshot.dirtyFields).toEqual(['one edit', 'two edit'])
  })

  it('ignores a clean section on another tab', () => {
    const surface = makeSurface({ singleDirtyTab: true })
    const session = mountSession(
      [section('alpha-card', 'alpha'), section('beta-card', 'beta', { dirtyFields: [] })],
      { surface },
    )

    expect(session.api().snapshot.dirtyFields).toEqual(['alpha-card edit'])
  })

  it('ignores a clean section on another tab that registered before the dirty one', () => {
    const surface = makeSurface({ singleDirtyTab: true })
    const session = mountSession(
      [section('beta-card', 'beta', { dirtyFields: [] }), section('alpha-card', 'alpha')],
      { surface },
    )

    expect(session.api().snapshot.dirtyFields).toEqual(['alpha-card edit'])
  })

  it('logs in production instead of throwing, and keeps both sections', () => {
    vi.stubGlobal('__DEV__', false)
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const surface = makeSurface({ singleDirtyTab: true })
    const session = mountSession([section('alpha-card', 'alpha'), section('beta-card', 'beta')], {
      surface,
    })

    expect(error).toHaveBeenCalledExactlyOnceWith('action_layer.test_surface_cross_tab_dirty', {
      sectionId: 'beta-card',
      tab: 'beta',
      otherSectionId: 'alpha-card',
      otherTab: 'alpha',
    })
    expect(session.api().snapshot.dirtyFields).toEqual(['alpha-card edit', 'beta-card edit'])
  })

  it('allows dirty sections on two tabs when off, which is the default', () => {
    const session = mountSession([section('alpha-card', 'alpha'), section('beta-card', 'beta')])

    expect(session.api().snapshot.dirtyFields).toEqual(['alpha-card edit', 'beta-card edit'])
  })
})

describe('createSaveSession — the after-commit check', () => {
  // The fake commit moves the baseline the contribution diffs against, as a store rehydrate does.
  function liveDiffSection(
    store: { value: string },
    draft: { current: string },
    withDraftSnapshot: boolean,
  ): Registration {
    return {
      id: 'card',
      tab: 'alpha',
      dirtyFields: ['value'],
      getContribution: () => (draft.current === store.value ? '' : `value=${draft.current}`),
      ...(withDraftSnapshot ? { getDraftSnapshot: () => draft.current } : {}),
      reset: vi.fn(),
    }
  }

  it('resets a live-diff section that supplies its draft, and runs a queued leave', async () => {
    const store = { value: 'old' }
    const draft = { current: 'new' }
    const card = liveDiffSection(store, draft, true)
    const onCommit = vi.fn<(payload: string) => Promise<unknown>>(async () => {
      store.value = draft.current
    })
    const session = mountSession([card], { onCommit })
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(onCommit).toHaveBeenCalledExactlyOnceWith('value=new')
    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(card.reset).toHaveBeenCalledOnce()
    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().pendingLeave).toBe(false)
  })

  it('leaves the same section dirty without its draft: the emptied diff reads as an edit', async () => {
    const store = { value: 'old' }
    const draft = { current: 'new' }
    const card = liveDiffSection(store, draft, false)
    const onCommit = vi.fn<(payload: string) => Promise<unknown>>(async () => {
      store.value = draft.current
    })
    const session = mountSession([card], { onCommit })
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(card.reset).not.toHaveBeenCalled()
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
  })

  it('keeps a section dirty when its draft moved while the commit ran', async () => {
    const store = { value: 'old' }
    const draft = { current: 'new' }
    const card = liveDiffSection(store, draft, true)
    const commit = heldCommit()
    const session = mountSession([card], { onCommit: commit.onCommit })
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = session.api().save()
    })

    draft.current = 'newer'
    let outcome: SaveOutcome | undefined
    await act(async () => {
      store.value = 'new'
      commit.resolve()
      outcome = await saving
    })

    expect(commit.onCommit).toHaveBeenCalledExactlyOnceWith('value=new')
    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(card.reset).not.toHaveBeenCalled()
  })

  /**
   * A save out with its draft changed to `mid` meanwhile, and a leave asked for after that. The
   * section publishes as a mounted one would: clean while its trimmed draft is what `store` holds.
   */
  async function editMidWrite(mid: 'old' | 'newer' | 'new ', surface?: Surface) {
    const store = { value: 'old' }
    const draft = { current: 'new' }
    const card = liveDiffSection(store, draft, true)
    const commit = heldCommit()
    const session = mountSession([card], { onCommit: commit.onCommit, surface })
    const republish = () =>
      session.rerender([
        { ...card, dirtyFields: draft.current.trim() === store.value ? [] : ['value'] },
      ])
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = session.api().save()
    })
    draft.current = mid
    republish()
    const proceed = vi.fn()
    act(() => session.api().requestLeave(proceed))
    /** `after` runs once the save has ended, before React has rendered that. */
    const land = async (
      settle: () => void,
      after?: () => void,
    ): Promise<SaveOutcome | undefined> => {
      let outcome: SaveOutcome | undefined
      await act(async () => {
        settle()
        outcome = await saving
        after?.()
      })
      return outcome
    }
    /** The write lands and the store shows it, as the real stores do before the commit resolves. */
    const written = () => {
      store.value = 'new'
      republish()
      commit.resolve()
    }
    return { session, store, draft, card, commit, proceed, land, republish, written }
  }

  // Put back on the old value, the draft reads clean until the store shows the written one.
  it.each(['newer', 'old'] as const)(
    'keeps a leave queued when the draft moved to "%s" while the commit ran',
    async (mid) => {
      const { session, card, proceed, land, written } = await editMidWrite(mid)
      expect(proceed).not.toHaveBeenCalled()

      const outcome = await land(written)

      expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
      expect(card.reset).not.toHaveBeenCalled()
      expect(proceed).not.toHaveBeenCalled()
      expect(session.api().pendingLeave).toBe(true)
    },
  )

  it('lets the leave go when the draft that moved reads clean over the written value', async () => {
    const { session, card, proceed, land, written } = await editMidWrite('new ')
    expect(proceed).not.toHaveBeenCalled()

    await land(written)

    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(card.reset).not.toHaveBeenCalled()
    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().pendingLeave).toBe(false)
    expect(session.api().holdsLeave).toBe(false)
  })

  it('decides a leave by what the sections publish over the written value, however late', async () => {
    const { session, store, commit, proceed, land, republish } = await editMidWrite('old')
    const late = vi.fn()

    await land(commit.resolve, () => {
      expect(session.api().snapshot.dirtyFields).toEqual([])
      session.api().requestLeave(late)
      store.value = 'new'
      republish()
    })

    expect(session.api().snapshot.dirtyFields).toEqual(['value'])
    expect(session.api().pendingLeave).toBe(true)
    expect(proceed).not.toHaveBeenCalled()
    expect(late).not.toHaveBeenCalled()
  })

  it('leaves the decision to a Save asked for before it was made', async () => {
    const { session, draft, commit, proceed, land, republish, written } =
      await editMidWrite('newer')
    let second: Promise<SaveOutcome> | undefined
    await land(written, () => {
      second = session.api().save()
      draft.current = 'new'
      republish()
    })

    expect(session.api().saving).toBe(true)
    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => {
      commit.resolve()
      await second
    })
    expect(commit.onCommit).toHaveBeenLastCalledWith('value=newer')
  })

  describe.each([
    ['kept drafts', false],
    ['resetOnStaleStore', true],
  ])('over a stale store, with %s', (_name, resetOnStaleStore) => {
    it.each(['newer', 'old'] as const)(
      'keeps a leave queued when the draft moved to "%s" while the commit ran',
      async (mid) => {
        const { session, card, commit, proceed, land } = await editMidWrite(
          mid,
          makeSurface({ resetOnStaleStore }),
        )

        const outcome = await land(() => commit.reject(new StaleStoreError()))

        expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: true })
        expect(card.reset).not.toHaveBeenCalled()
        expect(proceed).not.toHaveBeenCalled()
        expect(session.api().pendingLeave).toBe(true)
      },
    )
  })

  it('leaves a draft put back over a stale store to Discard and Cancel: Save writes nothing', async () => {
    const { session, card, commit, proceed, land } = await editMidWrite('old')
    expect(session.api().unsavableLeave).toBe(false)
    await land(() => commit.reject(new StaleStoreError()))
    expect(session.api().unsavableLeave).toBe(true)

    await act(async () => session.api().resolveLeave('save'))
    expect(commit.onCommit).toHaveBeenCalledOnce()
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)

    act(() => session.api().resolveLeave('discard'))
    expect(card.reset).toHaveBeenCalledOnce()
    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().unsavableLeave).toBe(false)
  })

  it('holds another leave while that one waits for its answer', async () => {
    const { session, commit, proceed, land } = await editMidWrite('old')
    await land(() => commit.reject(new StaleStoreError()))
    expect(session.api().unsavableLeave).toBe(true)
    expect(session.api().holdsLeave).toBe(true)

    const second = vi.fn()
    act(() => session.api().requestLeave(second))
    expect(second).not.toHaveBeenCalled()

    act(() => session.api().resolveLeave('discard'))
    expect(proceed).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
    expect(session.api().holdsLeave).toBe(false)
  })

  it('holds another leave behind one whose edit the store has caught up with', async () => {
    const card = section('card', 'alpha')
    const session = mountSession([card])
    const first = vi.fn()
    const second = vi.fn()
    act(() => session.api().requestLeave(first))
    session.rerender([{ ...card, dirtyFields: [] }])
    act(() => session.api().requestLeave(second))
    expect(first).not.toHaveBeenCalled()
    expect(second).not.toHaveBeenCalled()

    await act(async () => session.api().resolveLeave('save'))
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
    expect(session.api().holdsLeave).toBe(false)
  })

  it('has Save answer that leave again once a re-read store shows the draft as an edit', async () => {
    const { session, store, commit, proceed, land, republish } = await editMidWrite('old')
    await land(() => commit.reject(new StaleStoreError()))

    store.value = 'new'
    republish()
    expect(session.api().unsavableLeave).toBe(false)

    commit.onCommit.mockResolvedValueOnce(undefined)
    await act(async () => session.api().resolveLeave('save'))
    expect(commit.onCommit).toHaveBeenLastCalledWith('value=old')
    expect(proceed).toHaveBeenCalledOnce()
  })

  it('keeps a leave over a draft it cannot read after the save, though it reads clean', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { session, card, commit, proceed, land } = await editMidWrite('old')
    const unreadable = new Error('draft is malformed')
    session.rerender([
      {
        ...card,
        dirtyFields: [],
        getDraftSnapshot: () => {
          throw unreadable
        },
      },
    ])

    await land(() => commit.reject(new StaleStoreError()))

    expect(error).toHaveBeenCalledWith('action_layer.test_surface_reset_check_failed', {
      sectionId: 'card',
      error: 'draft is malformed',
    })
    expect(card.reset).not.toHaveBeenCalled()
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
  })

  it('lets the leave go when the write fails under a draft put back on the stored value', async () => {
    const { session, commit, proceed, land } = await editMidWrite('old')
    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(proceed).not.toHaveBeenCalled()

    const error = new Error('disk full')
    expect(await land(() => commit.reject(error))).toEqual({ status: 'rejected', error })

    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().pendingLeave).toBe(false)
  })

  it('does not hold a leave for a section that unmounted while its commit ran', async () => {
    const { session, commit, proceed, land } = await editMidWrite('newer')
    session.rerender([])

    expect(await land(commit.resolve)).toEqual({
      status: 'committed',
      stillDirty: false,
      storeStale: false,
    })
    expect(proceed).toHaveBeenCalledOnce()
    expect(session.api().pendingLeave).toBe(false)
  })

  it('holds a leave while dirty, and while a save is out over a draft that reads clean', async () => {
    const card = section('card', 'alpha')
    const commit = heldCommit()
    const session = mountSession([{ ...card, dirtyFields: [] }], { onCommit: commit.onCommit })
    expect(session.api().holdsLeave).toBe(false)

    session.rerender([card])
    expect(session.api().holdsLeave).toBe(true)

    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = session.api().save()
    })
    session.rerender([{ ...card, dirtyFields: [] }])
    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(session.api().holdsLeave).toBe(true)

    await act(async () => {
      commit.resolve()
      await saving
    })
    expect(session.api().holdsLeave).toBe(false)
  })

  it('reads the contribution once and the draft twice when a section supplies its draft', async () => {
    const getContribution = vi.fn(() => 'card')
    const getDraftSnapshot = vi.fn(() => 'draft')
    const session = mountSession([section('card', 'alpha', { getContribution, getDraftSnapshot })])

    await act(async () => {
      await session.api().save()
    })

    expect(getContribution).toHaveBeenCalledOnce()
    expect(getDraftSnapshot).toHaveBeenCalledTimes(2)
  })

  it('reads the contribution twice by default: to build the write and to check it after', async () => {
    const getContribution = vi.fn(() => 'card')
    const session = mountSession([section('card', 'alpha', { getContribution })])

    await act(async () => {
      await session.api().save()
    })

    expect(getContribution).toHaveBeenCalledTimes(2)
  })
})

describe('createSaveSession — merge', () => {
  it('hands merge the dirty sections in rail order, then id, leaving clean ones out', async () => {
    const merge = vi.fn((parts: readonly SessionPart<string>[]) =>
      parts.map((part) => part.contribution).join('|'),
    )
    const session = mountSession(
      [
        section('m', 'beta'),
        section('b', 'alpha'),
        section('a', 'alpha'),
        section('clean', 'alpha', { dirtyFields: [] }),
      ],
      { surface: makeSurface({ merge }) },
    )

    await act(async () => {
      await session.api().save()
    })

    expect(merge.mock.calls[0]?.[0].map((part) => part.id)).toEqual(['a', 'b', 'm'])
    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith('a|b|m')
  })

  it('orders a tab’s sections by rank, absent reading as 0, ties by id, and the tab first', async () => {
    const merge = vi.fn((parts: readonly SessionPart<string>[]) =>
      parts.map((part) => part.contribution).join('|'),
    )
    const session = mountSession(
      [
        section('m', 'beta', { rank: -5 }),
        section('a', 'alpha', { rank: 1 }),
        section('d', 'alpha', { rank: 0 }),
        section('b', 'alpha'),
        section('c', 'alpha', { rank: -1 }),
      ],
      { surface: makeSurface({ merge }) },
    )

    expect(session.api().snapshot.dirtyFields).toEqual([
      'c edit',
      'b edit',
      'd edit',
      'a edit',
      'm edit',
    ])
    await act(async () => {
      await session.api().save()
    })
    expect(merge.mock.calls[0]?.[0].map((part) => part.id)).toEqual(['c', 'b', 'd', 'a', 'm'])
  })

  it('shows and refuses with the lowest-ranked invalid section’s reason, not the first id’s', async () => {
    const session = mountSession([
      section('a', 'alpha', { rank: 1, invalidReason: 'a is broken' }),
      section('b', 'alpha', { rank: 0, invalidReason: 'b is broken' }),
    ])

    expect(session.api().snapshot.invalid?.reason).toBe('b is broken')
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })
    expect(outcome).toEqual({ status: 'invalid', reason: 'b is broken' })
  })

  it('republishes a section whose rank alone changed', () => {
    const session = mountSession([
      section('a', 'alpha', { rank: 0 }),
      section('b', 'alpha', { rank: 1 }),
    ])
    expect(session.api().snapshot.dirtyFields).toEqual(['a edit', 'b edit'])

    session.rerender([section('a', 'alpha', { rank: 2 }), section('b', 'alpha', { rank: 1 })])

    expect(session.api().snapshot.dirtyFields).toEqual(['b edit', 'a edit'])
  })

  it('refuses the save as a failed commit when merge throws', async () => {
    const collision = new Error('both write x')
    const surface = makeSurface({
      merge: () => {
        throw collision
      },
    })
    const session = mountSession([section('a', 'alpha')], { surface })
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'rejected', error: collision })
    expect(session.onCommit).not.toHaveBeenCalled()
    expect(session.onSaveFailed).toHaveBeenCalledExactlyOnceWith(collision)
  })
})

describe('createSaveSession — wiring errors name the surface', () => {
  it('names the section hook and the provider when a section mounts outside it', () => {
    const { useSection } = makeSurface()
    function Loose() {
      useSection(section('card', 'alpha'))
      return null
    }

    expect(() => render(<Loose />)).toThrow(
      'useTestSection must be used inside TestSessionProvider',
    )
  })

  it('names the session hook and the provider when the session is read outside it', () => {
    const { useSaveSession } = makeSurface()
    function Reader() {
      useSaveSession()
      return null
    }

    expect(() => render(<Reader />)).toThrow(
      'useTestSession must be used inside TestSessionProvider',
    )
  })

  it('names the surface when two live sections share an id', () => {
    const { SaveSessionProvider, useSection } = makeSurface()
    function Card() {
      useSection(section('card', 'alpha'))
      return null
    }

    expect(() =>
      render(
        <SaveSessionProvider onCommit={() => Promise.resolve()}>
          <Card />
          <Card />
        </SaveSessionProvider>,
      ),
    ).toThrow(
      'Two Test Surface sections registered the id "card". Section ids must be unique across the surface.',
    )
  })

  it('names the surface when a section publishes an empty invalidReason', () => {
    expect(() => mountSession([section('card', 'alpha', { invalidReason: '' })])).toThrow(
      'Test Surface section "card" published an empty invalidReason.',
    )
  })

  it('names the section whose contribution throws', async () => {
    const cause = new Error('draft is malformed')
    const session = mountSession([
      section('card', 'alpha', {
        getContribution: () => {
          throw cause
        },
      }),
    ])
    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    expect(session.onCommit).not.toHaveBeenCalled()
    const [error] = session.onSaveFailed.mock.calls[0] as [Error]
    expect(error.message).toBe('Test Surface section "card" failed to build its patch')
    expect(error.cause).toBe(cause)
  })
})

describe('createSaveSession — publish guards', () => {
  it('settles on the serialized dirty key when array identity no longer guards', () => {
    identity.broken = true
    const surface = makeSurface()
    const { useSaveSession, useSection } = surface
    const renders = { count: 0 }
    // Reads the session, so every published change re-renders it with a fresh array; without the
    // dirty-key guard each re-render republishes and the loop never ends.
    function Churning() {
      renders.count += 1
      useSaveSession()
      useSection({
        id: 'churn',
        tab: 'alpha',
        dirtyFields: ['one', 'two'].slice(),
        getContribution: () => 'churn',
        reset: () => {},
      })
      if (renders.count > 25) throw new Error(`publish loop: ${renders.count} renders`)
      return null
    }

    const session = mountSession([], { surface, extra: <Churning /> })

    expect(renders.count).toBeLessThanOrEqual(3)
    expect(session.api().snapshot.dirtyFields).toEqual(['one', 'two'])
  })
})
