import type { Delta } from '@/lib/db'
import { deltaRowKey } from '@/lib/history'

import { T0 } from './at-time'
import type { DeltaRowView } from '../delta-log/use-delta-row-views'

/** An update to Kael's traits on `br_main`, anchored to an entry and written by a run. */
export function storyDelta(over: Partial<Delta> = {}): Delta {
  return {
    id: 'delta_1',
    branchId: 'br_main',
    entryId: 'entry_47',
    actionId: 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f',
    logPosition: 12,
    source: 'ai_classifier',
    targetTable: 'entities',
    targetId: 'ent_kael',
    op: 'update',
    undoPayload: { state: { traits: ['brave'] } },
    encodingVersion: 1,
    createdAt: T0,
    ...over,
  }
}

const SUMMARIES: Readonly<Record<Delta['op'], string>> = {
  create: 'Created',
  update: 'Traits: added "former soldier"',
  delete: 'Deleted',
}

/** The view of `over.delta`, all of it resolved, its entry with no reader to return to. */
export function storyDeltaView(over: Partial<DeltaRowView> = {}): DeltaRowView {
  const delta = over.delta ?? storyDelta()
  const { id, op, source, targetTable, actionId } = delta
  const row: DeltaRowView['row'] = over.row ?? {
    id,
    op,
    source,
    targetTable,
    targetDisplayName: 'Entity · Kael',
    fieldPath: op === 'update' ? 'state.traits' : null,
    summary: SUMMARIES[op],
    branchLabel: null,
    entryId: null,
    createdAtRelative: '2h ago',
    actionId,
  }
  return {
    key: deltaRowKey(delta),
    delta,
    row,
    sheetTitle: `Delta · ${row.op} · ${row.targetDisplayName} · ${row.createdAtRelative}`,
    entry: { label: 'entry #47', open: null },
    ...over,
  }
}
