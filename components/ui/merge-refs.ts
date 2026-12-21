import type { Ref, RefCallback } from 'react'

/**
 * One ref callback feeding every ref. It returns a cleanup, so React calls that on detach instead
 * of `null`: a callback's own cleanup runs, a callback without one gets `null`, an object empties.
 */
export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
  return (node) => {
    const detaches = refs.map((ref) => {
      if (typeof ref === 'function') {
        const cleanup = ref(node)
        return typeof cleanup === 'function' ? cleanup : () => ref(null)
      }
      if (ref != null) ref.current = node
      return () => {
        if (ref != null) ref.current = null
      }
    })
    return () => {
      for (const detach of detaches) detach()
    }
  }
}
