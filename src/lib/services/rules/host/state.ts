import * as z from 'zod'
import type { ModuleId, ModuleStates, RulesMetadata } from './types'

export const RULES_METADATA_KEY = 'dnd'

const rulesMetadataSchema = z.object({
  v: z.literal(1),
  kind: z.enum(['sheet', 'npc']),
  modules: z.record(z.string(), z.unknown()),
})

/** Null when the character has no rules data, or data this version cannot read. */
export function readRulesMetadata(
  metadata: Readonly<Record<string, unknown>> | null | undefined,
): RulesMetadata | null {
  const parsed = rulesMetadataSchema.safeParse(metadata?.[RULES_METADATA_KEY])
  if (!parsed.success) return null
  // Each slice is validated by its own module when read, so one bad slice costs only that module.
  return parsed.data as RulesMetadata
}

/** Every other metadata key, and every slice not being written, is kept as it was. */
export function writeRulesMetadata(
  metadata: Readonly<Record<string, unknown>> | null | undefined,
  rules: RulesMetadata,
): Record<string, unknown> {
  return { ...metadata, [RULES_METADATA_KEY]: rules }
}

export function withSlice<K extends ModuleId>(
  rules: RulesMetadata,
  id: K,
  state: ModuleStates[K],
): RulesMetadata {
  return { ...rules, modules: { ...rules.modules, [id]: state } }
}

/** Slices are plain JSON, so a hook returning an equal copy is not a change. */
export function sameSlice(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}
