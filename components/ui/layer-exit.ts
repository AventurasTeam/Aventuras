import { createContext, type RefObject } from 'react'

/** Reads true once a layer is leaving and hands its children no new props; null outside such a layer. */
export const LayerExitContext = createContext<RefObject<boolean> | null>(null)
