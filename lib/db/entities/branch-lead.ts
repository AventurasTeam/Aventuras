import { and, asc, count, eq, isNull, ne, or } from 'drizzle-orm'

import { logger } from '@/lib/diagnostics'

import { branches } from '../stories/stories.table'
import type { DbCtx, Entity } from '../types'
import { entities } from './entities.table'

/**
 * The branch's lead by the flag, whatever its status; null with none, or with two, which it logs
 * (data-model.md → The lead). Reads the table, for a caller with no store.
 */
export async function readBranchLead(branchId: string, db: DbCtx['db']): Promise<Entity | null> {
  const flagged = await db
    .select()
    .from(entities)
    .where(
      and(eq(entities.branchId, branchId), eq(entities.isLead, 1), eq(entities.kind, 'character')),
    )
    .orderBy(asc(entities.id))
  if (flagged.length > 1)
    logger.error('action_layer.branch_lead_double', {
      branchId,
      ids: flagged.map((row) => row.id),
    })
  return flagged.length === 1 ? flagged[0] : null
}

/** Every character of the branch, whatever its status. */
export function readBranchCharacters(branchId: string, db: DbCtx['db']): Promise<Entity[]> {
  return db
    .select()
    .from(entities)
    .where(and(eq(entities.branchId, branchId), eq(entities.kind, 'character')))
    .orderBy(asc(entities.id))
}

/** The story's branches besides `exceptBranchId` with no lead: no flagged character, or two. */
export async function countLeadlessBranches(
  storyId: string,
  exceptBranchId: string,
  db: DbCtx['db'],
): Promise<number> {
  const flagged = db
    .select({ branchId: entities.branchId, flags: count().as('flags') })
    .from(entities)
    .where(and(eq(entities.isLead, 1), eq(entities.kind, 'character')))
    .groupBy(entities.branchId)
    .as('flagged')
  const [row] = await db
    .select({ leadless: count() })
    .from(branches)
    .leftJoin(flagged, eq(flagged.branchId, branches.id))
    .where(
      and(
        eq(branches.storyId, storyId),
        ne(branches.id, exceptBranchId),
        or(isNull(flagged.flags), ne(flagged.flags, 1)),
      ),
    )
  return row?.leadless ?? 0
}
