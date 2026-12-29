import { t } from '@/lib/i18n'
import { cleanTerm } from '@/lib/keyword-terms'

import type { RelationshipViewers } from './field-labels'

// world.md → Look-alikes: two things a row names never read the same.

/** What a clause calls a thing it holds by id. */
export type Named = {
  readonly name: string
  readonly deleted: boolean
  /** `name` is the word for an id nothing resolved, not a name someone gave. */
  readonly standIn: boolean
}

const SHORT_ID_MIN = 4

function idTail(id: string): string[] {
  const underscore = id.indexOf('_')
  return Array.from((underscore === -1 ? id : id.slice(underscore + 1)).replace(/-/g, ''))
}

// No prefix tells identical tails apart, so the full ids show.
function shortIds(ids: readonly string[]): string[] {
  const tails = ids.map(idTail)
  const longest = Math.max(...tails.map((tail) => tail.length))
  for (let length = SHORT_ID_MIN; ; length += 2) {
    const prefixes = tails.map((tail) => tail.slice(0, length).join(''))
    if (new Set(prefixes).size === ids.length) return prefixes
    if (length >= longest) return [...ids]
  }
}

function labelled({ name, deleted }: Named, shortId?: string): string {
  if (shortId === undefined) return deleted ? t('history:prose.deletedName', { name }) : name
  return deleted
    ? t('history:prose.deletedDisambiguatedName', { name, id: shortId })
    : t('history:prose.disambiguatedName', { name, id: shortId })
}

/**
 * Each id's label, with a short id where the bare one reads like another's or, for a given name,
 * like one of `words`. Repeats, since a name can end in another's short id. `reads` is the text a
 * label shows in, where the clause doesn't show it bare.
 */
function tellApart(
  named: ReadonlyMap<string, Named>,
  words: readonly string[],
  reads: (label: string) => string = (label) => label,
): ReadonlyMap<string, string> {
  const taken = new Set(words.map(cleanTerm))
  const labels = new Map([...named].map(([id, it]) => [id, labelled(it)]))
  const bare = new Map(named)
  for (;;) {
    const alike = new Map<string, string[]>()
    for (const [id, label] of labels) {
      const key = cleanTerm(reads(label))
      alike.set(key, [...(alike.get(key) ?? []), id])
    }
    const bareBefore = bare.size
    for (const [key, ids] of alike) {
      const shorts = shortIds(ids)
      for (const [at, id] of ids.entries()) {
        const it = bare.get(id)
        if (it === undefined) continue
        if (ids.length === 1 && (it.standIn || !taken.has(key))) continue
        labels.set(id, labelled(it, shorts[at]))
        bare.delete(id)
      }
    }
    if (bare.size === bareBefore) return labels
  }
}

/** The labels of the rows, entries or chapters one clause names. */
export function tellRefsApart(named: ReadonlyMap<string, Named>): ReadonlyMap<string, string> {
  return tellApart(named, [
    t('history:prose.none'),
    t('history:unknownTarget'),
    t('world:connections.placementTopLevel'),
    t('world:connections.placementUnknown'),
  ])
}

/** A relationship's two end names, compared as the view labels that show them. */
export function tellViewersApart(
  [aId, bId]: readonly [a: string, b: string],
  { a, b }: RelationshipViewers,
): RelationshipViewers {
  const named = new Map<string, Named>()
  if (a !== null) named.set(aId, { name: a, deleted: false, standIn: false })
  if (b !== null) named.set(bId, { name: b, deleted: false, standIn: false })
  const labels = tellApart(named, [t('history:field.viewA'), t('history:field.viewB')], (name) =>
    t('history:field.namedView', { name }),
  )
  return { a: labels.get(aId) ?? null, b: labels.get(bId) ?? null }
}
