import type { Entity } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'

import type { RetrievedWhat } from './selected-model'

export function typeLabel(type: RetrievalType): string {
  return t(`diagnostics:probe.types.${type}`)
}

/** The lower-case singular a row reads: `common:kinds` is capitalized, `world:categories` plural. */
export function entityKindLabel(kind: Entity['kind']): string {
  return t(`diagnostics:probe.sections.entityKinds.${kind}`)
}

/** Null for a happening, which has nothing to say. */
export function whatLabel(what: RetrievedWhat): string | null {
  switch (what.kind) {
    case 'entity':
      return t('diagnostics:probe.sections.selected.entityWhat', {
        kind: entityKindLabel(what.entityKind),
        status: t(`world:status.${what.status}`),
      })
    case 'lore':
      return t('diagnostics:probe.sections.selected.priority', { n: what.priority })
    case 'thread':
      return t(`plot:status.${what.status}`)
    case 'chapter':
      return t('diagnostics:probe.sections.selected.chapter', { n: what.number })
    case 'happening':
      return null
  }
}
