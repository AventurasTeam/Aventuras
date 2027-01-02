// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'

import { useLandingSignal } from './use-landing-signal'

/** What the pane calls when the user does something, per landing still heard. */
const heard = new Set<() => void>()
const PANE: SettingsPaneScroll = {
  scrollIntoView: () => {},
  onUserAct: (act, signal) => {
    heard.add(act)
    signal.addEventListener('abort', () => heard.delete(act))
  },
}
const userActs = () => [...heard].forEach((act) => act())

function mount() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SettingsPaneScrollContext.Provider value={PANE}>{children}</SettingsPaneScrollContext.Provider>
  )
  const view = renderHook(({ active }) => useLandingSignal(active), {
    initialProps: { active: true },
    wrapper,
  })
  return {
    begin: () => view.result.current(),
    showTab: (active: boolean) => view.rerender({ active }),
    unmount: view.unmount,
  }
}

afterEach(() => {
  cleanup()
  heard.clear()
})

describe('useLandingSignal', () => {
  it('ends a landing on a user act, and hears no more for it', () => {
    const tab = mount()
    const signal = tab.begin()
    expect(signal.aborted).toBe(false)

    userActs()

    expect(signal.aborted).toBe(true)
    expect(heard.size).toBe(0)
  })

  it('ends the landing under way as another begins, which then lands alone', () => {
    const tab = mount()
    const first = tab.begin()

    const second = tab.begin()

    expect(first.aborted).toBe(true)
    expect(second.aborted).toBe(false)
    expect(heard.size).toBe(1)
  })

  it('ends one as the tab is left, and begins another once it is shown again', () => {
    const tab = mount()
    const left = tab.begin()

    tab.showTab(false)
    expect(left.aborted).toBe(true)

    tab.showTab(true)
    expect(tab.begin().aborted).toBe(false)
  })

  it('leaves nothing listening once the panel is gone', () => {
    const tab = mount()
    const signal = tab.begin()

    tab.unmount()

    expect(signal.aborted).toBe(true)
    expect(heard.size).toBe(0)
  })
})
