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
  useNavigation: () => ({ dispatch: navigation.dispatch }),
  useRoute: () => ({ key: 'route' }),
  usePreventRemove: (prevented: boolean, remove: (event: RemoveEvent) => void) => {
    navigation.prevented = prevented
    navigation.remove = remove
  },
}))

afterEach(cleanup)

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
  classifyError: () => 'failed',
})

it('holds a Back over a draft put back while its save is out, until that ends', async () => {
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
  expect(navigation.prevented).toBe(true)

  const back = { type: 'GO_BACK' }
  act(() => navigation.remove({ data: { action: back } }))
  expect(held.session!.pendingLeave).toBe(true)
  expect(navigation.dispatch).not.toHaveBeenCalled()

  await act(async () => {
    gate.reject(new Error('disk full'))
    await saving
  })
  expect(navigation.dispatch).toHaveBeenCalledExactlyOnceWith(back)
  expect(navigation.prevented).toBe(false)
})
