// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useUnsavedChangesGuard } from './use-unsaved-changes-guard'

const navigation = vi.hoisted(() => ({
  callback: null as null | ((event: { data: { action: unknown } }) => void),
  dispatch: vi.fn<(action: unknown) => void>(),
  preventRemove: false,
  routes: [] as { key: string }[],
}))

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    dispatch: navigation.dispatch,
    getState: () => ({ routes: navigation.routes }),
  }),
  useRoute: () => ({ key: 'route' }),
  usePreventRemove: (
    preventRemove: boolean,
    callback: (event: { data: { action: unknown } }) => void,
  ) => {
    navigation.preventRemove = preventRemove
    navigation.callback = callback
  },
}))

type Listener = () => void

function stubBridge() {
  const closeListeners = new Set<Listener>()
  const reloadListeners = new Set<Listener>()
  const bridge = {
    platform: 'linux' as NodeJS.Platform,
    osVersion: '6.8.0',
    revealDbFile: vi.fn(() => Promise.resolve()),
    setCloseGuard: vi.fn(),
    confirmClose: vi.fn(),
    onCloseRequested: vi.fn((cb: Listener) => {
      closeListeners.add(cb)
      return () => closeListeners.delete(cb)
    }),
    confirmReload: vi.fn(),
    onReloadRequested: vi.fn((cb: Listener) => {
      reloadListeners.add(cb)
      return () => reloadListeners.delete(cb)
    }),
    onMainLog: vi.fn(() => () => {}),
  }
  window.native = bridge
  return {
    ...bridge,
    requestClose: () => closeListeners.forEach((cb) => cb()),
    requestReload: () => reloadListeners.forEach((cb) => cb()),
    get armed() {
      const calls = bridge.setCloseGuard.mock.calls
      return calls.length > 0 ? calls[calls.length - 1][0] : undefined
    },
  }
}

function Guard({ dirty, requestLeave }: { dirty: boolean; requestLeave: (p: () => void) => void }) {
  useUnsavedChangesGuard(dirty, requestLeave)
  return null
}

beforeEach(() => {
  navigation.routes = [{ key: 'beneath' }, { key: 'route' }]
})

afterEach(() => {
  cleanup()
  delete window.native
  navigation.callback = null
  navigation.preventRemove = false
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('useUnsavedChangesGuard', () => {
  it('routes navigator removal through requestLeave and replays the captured action', () => {
    const requestLeave = vi.fn<(proceed: () => void) => void>()
    render(<Guard dirty requestLeave={requestLeave} />)

    expect(navigation.preventRemove).toBe(true)
    const action = { type: 'GO_BACK', source: 'story-settings-route' }
    act(() => navigation.callback?.({ data: { action } }))

    expect(requestLeave).toHaveBeenCalledTimes(1)
    expect(navigation.dispatch).not.toHaveBeenCalled()

    act(() => requestLeave.mock.calls[0]![0]())
    expect(navigation.dispatch).toHaveBeenCalledWith(action)
  })

  // Two quick Backs queue two pops, and a replayed one names no route: it takes whatever is on top.
  it('drops a second queued pop once the first has taken its route off the stack', () => {
    navigation.dispatch.mockImplementation(() => {
      navigation.routes = navigation.routes.slice(0, -1)
    })
    const leaves: (() => void)[] = []
    render(<Guard dirty requestLeave={(proceed) => leaves.push(proceed)} />)
    const action = { type: 'GO_BACK' }
    act(() => navigation.callback?.({ data: { action } }))
    act(() => navigation.callback?.({ data: { action } }))
    expect(leaves).toHaveLength(2)

    act(() => leaves.forEach((proceed) => proceed()))
    expect(navigation.dispatch).toHaveBeenCalledTimes(1)
    expect(navigation.routes).toEqual([{ key: 'beneath' }])
  })

  it('does not prevent navigator removal while the surface is clean', () => {
    render(<Guard dirty={false} requestLeave={vi.fn()} />)

    expect(navigation.preventRemove).toBe(false)
  })

  it('arms the window guard only while a surface is dirty', () => {
    const bridge = stubBridge()
    const view = render(<Guard dirty={false} requestLeave={vi.fn()} />)
    expect(bridge.armed).toBe(false)

    view.rerender(<Guard dirty requestLeave={vi.fn()} />)
    expect(bridge.armed).toBe(true)

    view.rerender(<Guard dirty={false} requestLeave={vi.fn()} />)
    expect(bridge.armed).toBe(false)
  })

  // expo-router keeps a pushed-under screen mounted, so two surfaces can hold
  // the guard at once. `setCloseGuard` is one boolean per window, so a clean
  // second surface used to disarm a first that still had unsaved work.
  it('stays armed while another surface is still dirty', () => {
    const bridge = stubBridge()
    const view = render(
      <>
        <Guard dirty requestLeave={vi.fn()} />
        <Guard dirty requestLeave={vi.fn()} />
      </>,
    )
    expect(bridge.armed).toBe(true)

    view.rerender(
      <>
        <Guard dirty requestLeave={vi.fn()} />
        <Guard dirty={false} requestLeave={vi.fn()} />
      </>,
    )
    expect(bridge.armed).toBe(true)
  })

  it('asks every dirty surface before confirming the close', () => {
    const bridge = stubBridge()
    const first = vi.fn((proceed: () => void) => proceed())
    const second = vi.fn((proceed: () => void) => proceed())
    render(
      <>
        <Guard dirty requestLeave={first} />
        <Guard dirty requestLeave={second} />
      </>,
    )

    bridge.requestClose()

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(bridge.confirmClose).toHaveBeenCalledTimes(1)
  })

  it('leaves the window open when a surface cancels', () => {
    const bridge = stubBridge()
    const cancels = vi.fn(() => {})
    const later = vi.fn((proceed: () => void) => proceed())
    render(
      <>
        <Guard dirty requestLeave={cancels} />
        <Guard dirty requestLeave={later} />
      </>,
    )

    bridge.requestClose()

    expect(cancels).toHaveBeenCalledTimes(1)
    expect(later).not.toHaveBeenCalled()
    expect(bridge.confirmClose).not.toHaveBeenCalled()
    expect(bridge.armed).toBe(true)
  })

  it('falls back to beforeunload when no desktop bridge is present', () => {
    const add = vi.spyOn(window, 'addEventListener')
    render(<Guard dirty requestLeave={vi.fn()} />)

    expect(add).toHaveBeenCalledWith('beforeunload', expect.any(Function))
  })

  // Electron has no unload prompt of its own — the renderer must prevent it so
  // main gets `will-prevent-unload`, or Ctrl-R on a dirty surface reloads through.
  it('prevents the unload itself on the desktop bridge while dirty', () => {
    stubBridge()
    const view = render(<Guard dirty requestLeave={vi.fn()} />)

    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)

    view.rerender(<Guard dirty={false} requestLeave={vi.fn()} />)
    const later = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(later)
    expect(later.defaultPrevented).toBe(false)
  })

  it('keeps preventing the unload while another surface is still dirty', () => {
    stubBridge()
    const view = render(
      <>
        <Guard dirty requestLeave={vi.fn()} />
        <Guard dirty requestLeave={vi.fn()} />
      </>,
    )
    view.rerender(
      <>
        <Guard dirty requestLeave={vi.fn()} />
        <Guard dirty={false} requestLeave={vi.fn()} />
      </>,
    )
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('asks every dirty surface before confirming a reload, and never confirms the close', () => {
    const bridge = stubBridge()
    const first = vi.fn((proceed: () => void) => proceed())
    const second = vi.fn((proceed: () => void) => proceed())
    render(
      <>
        <Guard dirty requestLeave={first} />
        <Guard dirty requestLeave={second} />
      </>,
    )

    bridge.requestReload()

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(bridge.confirmReload).toHaveBeenCalledTimes(1)
    expect(bridge.confirmClose).not.toHaveBeenCalled()
  })

  it('leaves the page in place when a surface cancels the reload', () => {
    const bridge = stubBridge()
    const cancels = vi.fn(() => {})
    render(<Guard dirty requestLeave={cancels} />)

    bridge.requestReload()

    expect(cancels).toHaveBeenCalledTimes(1)
    expect(bridge.confirmReload).not.toHaveBeenCalled()
    expect(bridge.armed).toBe(true)
  })
})
