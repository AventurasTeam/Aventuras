type Candidate = { id: string; title: string; status: string; lastOpenedAt: number | null }

/**
 * The story the Memory probe copy links to: the open one whatever its status, else the most
 * recently opened active one. Gives back the row it was handed, never a copy.
 */
export function activationStory<R extends Candidate>(
  rows: readonly R[],
  openStoryId: string | null,
): R | null {
  if (openStoryId != null) return rows.find((row) => row.id === openStoryId) ?? null
  let latest: R | null = null
  let latestAt = Number.NEGATIVE_INFINITY
  for (const row of rows) {
    if (row.status !== 'active' || row.lastOpenedAt == null) continue
    if (row.lastOpenedAt <= latestAt) continue
    latest = row
    latestAt = row.lastOpenedAt
  }
  return latest
}
