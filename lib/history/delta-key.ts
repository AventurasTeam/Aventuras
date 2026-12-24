import type { Delta } from '@/lib/db'

/** A delta's identity across branches: a fork's copies keep their ids. */
export function deltaRowKey(delta: Pick<Delta, 'branchId' | 'id'>): string {
  return `${delta.branchId}:${delta.id}`
}
