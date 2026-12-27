import { ACTION_EXCERPT_LENGTH } from '@/lib/probe'
import { oneLine } from '@/lib/text'

/** A capture's stored action excerpt as one line, ending in `…` when the writer's cap cut it. */
export function excerptLabel(stored: string): string {
  const line = oneLine(stored)
  if (line === '') return ''
  // The stored value's code points: collapsing whitespace shortens a cut excerpt under the cap.
  return Array.from(stored).length >= ACTION_EXCERPT_LENGTH ? `${line}…` : line
}
