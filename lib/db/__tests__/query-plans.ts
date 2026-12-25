import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

import { drizzle } from 'drizzle-orm/sqlite-proxy'

import { dbSchema } from '../schema'
import type { DbCtx } from '../types'
import { makeBatchCallback, makeCallback } from './test-db'

export type PlannedQuery = { sql: string; params: unknown[]; plan: readonly string[] }

function planOf(sqlite: DatabaseSync, sql: string, params: unknown[]): string[] {
  const steps = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(params as SQLInputValue[])) as {
    detail: string
  }[]
  return steps.map((step) => step.detail)
}

/** Runs `run` on a db over `sqlite`; returns each query it issued with its EXPLAIN QUERY PLAN. */
export async function plannedQueries(
  sqlite: DatabaseSync,
  run: (db: DbCtx['db']) => Promise<unknown>,
): Promise<PlannedQuery[]> {
  const planned: PlannedQuery[] = []
  const note = (sql: string, params: unknown[]): void => {
    planned.push({ sql, params, plan: planOf(sqlite, sql, params) })
  }
  const query = makeCallback(sqlite)
  const batch = makeBatchCallback(sqlite)
  const db = drizzle(
    async (sql, params, method) => {
      note(sql, params)
      return query(sql, params, method)
    },
    async (queries) => {
      for (const { sql, params } of queries) note(sql, params)
      return batch(queries)
    },
    { schema: dbSchema },
  )
  await run(db)
  return planned
}
