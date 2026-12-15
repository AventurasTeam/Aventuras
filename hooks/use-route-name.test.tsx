// @vitest-environment jsdom
import { NavigationRouteContext } from '@react-navigation/native'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useRouteName } from './use-route-name'

// Stubbed at the module boundary: importing the real package reaches react-native's Flow
// source, which the unit project's bundler cannot parse. Only the context is needed.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationRouteContext: createContext<unknown>(undefined) }
})

function Probe() {
  return <span data-testid="route">{useRouteName() ?? 'none'}</span>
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
