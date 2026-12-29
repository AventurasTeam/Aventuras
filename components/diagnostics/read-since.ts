import type { QueryClient, QueryFunction, QueryKey } from '@tanstack/react-query'

let stamps = 0

/** Orders reads and writes: each call gives a larger number, where a clock can repeat a time. */
export function stamp(): number {
  stamps += 1
  return stamps
}

// By the cache's own query object, so an entry goes with its query.
const sentAt = new WeakMap<object, number>()

const queryOf = (client: QueryClient, queryKey: QueryKey) =>
  client.getQueryCache().find({ queryKey, exact: true })

/** A query function that notes when each read is sent, for `readSince`. */
export function stamped<Data, Key extends QueryKey>(
  read: (signal: AbortSignal) => Promise<Data>,
): QueryFunction<Data, Key> {
  return ({ client, queryKey, signal }) => {
    const query = queryOf(client, queryKey)
    if (query !== undefined) sentAt.set(query, stamp())
    return read(signal)
  }
}

/**
 * Has the query read again unless a read was sent after `since`, a write's `stamp`. A read in
 * flight lands first: cancelled for a newer one, a read slower than the writes would never land.
 * The query's function must be `stamped`.
 */
export async function readSince(
  client: QueryClient,
  queryKey: QueryKey,
  since: number,
): Promise<void> {
  const isOwed = () => {
    const query = queryOf(client, queryKey)
    return query !== undefined && (sentAt.get(query) ?? 0) <= since
  }
  // The first pass may only join a read sent before the write.
  for (let pass = 0; pass < 2 && isOwed(); pass += 1) {
    await client.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false })
  }
}
