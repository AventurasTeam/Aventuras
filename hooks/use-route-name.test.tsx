// @vitest-environment jsdom
import { NavigationRouteContext } from '@react-navigation/native'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useRouteName, useRouteParams } from './use-route-name'

// Stubbed at the module boundary: importing the real package reaches react-native's Flow
// source, which the unit project's bundler cannot parse. Only the context is needed.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationRouteContext: createContext<unknown>(undefined) }
})

function Probe() {
  return <span data-testid="route">{useRouteName() ?? 'none'}</span>
}

function ParamsProbe() {
  return <span data-testid="params">{JSON.stringify(useRouteParams() ?? null)}</span>
}

afterEach(cleanup)

describe('useRouteName', () => {
  it('reads undefined outside a navigator, where useRoute would throw', () => {
    const { getByTestId } = render(<Probe />)
    expect(getByTestId('route').textContent).toBe('none')
  })

  it("reads the calling screen's route name inside one", () => {
    const { getByTestId } = render(
      <NavigationRouteContext.Provider value={{ key: 'settings-1', name: 'settings/index' }}>
        <Probe />
      </NavigationRouteContext.Provider>,
    )
    expect(getByTestId('route').textContent).toBe('settings/index')
  })
})

describe('useRouteParams', () => {
  it('reads undefined outside a navigator, where useRoute would throw', () => {
    const { getByTestId } = render(<ParamsProbe />)
    expect(getByTestId('params').textContent).toBe('null')
  })

  it("reads the calling screen's params inside one", () => {
    const { getByTestId } = render(
      <NavigationRouteContext.Provider
        value={{ key: 'world-1', name: 'world/[branchId]', params: { branchId: 'br_1' } }}
      >
        <ParamsProbe />
      </NavigationRouteContext.Provider>,
    )
    expect(getByTestId('params').textContent).toBe('{"branchId":"br_1"}')
  })

  it('reads undefined on a screen with no params', () => {
    const { getByTestId } = render(
      <NavigationRouteContext.Provider value={{ key: 'home-1', name: 'index' }}>
        <ParamsProbe />
      </NavigationRouteContext.Provider>,
    )
    expect(getByTestId('params').textContent).toBe('null')
  })
})
