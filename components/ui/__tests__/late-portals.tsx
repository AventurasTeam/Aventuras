import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  type Dispatch,
  type ReactNode,
} from 'react'
import { create } from 'zustand'

import { LayerExitContext } from '../layer-exit'

// As their libraries write them: each hands its children on from a passive effect, @gorhom/portal
// (a bottom Sheet) through a reducer, @rn-primitives/portal (a Dialog, a Popover) through a store.
const SheetPortalContext = createContext<Dispatch<ReactNode>>(() => {})

function SheetPortalProvider({ children }: { children: ReactNode }) {
  const [portaled, dispatch] = useReducer((_: ReactNode, next: ReactNode) => next, null)
  return (
    <SheetPortalContext.Provider value={dispatch}>
      {children}
      {portaled}
    </SheetPortalContext.Provider>
  )
}

// Once its exit starts, gorhom's modal drops what it is handed (`handlePortalRender`).
export const sheetLeaving = { current: false }

function SheetPortal({ children }: { children: ReactNode }) {
  const dispatch = useContext(SheetPortalContext)
  useEffect(() => {
    if (!sheetLeaving.current) dispatch(children)
  }, [dispatch, children])
  return null
}

const useDialogPortal = create<{ portaled: ReactNode }>(() => ({ portaled: null }))

function DialogPortalHost() {
  return useDialogPortal((state) => state.portaled)
}

function DialogPortal({ children }: { children: ReactNode }) {
  useEffect(() => useDialogPortal.setState({ portaled: children }), [children])
  useEffect(() => () => useDialogPortal.setState({ portaled: null }), [])
  return null
}

export function PortalHosts({ children }: { children: ReactNode }) {
  return (
    <SheetPortalProvider>
      {children}
      <DialogPortalHost />
    </SheetPortalProvider>
  )
}

export type Layer = (props: { children: ReactNode }) => ReactNode

export const inSheet: Layer = ({ children }) => (
  <SheetPortal>
    <LayerExitContext.Provider value={sheetLeaving}>{children}</LayerExitContext.Provider>
  </SheetPortal>
)
const inDialog: Layer = ({ children }) => <DialogPortal>{children}</DialogPortal>
const inPopoverOfSheet: Layer = ({ children }) => (
  <SheetPortal>
    <DialogPortal>{children}</DialogPortal>
  </SheetPortal>
)
export const inNoLayer: Layer = ({ children }) => children

export const LAYERS: [string, Layer][] = [
  ['a bottom Sheet', inSheet],
  ['a Dialog', inDialog],
  ['a Popover opened from a Sheet', inPopoverOfSheet],
  ['no layer', inNoLayer],
]

/** Long enough for every update React has left for later, transitions included. */
export async function rest(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 0))
}
