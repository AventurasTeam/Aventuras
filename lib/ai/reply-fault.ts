import { z } from 'zod'

import { messageOf } from '@/lib/thrown'

/** Each issue as its field path and fault, on one line; an issue of the whole value has no path. */
export function issuesText(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map(({ path, message }) => {
      const fault = message.replace(/^Invalid input: /, '')
      return path.length > 0 ? `${path.map(String).join('.')}: ${fault}` : fault
    })
    .join('; ')
}

/** Why a reply couldn't be read, as people read it: a `ZodError`'s own message is its issues' JSON. */
export function replyFaultText(error: unknown): string {
  return error instanceof z.ZodError
    ? `the reply doesn't fit its schema: ${issuesText(error.issues)}`
    : messageOf(error)
}
