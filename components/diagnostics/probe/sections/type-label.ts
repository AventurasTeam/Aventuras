import type { Entity } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'

export function typeLabel(type: RetrievalType): string {
  return t(`diagnostics:probe.types.${type}`)
}

/** The lower-case singular a row reads: `common:kinds` is capitalized, `world:categories` plural. */
export function entityKindLabel(kind: Entity['kind']): string {
  return t(`diagnostics:probe.sections.entityKinds.${kind}`)
}
