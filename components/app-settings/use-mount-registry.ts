import { useState } from 'react'

type MountWaiter<T> = { resolve: (value: T | null) => void; timer: ReturnType<typeof setTimeout> }

export type MountRegistry<T> = {
  /**
   * One cached ref callback per id while attached: a fresh one each render would detach and
   * reattach every mount.
   */
  refFor: (id: string) => (value: T) => () => void
  get: (id: string) => T | undefined
  /** The value once mounted; null after the registry's wait, or when a later wait replaces it. */
  waitFor: (id: string) => Promise<T | null>
  mounted: () => [string, T][]
}

function createMountRegistry<T>(waitMs: number): MountRegistry<T> {
  const values = new Map<string, T>()
  const refs = new Map<string, (value: T) => () => void>()
  const waiters = new Map<string, MountWaiter<T>>()

  const refFor = (id: string) => {
    const cached = refs.get(id)
    if (cached !== undefined) return cached
    const ref = (value: T) => {
      values.set(id, value)
      const waiter = waiters.get(id)
      if (waiter !== undefined) {
        waiters.delete(id)
        clearTimeout(waiter.timer)
        waiter.resolve(value)
      }
      return () => {
        if (values.get(id) === value) values.delete(id)
        if (refs.get(id) === ref) refs.delete(id)
      }
    }
    refs.set(id, ref)
    return ref
  }

  const waitFor = (id: string) =>
    new Promise<T | null>((resolve) => {
      const mounted = values.get(id)
      if (mounted !== undefined) {
        resolve(mounted)
        return
      }
      const previous = waiters.get(id)
      if (previous !== undefined) {
        clearTimeout(previous.timer)
        previous.resolve(null)
      }
      const timer = setTimeout(() => {
        waiters.delete(id)
        resolve(null)
      }, waitMs)
      waiters.set(id, { resolve, timer })
    })

  return {
    refFor,
    get: (id) => values.get(id),
    waitFor,
    mounted: () => [...values.entries()],
  }
}

/**
 * Values their ref callbacks attach, by id: one registry for the component's life, which reads
 * `waitMs` once.
 */
export function useMountRegistry<T>(waitMs: number): MountRegistry<T> {
  const [registry] = useState(() => createMountRegistry<T>(waitMs))
  return registry
}
