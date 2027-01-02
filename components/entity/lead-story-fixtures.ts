import type { BranchLeadReads } from '@/hooks/use-branch-lead'
import type { Entity } from '@/lib/db'
import type { DbBridge } from '@/types/db-bridge'

// Stands in for the database under a lead write, which Storybook has none of.

export function character(id: string, name: string, over: Partial<Entity> = {}): Entity {
  return {
    id,
    branchId: 'b1',
    kind: 'character',
    name,
    description: null,
    status: 'active',
    retiredReason: null,
    injectionMode: 'auto',
    nameCollisionFlag: 0,
    nameCollisionPartnerId: null,
    nameCollisionReason: null,
    state: null,
    tags: [],
    keywords: [],
    priority: 0,
    embeddingStale: 1,
    isLead: 0,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  }
}

/** The branch as its database holds it: the lead read returns it, a lead write changes it. */
export const branch = {
  characters: [] as readonly Entity[],
  leadId: null as string | null,
  /** One item a write that got through: the character it set, or null for a clear. */
  writes: [] as (string | null)[],
  gate: Promise.resolve(),
}

export function seed(characters: readonly Entity[], leadId: string | null): void {
  branch.characters = characters
  branch.leadId = leadId
  branch.writes = []
  branch.gate = Promise.resolve()
}

/** Keeps every write out until the returned release. */
export function holdWrites(): () => void {
  let release = () => {}
  branch.gate = new Promise((resolve) => {
    release = resolve
  })
  return release
}

/** Answers what a lead write reads; naming a character flags it, so no delta is left to apply. */
export function leadBridge(): DbBridge {
  const unavailable = async () => {
    throw new Error('This bridge only answers what a lead write reads')
  }
  let named: string | null = null
  return {
    exec: unavailable,
    transaction: unavailable,
    batch: unavailable,
    query: async (sql, params) => {
      if (sql.includes('from "branches"')) {
        await branch.gate
        named = null
        return { rows: [['active', JSON.stringify({ mode: 'creative', narration: 'third' })]] }
      }
      if (sql.includes('"is_lead" = ?')) {
        branch.writes.push(named)
        branch.leadId = named
        return { rows: named === null ? [] : [[named]] }
      }
      if (sql.startsWith('select "kind", "status" from "entities"')) {
        named = String(params[1])
        return { rows: [['character', 'active']] }
      }
      return unavailable()
    },
  }
}

export const READS: BranchLeadReads = {
  characters: async () =>
    branch.characters.map((row): Entity => ({ ...row, isLead: row.id === branch.leadId ? 1 : 0 })),
  leadlessBranches: async () => 0,
}
