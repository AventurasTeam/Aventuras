// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { usePinDirtyTab } from './use-pin-dirty-tab'

type Tab = 'providers' | 'profiles'
type PinProps = { isDirty: boolean; selectedTab: Tab | null; activeTab: Tab | null }

const CLEAN_DESKTOP: PinProps = { isDirty: false, selectedTab: null, activeTab: 'providers' }
const DIRTY_DESKTOP: PinProps = { ...CLEAN_DESKTOP, isDirty: true }

function mountPin(initialProps: PinProps) {
  const selectTab = vi.fn<(id: Tab) => void>()
  const view = renderHook((props: PinProps) => usePinDirtyTab({ ...props, selectTab }), {
    initialProps,
  })
  return { selectTab, rerender: (props: PinProps) => view.rerender(props) }
}

afterEach(() => cleanup())

describe('usePinDirtyTab', () => {
  it('selects the tab shown by default when the session turns dirty', () => {
    const pin = mountPin(CLEAN_DESKTOP)
    expect(pin.selectTab).not.toHaveBeenCalled()

    pin.rerender(DIRTY_DESKTOP)

    expect(pin.selectTab).toHaveBeenCalledExactlyOnceWith('providers')
  })

  it('fires on the transition only, not on later dirty renders', () => {
    const pin = mountPin(CLEAN_DESKTOP)
    pin.rerender(DIRTY_DESKTOP)
    pin.rerender(DIRTY_DESKTOP)
    pin.rerender({ isDirty: true, selectedTab: null, activeTab: 'profiles' })

    expect(pin.selectTab).toHaveBeenCalledTimes(1)
  })

  it('fires again when the session turns dirty again with nothing selected', () => {
    const pin = mountPin(CLEAN_DESKTOP)
    pin.rerender(DIRTY_DESKTOP)
    pin.rerender(CLEAN_DESKTOP)
    pin.rerender(DIRTY_DESKTOP)

    expect(pin.selectTab).toHaveBeenCalledTimes(2)
  })

  it('leaves a selected tab alone', () => {
    const pin = mountPin({ isDirty: false, selectedTab: 'profiles', activeTab: 'profiles' })
    pin.rerender({ isDirty: true, selectedTab: 'profiles', activeTab: 'profiles' })

    expect(pin.selectTab).not.toHaveBeenCalled()
  })

  it('does nothing on phone, where no tab is shown until one is picked', () => {
    const pin = mountPin({ isDirty: false, selectedTab: null, activeTab: null })
    pin.rerender({ isDirty: true, selectedTab: null, activeTab: null })

    expect(pin.selectTab).not.toHaveBeenCalled()
  })

  it('pins the tab last shown when the layout turns phone in the render that turns it dirty', () => {
    const pin = mountPin(CLEAN_DESKTOP)
    pin.rerender({ isDirty: true, selectedTab: null, activeTab: null })

    expect(pin.selectTab).toHaveBeenCalledExactlyOnceWith('providers')
  })

  it('does nothing on phone after a visited tab is left for the list', () => {
    const pin = mountPin({ isDirty: false, selectedTab: null, activeTab: null })
    pin.rerender({ isDirty: false, selectedTab: 'profiles', activeTab: 'profiles' })
    pin.rerender({ isDirty: false, selectedTab: null, activeTab: null })
    pin.rerender({ isDirty: true, selectedTab: null, activeTab: null })

    expect(pin.selectTab).not.toHaveBeenCalled()
  })

  it('does nothing when the layout turned phone a render before the session turns dirty', () => {
    const pin = mountPin(CLEAN_DESKTOP)
    pin.rerender({ isDirty: false, selectedTab: null, activeTab: null })
    pin.rerender({ isDirty: true, selectedTab: null, activeTab: null })

    expect(pin.selectTab).not.toHaveBeenCalled()
  })

  it('pins a session already dirty at its first render', () => {
    const pin = mountPin(DIRTY_DESKTOP)

    expect(pin.selectTab).toHaveBeenCalledExactlyOnceWith('providers')
  })
})
