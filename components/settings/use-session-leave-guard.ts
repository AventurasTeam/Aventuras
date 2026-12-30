import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard'

import type { SaveSessionApi } from './save-session-core'

/**
 * A settings route's guard over Back, a window close and a reload. Armed by `holdsLeave`, not by
 * unsaved fields: a draft put back while its save is out reads clean, and a leave must still ask.
 */
export function useSessionLeaveGuard({
  holdsLeave,
  requestLeave,
}: Pick<SaveSessionApi<string>, 'holdsLeave' | 'requestLeave'>): void {
  useUnsavedChangesGuard(holdsLeave, requestLeave)
}
