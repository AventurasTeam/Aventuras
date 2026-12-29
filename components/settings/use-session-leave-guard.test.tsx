// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { createSaveSession, type SaveSessionApi } from './save-session-core'
import { useSessionLeaveGuard } from './use-session-leave-guard'

type RemoveEvent = { data: { action: unknown } }

const navigation = vi.hoisted(() => ({
  dispatch: vi.fn<(action: unknown) => void>(),
  prevented: false,
  remove: (_event: RemoveEvent): void => {},
}))
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    dispatch: navigation.dispatch,
    getState: () => ({ routes: [{ key: 'route' }] }),
  }),
  useRoute: () => ({ key: 'route' }),
  usePreventRemove: (prevented: boolean, remove: (event: RemoveEvent) => void) => {
    navigation.prevented = prevented
    navigation.remove = remove
  },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

class StaleStoreError extends Error {}

const { SaveSessionProvider, useSaveSession, useSection } = createSaveSession<
  'only',
  string,
  string
>({
  surface: 'Test Surface',
  names: { provider: 'Provider', useSession: 'useSession', useSection: 'useSection' },
  logPrefix: 'action_layer.test_surface',
  tabOrder: () => 0,
  merge: (parts) => parts.map((part) => part.contribution).join('|'),
  classifyError: (error) => (error instanceof StaleStoreError ? 'stale-store' : 'failed'),
})

/** A guarded route whose save is out, its one field put back on the stored value meanwhile. */
function putBackMidSave() {
  const gate = Promise.withResolvers<void>()
  const held: { session: SaveSessionApi<'only'> | null; type: (draft: string) => void } = {
    session: null,
    type: () => {},
  }
  function Route() {
    const session = useSaveSession()
    const [draft, setDraft] = useState('old')
    useSection({
      id: 'card',
      tab: 'only',
      dirtyFields: draft === 'old' ? [] : ['name'],
      getContribution: () => draft,
      reset: () => setDraft('old'),
    })
    useSessionLeaveGuard(session)
    held.session = session
    held.type = setDraft
    return null
  }
  render(
    <SaveSessionProvider onCommit={() => gate.promise}>
      <Route />
    </SaveSessionProvider>,
  )
  expect(navigation.prevented).toBe(false)

  act(() => held.type('new'))
  expect(navigation.prevented).toBe(true)

  let saving: Promise<unknown> = Promise.resolve()
  act(() => {
    saving = held.session!.save()
  })
  act(() => held.type('old'))
  expect(held.session!.snapshot.dirtyFields).toEqual([])
  return {
    session: () => held.session!,
    goBack: (action: unknown) => act(() => navigation.remove({ data: { action } })),
    fail: (error: Error) =>
      act(async () => {
        gate.reject(error)
        await saving
      }),
  }
}

it('holds a Back over a draft put back while its save is out, until that ends', async () => {
  const route = putBackMidSave()
  expect(navigation.prevented).toBe(true)

  const back = { type: 'GO_BACK' }
  route.goBack(back)
  expect(route.session().pendingLeave).toBe(true)
  expect(navigation.dispatch).not.toHaveBeenCalled()

  await route.fail(new Error('disk full'))
  expect(navigation.dispatch).toHaveBeenCalledExactlyOnceWith(back)
  expect(navigation.prevented).toBe(false)
})

// The session reads clean there, and the dialog is still up: a second leave would go past it.
it('stays armed while the dialog over a stale store waits for its answer', async () => {
  const route = putBackMidSave()
  route.goBack({ type: 'GO_BACK' })
  await route.fail(new StaleStoreError())
  expect(route.session().unsavableLeave).toBe(true)
  expect(navigation.prevented).toBe(true)

  act(() => route.session().resolveLeave('cancel'))
  expect(navigation.prevented).toBe(false)
  expect(navigation.dispatch).not.toHaveBeenCalled()
})
