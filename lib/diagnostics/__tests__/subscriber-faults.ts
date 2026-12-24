import { afterEach } from 'vitest'

import { __observeSubscriberFaults } from '../core/guard-subscribers'

let faults: unknown[] = []
let allowed = false

/**
 * Fails each test in which a guarded store's subscriber threw. It hears the fault from the guard,
 * so neither a stubbed console nor a burst hides one.
 */
export function failTestsOnSubscriberFaults(): void {
  __observeSubscriberFaults((error) => faults.push(error))
  afterEach(() => {
    const unexpected = allowed ? [] : faults
    faults = []
    allowed = false
    if (unexpected.length === 0) return
    throw new Error(`A guarded store's subscriber threw ${unexpected.length}x in this test`, {
      cause: unexpected[0],
    })
  })
}

/** Lets the running test's subscribers throw: for the guard's own tests. */
export function allowSubscriberFaults(): void {
  allowed = true
}
