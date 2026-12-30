import { createSignal } from '@/lib/diagnostics'

const rewritten = createSignal<[branchId: string]>(
  'action_layer.log_rewritten_listener_failed',
  (branchId) => ({ branchId }),
)

/** Hears each commit that rewrote a branch's log (reversal, redo, journal write-back). */
export const onLogRewritten = rewritten.on

/**
 * Fired after each commit that rewrites a branch's log; not on the barrel. A listener's throw is
 * logged, not rethrown.
 */
export const logRewritten = rewritten.raise
