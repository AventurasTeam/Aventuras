import { and, eq } from 'drizzle-orm'

import type { ResolveModelConfig } from '@/lib/ai'
import { entities, storyEntries, threads } from '@/lib/db'

import { seedCharacter, seedHappening } from './happening-tools-fixture'
import { phaseContextFor } from '../../../__tests__/phase-context'
import type { CloseFixture } from '../../__tests__/close-fixture'
import { setCloseClusters } from '../../close-intermediates'
import { IDENTITY_READ_FIELDS } from '../identity'
import { CloseIds } from '../ids'
import type { TaskPromptContext } from '../task'

// A task's start and render make no call, so the config is only carried.
const NO_MODELS: ResolveModelConfig = { providers: [], profiles: [], assignments: {} }

export const WREN = 'char_00000000-0000-4000-8000-00000000c001'
export const ARIA = 'char_00000000-0000-4000-8000-00000000c00a'
/** Stamped on entries, never written as a row: a character since deleted. */
export const GONE = 'char_00000000-0000-4000-8000-00000000c0ff'
export const MARA = 'char_00000000-0000-4000-8000-00000000c003'
const LIGHT = 'hap_00000000-0000-4000-8000-00000000c101'
const SIGNAL = 'hap_00000000-0000-4000-8000-00000000c102'

/** As the agent phase does before any task: every fixture entry a turn, t1 the first. */
export function taskContextFor(
  fx: CloseFixture,
  taskEntryIds: readonly string[] = fx.entries.map(({ id }) => id),
): TaskPromptContext {
  const ids = new CloseIds()
  ids.showTurns(fx.entries.map(({ id }) => id))
  const actionId = 'act_turns_test'
  return {
    db: fx.ctx.db,
    branchId: fx.branchId,
    endEntryId: fx.entries.at(-1)!.id,
    task: 'identity',
    part: 1,
    ids,
    readFields: IDENTITY_READ_FIELDS,
    survivorOf: () => undefined,
    clusterOf: () => undefined,
    landedCalls: () => 0,
    loreCreateCap: 3,
    phase: phaseContextFor({
      actionId,
      db: fx.ctx.db,
      runInTransaction: fx.ctx.runInTransaction,
      storyId: fx.storyId,
      branchId: fx.branchId,
    }),
    taskEntryIds,
    config: NO_MODELS,
  }
}

/** Rows the Identity, Threads, Upkeep and Lifecycle starts need; Lore, at a cap above 0, starts from turns alone. */
export async function seedStartRows(fx: CloseFixture): Promise<void> {
  const wren = WREN
  await fx.ctx.db.insert(entities).values({
    id: wren,
    branchId: fx.branchId,
    kind: 'character',
    name: 'Wren',
    description: 'A courier.',
    status: 'active',
    retiredReason: null,
    injectionMode: 'auto',
    state: null,
    keywords: [],
    createdAt: 1,
    updatedAt: 1,
  })
  // A bare place in the scene, so Upkeep has a row to show.
  const ford = 'loc_00000000-0000-4000-8000-00000000c002'
  await fx.ctx.db.insert(entities).values({
    id: ford,
    branchId: fx.branchId,
    kind: 'location',
    name: 'The ford',
    status: 'active',
    injectionMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
  })
  await fx.ctx.db.insert(threads).values({
    id: 'thr_00000000-0000-4000-8000-000000000001',
    branchId: fx.branchId,
    title: 'Deliver the letter',
    description: 'Wren carries a sealed letter to the reeve.',
    status: 'active',
    category: 'quest',
    icon: 'scroll',
    injectionMode: 'auto',
    triggeredAtEntryId: null,
    resolvedAtEntryId: null,
    embeddingStale: 0,
    createdAt: 1,
    updatedAt: 1,
  })
  const first = fx.entries[0]!.id
  const where = and(eq(storyEntries.branchId, fx.branchId), eq(storyEntries.id, first))
  const [row] = await fx.ctx.db
    .select({ metadata: storyEntries.metadata })
    .from(storyEntries)
    .where(where)
  await fx.ctx.db
    .update(storyEntries)
    .set({ metadata: { ...row!.metadata!, sceneEntities: [wren, ford] } })
    .where(where)
}

/** Two of Mara's happenings in one cluster, as the range embed leaves them for Happenings. */
export async function happeningsContextFor(fx: CloseFixture): Promise<TaskPromptContext> {
  await seedCharacter(fx, MARA, 'Mara')
  await seedHappening(fx, { id: LIGHT, title: 'A light on the far bank', at: 2, cast: [MARA] })
  await seedHappening(fx, { id: SIGNAL, title: 'Mara signals from the bank', at: 4, cast: [MARA] })
  const ctx = taskContextFor(fx)
  setCloseClusters(ctx.phase.intermediates, [[LIGHT, SIGNAL]])
  return ctx
}
