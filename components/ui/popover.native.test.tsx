// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Popover, PopoverContent } from './popover'

const back = vi.hoisted(() => ({ handlers: [] as (() => boolean)[] }))
const root = vi.hoisted(() => ({ onOpenChange: vi.fn() }))

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
    BackHandler: {
      addEventListener: (_event: string, handler: () => boolean) => {
        back.handlers.push(handler)
        return { remove: () => back.handlers.splice(back.handlers.indexOf(handler), 1) }
      },
    },
  }
})

// The library's native popover, as far as Back goes: its Content subscribes once as it mounts, and
// its listener closes the popover and consumes the press.
vi.mock('@rn-primitives/popover', async () => {
  const { createContext, useContext, useEffect, useState } = await import('react')
  const { BackHandler } = await import('react-native')
  const Context = createContext<{ open: boolean; close: () => void }>({
    open: false,
    close: () => {},
  })
  return {
    Root: ({ children }: { children: ReactNode }) => {
      const [open, setOpen] = useState(true)
      const close = () => {
        setOpen(false)
        root.onOpenChange(false)
      }
      return <Context.Provider value={{ open, close }}>{children}</Context.Provider>
    },
    Portal: ({ children }: { children: ReactNode }) => (useContext(Context).open ? children : null),
    Overlay: ({ children }: { children: ReactNode }) => children,
    Content: () => {
      const { close } = useContext(Context)
      useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
          close()
          return true
        })
        return () => sub.remove()
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount, as the library does
      }, [])
      return <div role="dialog" />
    },
    useRootContext: () => ({ triggerPosition: null }),
  }
})
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children: ReactNode }) => children },
  FadeIn: { duration: () => ({}) },
  FadeOut: {},
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return { TextClassContext: createContext<string | undefined>(undefined) }
})

// BackHandler runs the latest registration first and stops at the first `true`.
function pressBack(): boolean {
  return [...back.handlers].reverse().some((handler) => handler())
}

function popover(dismissable?: boolean) {
  return (
    <Popover ariaLabel="">
      <PopoverContent dismissable={dismissable} />
    </Popover>
  )
}

beforeEach(() => {
  vi.stubGlobal('__DEV__', false)
  back.handlers.length = 0
  root.onOpenChange.mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a native popover and Android back', () => {
  it('closes on back by default', () => {
    render(popover())

    expect(pressBack()).toBe(true)
    expect(root.onOpenChange.mock.calls).toEqual([[false]])
  })

  it('stays open, swallowing back, when it opens held', () => {
    render(popover(false))

    expect(pressBack()).toBe(true)
    expect(root.onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('stays open on back once held after it opened, and closes again once let go', () => {
    const { rerender } = render(popover())

    rerender(popover(false))
    expect(pressBack()).toBe(true)
    expect(root.onOpenChange).not.toHaveBeenCalled()

    rerender(popover(true))
    expect(pressBack()).toBe(true)
    expect(root.onOpenChange.mock.calls).toEqual([[false]])
  })
})
