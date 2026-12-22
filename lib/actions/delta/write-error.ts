import { messageOf } from '@/lib/thrown'

/** A row a delta's transaction was to write: an action's target, or a row its delete cascades to. */
export type PreparedTarget = { readonly table: string; readonly id: string }

/** The transaction refused a delta's writes. Its message is the cause's, which callers log as is. */
export class DeltaWriteError extends Error {
  readonly targets: readonly PreparedTarget[]
  constructor(cause: unknown, targets: readonly PreparedTarget[]) {
    super(messageOf(cause), { cause })
    this.name = 'DeltaWriteError'
    this.targets = targets
  }
}
