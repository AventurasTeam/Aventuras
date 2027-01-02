import {
  useHeldEditsCore,
  type HeldEdits,
  type HeldEditsRules,
} from '@/components/settings/use-held-edits'

import { useAppSettingsSaveSession } from './save-session'

/** `useHeldEditsCore` under App Settings' save session. */
export function useHeldEdits<T extends object>(stored: T, rules?: HeldEditsRules<T>): HeldEdits<T> {
  const { saving } = useAppSettingsSaveSession()
  return useHeldEditsCore(stored, saving, rules)
}
