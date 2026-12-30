import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react'
import { create } from 'zustand'

import { LayerExitContext } from '../layer-exit'

// As their libraries write them: each hands its children on from a passive effect, @gorhom/portal
// (a bottom Sheet) through a reducer, @rn-primitives/portal (native's Dialog, Popover) through a store.
type Portaled = ReadonlyMap<string, ReactNode>
const SheetPortalContext = createContext<Dispatch<[string, ReactNode]>>(() => {})

function SheetPortalProvider({ children }: { children: ReactNode }) {
  const [portaled, dispatch] = useReducer(
    (all: Portaled, [name, node]: [string, ReactNode]): Portaled => new Map(all).set(name, node),
    new Map(),
  )
  return (
    <SheetPortalContext.Provider value={dispatch}>
      {children}
      {[...portaled].map(([name, node]) => (
        <Fragment key={name}>{node}</Fragment>
      ))}
    </SheetPortalContext.Provider>
  )
}

// Dismissed, gorhom's modal drops what it is handed until it is gone (`handlePortalRender`).
export const sheetLeaving = { current: false }

function SheetPortal({ children }: { children: ReactNode }) {
  const dispatch = useContext(SheetPortalContext)
  const name = useId()
  useEffect(() => {
    if (!sheetLeaving.current) dispatch([name, children])
  }, [dispatch, name, children])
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
export const inSheetsThreeDeep: Layer = ({ children }) =>
  inSheet({ children: inSheet({ children: inSheet({ children }) }) })

/** Work that a slow device does in every commit that hands its children on. */
function Slow({ children }: { children: ReactNode }): ReactNode {
  const until = performance.now() + 20
  while (performance.now() < until);
  return children
}

/** Three Sheets, one from another, whose answer takes far longer than any short timer. */
export const inSlowSheets: Layer = ({ children }) => {
  const inner = inSheet({ children: <Slow>{inSheet({ children })}</Slow> })
  return inSheet({ children: <Slow>{inner}</Slow> })
}
export const inNoLayer: Layer = ({ children }) => children

export const LAYERS: [string, Layer][] = [
  ['a bottom Sheet', inSheet],
  ['a Dialog', inDialog],
  ['a Popover opened from a Sheet', inPopoverOfSheet],
  ['three Sheets, one from another', inSheetsThreeDeep],
  ['no layer', inNoLayer],
]

/** Long enough for every update React has left for later, transitions included. */
export async function rest(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** A screen that streams without a gap: its next update is always queued ahead of a transition. */
export function BusyScreen(): ReactNode {
  const [chunk, setChunk] = useState(0)
  useLayoutEffect(() => {
    const next = setImmediate(() => setChunk((n) => n + 1))
    return () => clearImmediate(next)
  }, [chunk])
  return <span>{chunk}</span>
}
