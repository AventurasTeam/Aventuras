import { createContext, type RefObject } from 'react'

/**
 * From a layer whose portal hands children on late (gorhom's): reads true once it is leaving and
 * hands them nothing new. On web, its being there at all is what turns the text sync on.
 */
export const LayerExitContext = createContext<RefObject<boolean> | null>(null)
