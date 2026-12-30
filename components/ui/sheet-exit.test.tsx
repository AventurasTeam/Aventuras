// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useContext, useImperativeHandle, type ReactNode, type Ref, type RefObject } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '@/lib/themes'

import { LayerExitContext } from './layer-exit'
import { Sheet, SheetContent } from './sheet'

type ModalHandle = { present: () => void; dismiss: () => void }
type ModalProps = {
  ref?: Ref<ModalHandle>
  children: ReactNode
  onChange: (index: number) => void
  onDismiss: () => void
}

const modal = vi.hoisted(() => ({ dismiss: vi.fn(), props: null as ModalProps | null }))

// A stand-in for gorhom's modal, driven by the test: `onChange(0)` ends its opening, `onDismiss`
// its exit.
vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetModal: function FakeModal(props: ModalProps) {
    modal.props = props
    useImperativeHandle(props.ref, () => ({ present: () => {}, dismiss: modal.dismiss }))
    return props.children
  },
}))
vi.mock('@rn-primitives/dialog', async () => {
  const { createContext, useContext } = await import('react')
  const Root = createContext({ open: false, onOpenChange: (_open: boolean) => {} })
  type RootProps = { children: ReactNode; open: boolean; onOpenChange?: (open: boolean) => void }
  return {
    // rn-primitives' controlled setter: silent when its own render already held that value.
    Root: ({ children, open, onOpenChange }: RootProps) => (
      <Root.Provider
        value={{ open, onOpenChange: (next) => void (next !== open && onOpenChange?.(next)) }}
      >
        {children}
      </Root.Provider>
    ),
    useRootContext: () => useContext(Root),
    Portal: ({ children }: { children: ReactNode }) => children,
    Overlay: () => null,
    Title: () => null,
    Content: ({ children }: { children: ReactNode }) => children,
  }
})
vi.mock('@rn-primitives/slot', () => ({}))
vi.mock('react-native-keyboard-controller', () => ({}))
vi.mock('react-native-reanimated', () => ({
  FadeIn: { duration: () => undefined },
  FadeOut: undefined,
  SlideInRight: { duration: () => undefined },
  SlideOutRight: undefined,
}))
vi.mock('@/components/ui/native-only-animated-view', () => ({
  NativeOnlyAnimatedView: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('react-native-screens', () => ({}))

vi.stubGlobal('__DEV__', false)

let leaving: RefObject<boolean> | null = null

function Probe() {
  leaving = useContext(LayerExitContext)
  return null
}

const onOpenChange = vi.fn()

function sheet(open: boolean, anchor: 'bottom' | 'right' = 'bottom') {
  return (
    <ThemeProvider>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent anchor={anchor}>
          <Probe />
        </SheetContent>
      </Sheet>
    </ThemeProvider>
  )
}

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

afterEach(() => {
  cleanup()
  modal.dismiss.mockReset()
  onOpenChange.mockReset()
})

describe('a bottom Sheet’s word to the fields in it', () => {
  it('says that it is leaving from its dismissal until it is gone', async () => {
    const { rerender } = render(sheet(true))
    await tick()
    act(() => modal.props?.onChange(0))
    expect(leaving?.current).toBe(false)

    modal.dismiss.mockImplementation(() => expect(leaving?.current).toBe(true))
    rerender(sheet(false))
    await tick()
    expect(modal.dismiss).toHaveBeenCalledOnce()
    expect(leaving?.current).toBe(true)

    act(() => modal.props?.onDismiss())
    expect(leaving?.current).toBe(false)
  })

  it('says nothing of the kind while it is up, in strict mode either', async () => {
    render(sheet(true), { reactStrictMode: true })
    await tick()
    expect(leaving?.current).toBe(false)
  })

  // gorhom keeps the modal up through an exit of its own then.
  it('says so when its host unmounts it open', async () => {
    const { unmount } = render(sheet(true))
    await tick()
    expect(leaving?.current).toBe(false)
    unmount()
    expect(leaving?.current).toBe(true)
  })

  it('says nothing yet when it closes while it still rises: gorhom hands on until its exit', async () => {
    const { rerender } = render(sheet(true))
    await tick()
    rerender(sheet(false))
    await tick()
    expect(modal.dismiss).not.toHaveBeenCalled()
    expect(leaving?.current).toBe(false)
    act(() => modal.props?.onChange(0))
    expect(modal.dismiss).toHaveBeenCalledOnce()
    expect(leaving?.current).toBe(true)
  })
})

describe('what a bottom Sheet reports once it is gone', () => {
  it('nothing after a close its host asked for, from a callback of the open render either', async () => {
    const { rerender } = render(sheet(true))
    await tick()
    act(() => modal.props?.onChange(0))
    const fromTheOpenRender = modal.props?.onDismiss
    rerender(sheet(false))
    await tick()
    expect(modal.dismiss).toHaveBeenCalledOnce()

    act(() => fromTheOpenRender?.())
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  // gorhom ends the person's close through the callback of the render it began in; the host's
  // close of a sheet that still rises is held, so it never becomes a dismissal of our own.
  it('nothing when its host closed it too, while the person’s close was under way', async () => {
    const { rerender } = render(sheet(true))
    await tick()
    const fromWhenTheCloseBegan = modal.props?.onDismiss
    rerender(sheet(false))
    await tick()
    expect(modal.dismiss).not.toHaveBeenCalled()

    act(() => fromWhenTheCloseBegan?.())
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('the close, when its host reopened while the person’s exit ran', async () => {
    const { rerender } = render(sheet(true))
    await tick()
    rerender(sheet(false))
    await tick()
    const fromWhenTheCloseBegan = modal.props?.onDismiss
    rerender(sheet(true))
    await tick()

    act(() => fromWhenTheCloseBegan?.())
    expect(onOpenChange.mock.calls).toEqual([[false]])
  })

  it('the close that a drag or the scrim made', async () => {
    render(sheet(true))
    await tick()
    act(() => modal.props?.onChange(0))
    act(() => modal.props?.onDismiss())
    expect(onOpenChange.mock.calls).toEqual([[false]])
  })
})

describe('a right-anchored Sheet', () => {
  it('has no word for its fields: it is a Dialog, whose portal hands on to its end', async () => {
    leaving = { current: true }
    render(sheet(true, 'right'))
    await tick()
    expect(leaving).toBeNull()
  })
})
