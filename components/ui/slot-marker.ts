import { isValidElement, type ReactNode } from 'react'

/**
 * Whether `node` is an element of a component marked with `slot`. Matched on the static marker,
 * not the component's identity: a Fast Refresh gives the module new functions while consumers keep
 * elements of the old ones.
 */
export function hasSlot(node: ReactNode, slot: string): boolean {
  return (
    isValidElement(node) &&
    typeof node.type === 'function' &&
    (node.type as { slot?: unknown }).slot === slot
  )
}
