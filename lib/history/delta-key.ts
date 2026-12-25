import type { Delta } from '@/lib/db'

/** Not a plain string, so that a bare delta id can't look one up. */
export type DeltaRowKey = `${string}:${string}`

/** A delta's identity across branches: a fork's copies keep their ids. */
export function deltaRowKey(delta: Pick<Delta, 'branchId' | 'id'>): DeltaRowKey {
  return `${delta.branchId}:${delta.id}`
}
