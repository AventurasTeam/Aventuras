import {
  useHeldEditsCore,
  type HeldEdits,
  type HeldEditsRules,
} from '@/components/settings/use-held-edits'

import { useStorySettingsSaveSession } from './save-session'

export { pickKeys, type HeldEditsRules } from '@/components/settings/use-held-edits'

/** `useHeldEditsCore` under Story Settings' save session. */
export function useHeldEdits<T extends object>(stored: T, rules?: HeldEditsRules<T>): HeldEdits<T> {
  const { saving } = useStorySettingsSaveSession()
  return useHeldEditsCore(stored, saving, rules)
}
