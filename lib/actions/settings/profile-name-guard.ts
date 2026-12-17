import { sql, type SQL } from 'drizzle-orm'

import { appSettings, type ModelProfile } from '@/lib/db'

import { ProfileNameTakenError } from './errors'
import { jsonArg } from './json-write'
import type { BatchGuard } from './persist'

/** A profile a batch leaves under `name`: renamed, or added under a fresh id. */
export type NamedProfile = { readonly id: string; readonly name: string }

// SQLite's lower() and trim() fold ASCII case and spaces only, so every pair they call equal the
// tab's toLowerCase/trim comparison does too: the refusal below always finds what the SQL refused.
function folded(name: SQL): SQL {
  return sql`lower(trim(${name}))`
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/**
 * Refuses a batch that leaves a named profile under a name another profile has, trimmed and
 * ignoring case: `ProfileNameTakenError`. Judges the names the writes leave, so a swap within one
 * batch lands; a clash among profiles the batch doesn't name is left alone.
 */
export function profileNameGuard(named: readonly NamedProfile[]): BatchGuard {
  const ids = named.map((profile) => profile.id)
  return {
    at: 'after',
    violated: sql`EXISTS (
      SELECT 1 FROM json_each(${appSettings.profiles}) mine
      JOIN json_each(${appSettings.profiles}) other
        ON json_extract(other.value, '$.id') IS NOT json_extract(mine.value, '$.id')
        AND ${folded(sql`json_extract(other.value, '$.name')`)}
          = ${folded(sql`json_extract(mine.value, '$.name')`)}
      WHERE json_extract(mine.value, '$.id') IN (SELECT value FROM json_each(${jsonArg(ids)})))`,
    refusal: (row) => {
      const nameOf = new Map(named.map((profile) => [profile.id, profile.name]))
      const left = row.profiles.map((profile: ModelProfile) => ({
        id: profile.id,
        name: nameOf.get(profile.id) ?? profile.name,
      }))
      const taken = named.filter((mine) =>
        left.some((other) => other.id !== mine.id && sameName(other.name, mine.name)),
      )
      return taken.length === 0
        ? null
        : (options) =>
            new ProfileNameTakenError(
              taken.map((profile) => profile.name),
              options,
            )
    },
  }
}
