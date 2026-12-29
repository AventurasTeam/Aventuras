import { messageOf } from '@/lib/thrown'

import type { LogKind } from '../kinds'
import { logger } from './logger'

export type Signal<Args extends unknown[]> = {
  /** Calls the listener on each raise. Returns its unregister. */
  on: (listener: (...args: Args) => void) => () => void
  /** Calls each listener in order. Never throws: a listener's throw is logged, the next still runs. */
  raise: (...args: Args) => void
  /** Drops every listener. */
  reset: () => void
}

/** A list of listeners. One's throw is logged at `error` as `kind`, with what `fieldsOf` returns. */
export function createSignal<Args extends unknown[] = []>(
  kind: LogKind,
  fieldsOf?: (...args: Args) => Record<string, unknown>,
): Signal<Args> {
  // One entry per registration, so a function registered twice unregisters one at a time.
  const registrations = new Set<{ readonly listener: (...args: Args) => void }>()
  return {
    on: (listener) => {
      const registration = { listener }
      registrations.add(registration)
      return () => {
        registrations.delete(registration)
      }
    },
    raise: (...args) => {
      // A copy: a listener may register or unregister as it runs.
      for (const { listener } of [...registrations]) {
        try {
          listener(...args)
        } catch (error) {
          logger.error(kind, { ...fieldsOf?.(...args), error: messageOf(error) })
        }
      }
    },
    reset: () => registrations.clear(),
  }
}
