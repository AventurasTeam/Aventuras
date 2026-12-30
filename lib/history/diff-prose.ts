import {
  termChanges,
  termMatchOf,
  termSpellings,
  undoneColumnOf,
  type TermMatch,
} from '@/lib/actions'
import { INJECTION_MODES, THREAD_STATUSES, type EntryMetadata } from '@/lib/db'
import { deepEqual } from '@/lib/deep-equal'
import { t } from '@/lib/i18n'
import { isJsonObject, isStringArray } from '@/lib/json-object'
import { cleanTerm } from '@/lib/keyword-terms'
import { ENTITY_STATUSES } from '@/lib/world'

import type { DiffCacheEntry } from './diff-walk'
import { fieldPathLabel, type DiffTable, type RelationshipViewers } from './field-labels'
import {
  diffPaths,
  expandsMetadata,
  METADATA_PREFIX,
  proseFieldOf,
  valueAt,
  type ProseFieldKind,
} from './prose-fields'
import { tellRefsApart, tellViewersApart, type Named } from './tell-apart'

/** Whose labels a clause takes; a relationship row's `side` is the tab's end, null if unowned. */
export type ProseTarget =
  | { table: 'character_relationships'; side: 'a' | 'b' | null }
  | { table: Exclude<DiffTable, 'character_relationships'>; side: null }

export type ProseContext = ProseTarget & {
  /** The row's live name on the delta's branch, or null when that branch no longer holds it. */
  liveName: (id: string) => string | null
  /** `entry #n` for an entry the delta's branch holds, else null. */
  entryLabel: (entryId: string) => string | null
  /** `Chapter <seq>` or `Chapter <seq> · <title>` on the row's branch; null (or '') when unresolved. */
  chapterLabel: (chapterId: string) => string | null
  /** The story calendar's label for `seconds` on the row's branch; null (or '') when none resolves. */
  formatWorldTime: (seconds: number) => string | null
  /** Hears the first path whose value isn't its field's type; `diffProse` then returns null. */
  onMistyped: (path: string) => void
}

// One path's verdict: its change, SAME when its two sides are equal, RESPACED when they are stored
// apart but read the same, UNWORDED when it has no wording, or Mistyped at the path of a side that
// isn't its field's type (a group's own member).
const SAME = Symbol('same')
const RESPACED = Symbol('respaced')
const UNWORDED = Symbol('unworded')
type Mistyped = { readonly mistyped: string }
type Change = string | typeof SAME | typeof RESPACED | typeof UNWORDED | Mistyped

const mistypedAt = (path: string): Mistyped => ({ mistyped: path })
const isMistyped = (value: unknown): value is Mistyped =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, 'mistyped')

type At = {
  readonly path: string
  readonly old: unknown
  readonly new: unknown
  readonly entry: DiffCacheEntry
}

// A column group renders once, at whichever of its paths the payload lists first.
const GROUP_KINDS: ReadonlySet<ProseFieldKind> = new Set<ProseFieldKind>(['placement', 'collision'])

const LONG_TEXT_MAX = 40
const LONG_TEXT_LEAD = 16

type FilledKey =
  | 'history:prose.clause'
  | 'history:prose.changed'
  | 'history:prose.quoted'
  | 'history:prose.added'
  | 'history:prose.removed'
  | 'history:prose.respelled'
  | 'history:prose.respelledPair'
  | 'history:prose.quantity'
  | 'history:prose.lastSeen'
  | 'history:prose.lastSeenNoPlace'

function fill(key: FilledKey, values: Readonly<Record<string, string>>, count?: number): string {
  const options: Record<string, string | number> = { ...values }
  if (count !== undefined) options.count = count
  return t(key, options)
}

const none = () => t('history:prose.none')
const ellipsis = () => t('history:prose.ellipsis')
const quoted = (text: string) => fill('history:prose.quoted', { text })
const changed = (before: string, after: string) =>
  fill('history:prose.changed', { old: before, new: after })

const isEmpty = (value: unknown) => value == null || value === ''
const sameScalar = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || a === b

const isNullableString = (value: unknown): value is string | null | undefined =>
  value == null || typeof value === 'string'

const isNullableNumber = (value: unknown): value is number | null | undefined =>
  value == null || typeof value === 'number'

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return (values as readonly unknown[]).includes(value)
}

// A host lookup's '' is no label, so a side never reads blank.
const labelOrNull = (label: string | null): string | null => (label === '' ? null : label)

function viewerName(id: string, entry: DiffCacheEntry, context: ProseContext): string | null {
  const live = labelOrNull(context.liveName(id))
  if (live !== null) return live
  return Object.hasOwn(entry.names, id) ? entry.names[id] : null
}

function viewersOf(entry: DiffCacheEntry, context: ProseContext): RelationshipViewers | null {
  if (entry.pairIds === undefined) return null
  const [aId, bId] = entry.pairIds
  return tellViewersApart(entry.pairIds, {
    a: viewerName(aId, entry, context),
    b: viewerName(bId, entry, context),
  })
}

function labelOf(path: string, entry: DiffCacheEntry, context: ProseContext): string {
  if (context.table !== 'character_relationships') return fieldPathLabel(context.table, path)
  if (context.side !== null) return fieldPathLabel(context.table, path, context.side)
  return fieldPathLabel(context.table, path, null, viewersOf(entry, context))
}

// NFC leaves a mark with no composed form a code point of its own, so every cut steps over marks.
const MARK = /^\p{M}$/u
const isMark = (char: string | undefined) => char !== undefined && MARK.test(char)

function pastMarks(chars: readonly string[], at: number): number {
  let end = at
  while (isMark(chars[end])) end++
  return end
}

const isWordStart = (chars: readonly string[], at: number) => at === 0 || chars[at - 1] === ' '

function windowStart(chars: readonly string[], diff: number): number {
  let lead = Math.max(0, diff - LONG_TEXT_LEAD)
  for (let at = lead; at <= diff; at++) if (isWordStart(chars, at)) return at
  while (lead > 0 && isMark(chars[lead])) lead--
  return lead
}

function cutSide(chars: readonly string[], start: number, diff: number): string {
  let end = chars.length
  // A start moved back over many marks can leave the difference past the window.
  const limit = Math.max(start + LONG_TEXT_MAX, diff + 1)
  if (end > limit) {
    end = pastMarks(chars, limit)
    for (let at = limit; at > diff; at--) {
      if (chars[at] === ' ') {
        end = at
        break
      }
    }
  }
  const head = start > 0 ? ellipsis() : ''
  const tail = end < chars.length ? ellipsis() : ''
  return `${head}${chars.slice(start, end).join('')}${tail}`
}

function commonPrefixLength(a: readonly string[], b: readonly string[]): number {
  let length = 0
  while (length < a.length && length < b.length && a[length] === b[length]) length++
  return length
}

// world.md → Long text, in code points of text `cleanTerm` composed, so no cut splits a surrogate
// pair.
function cutLongText(before: string, after: string): [string, string] {
  const a = Array.from(before)
  const b = Array.from(after)
  if (a.length <= LONG_TEXT_MAX && b.length <= LONG_TEXT_MAX) return [before, after]
  const diff = commonPrefixLength(a, b)
  const start = windowStart(a, diff)
  return [cutSide(a, start, diff), cutSide(b, start, diff)]
}

function textChange({ path, old, new: next }: At): Change {
  if (!isNullableString(old) || !isNullableString(next)) return mistypedAt(path)
  const before = cleanTerm(old ?? '')
  const after = cleanTerm(next ?? '')
  if (before === after) return before === '' || old === next ? SAME : RESPACED
  const [shownBefore, shownAfter] = cutLongText(before, after)
  return changed(
    before === '' ? none() : quoted(shownBefore),
    after === '' ? none() : quoted(shownAfter),
  )
}

type EnumWords = (value: unknown) => string | undefined

const entityStatusWord: EnumWords = (value) =>
  isOneOf(ENTITY_STATUSES, value) ? t(`world:tiers.${value}`) : undefined
const threadStatusWord: EnumWords = (value) =>
  isOneOf(THREAD_STATUSES, value) ? t(`plot:tiers.${value}`) : undefined
const worldInjectionWord: EnumWords = (value) =>
  isOneOf(INJECTION_MODES, value) ? t(`world:fields.injection.${value}`) : undefined
const plotInjectionWord: EnumWords = (value) =>
  isOneOf(INJECTION_MODES, value) ? t(`plot:fields.injection.${value}`) : undefined

// The words the forms' selects show: World's for entities and lore, Plot's for threads.
function enumWords(table: DiffTable, path: string): EnumWords | undefined {
  if (path === 'status') {
    if (table === 'entities') return entityStatusWord
    if (table === 'threads') return threadStatusWord
  }
  if (path === 'injectionMode') {
    if (table === 'entities' || table === 'lore') return worldInjectionWord
    if (table === 'threads') return plotInjectionWord
  }
  return undefined
}

function enumChange({ path, old, new: next }: At, context: ProseContext): Change {
  const words = enumWords(context.table, path)
  if (words === undefined) return UNWORDED
  const before = isEmpty(old) ? none() : words(old)
  const after = isEmpty(next) ? none() : words(next)
  if (before === undefined || after === undefined) return mistypedAt(path)
  return sameScalar(old, next) ? SAME : changed(before, after)
}

function numberChange({ path, old, new: next }: At): Change {
  if (!isNullableNumber(old) || !isNullableNumber(next)) return mistypedAt(path)
  if (sameScalar(old, next)) return SAME
  return changed(old == null ? none() : String(old), next == null ? none() : String(next))
}

// A 0/1 column, or a boolean-mode one: null is the empty value, anything else has no wording.
function flagOf(value: unknown): boolean | null | undefined {
  if (value == null) return null
  if (value === 1 || value === true) return true
  if (value === 0 || value === false) return false
  return undefined
}

function flagText(flag: boolean | null): string {
  if (flag === null) return none()
  return flag ? t('history:prose.yes') : t('history:prose.no')
}

function flagChange({ path, old, new: next }: At): Change {
  const before = flagOf(old)
  const after = flagOf(next)
  if (before === undefined || after === undefined) return mistypedAt(path)
  if (before === after) return SAME
  return changed(flagText(before), flagText(after))
}

// An absent list is [], as world.md → Change prose compares it.
function listOf(value: unknown): readonly string[] | undefined {
  if (value == null) return []
  return isStringArray(value) ? value : undefined
}

function cutTerm(key: string): string {
  const chars = Array.from(key)
  if (chars.length <= LONG_TEXT_MAX) return key
  const end = pastMarks(chars, LONG_TEXT_MAX)
  const head = chars.slice(0, end).join('')
  const wordEnd = chars[end] === ' ' ? head.length : head.lastIndexOf(' ')
  const cut = wordEnd > 0 ? head.slice(0, wordEnd) : head
  // Marks can carry the head to the term's end, leaving nothing off.
  return cut === key ? key : `${cut}${ellipsis()}`
}

type ListDiff = {
  readonly added: readonly string[]
  readonly removed: readonly string[]
  readonly respelled: readonly (readonly [before: string, after: string])[]
}

// Added and respelled follow the new list's order, removed the old list's; a reorder is no change.
function listDiff(
  before: readonly string[],
  after: readonly string[],
  match: TermMatch,
): ListDiff | null {
  const changes = termChanges(before, after, match)
  if (changes.size === 0) return null
  const was = termSpellings(before, match)
  const now = termSpellings(after, match)
  const added: string[] = []
  const respelled: (readonly [string, string])[] = []
  for (const [key, term] of now) {
    const change = changes.get(key)
    if (change === 'added') added.push(term)
    else if (change === 'respelled') respelled.push([was.get(key) ?? term, term])
  }
  const removed = [...was].filter(([key]) => changes.get(key) === 'removed').map(([, term]) => term)
  return { added, removed, respelled }
}

type ShowItem = (item: string) => string

function listText({ added, removed, respelled }: ListDiff, show: ShowItem): string {
  const separator = t('history:prose.listSeparator')
  const shown = (items: readonly string[]) => items.map(show).join(separator)
  const parts: string[] = []
  if (added.length > 0)
    parts.push(fill('history:prose.added', { terms: shown(added) }, added.length))
  if (removed.length > 0)
    parts.push(fill('history:prose.removed', { terms: shown(removed) }, removed.length))
  if (respelled.length > 0) {
    const pairs = respelled.map(([before, after]) =>
      fill('history:prose.respelledPair', { old: show(before), new: show(after) }),
    )
    parts.push(fill('history:prose.respelled', { pairs: pairs.join(separator) }, respelled.length))
  }
  return parts.join(separator)
}

// Terms are distinct, so whole ones never match each other. One shown whole can still match
// another's cut (a term may hold its own `…`), hence the repeat; each pass shows more terms whole.
function wholeWhereAlike(shown: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const counts = new Map<string, number>()
  for (const text of shown.values()) counts.set(text, (counts.get(text) ?? 0) + 1)
  const alike = [...shown].filter(([term, text]) => text !== term && counts.get(text) !== 1)
  if (alike.length === 0) return shown
  return wholeWhereAlike(new Map([...shown, ...alike.map(([term]) => [term, term] as const)]))
}

// world.md → Change prose, the term-list bullet: two items whose head cuts would read alike read
// Long text's window instead, each against its nearest bucket partner.
function cutTerms(diff: ListDiff): ShowItem {
  const items = [...diff.added, ...diff.removed]
  const cuts = items.map(cutTerm)
  const chars = items.map((item) => Array.from(item))
  const shown = new Map<string, string>()
  items.forEach((item, at) => {
    let partner = -1
    let shared = -1
    for (let other = 0; other < items.length; other++) {
      if (other === at || cuts[other] !== cuts[at]) continue
      const length = commonPrefixLength(chars[at], chars[other])
      if (length > shared) {
        shared = length
        partner = other
      }
    }
    shown.set(item, partner === -1 ? cuts[at] : cutLongText(item, items[partner])[0])
  })
  for (const [before, after] of diff.respelled) {
    const heads = [cutTerm(before), cutTerm(after)] as const
    const [shownBefore, shownAfter] = heads[0] === heads[1] ? cutLongText(before, after) : heads
    shown.set(before, shownBefore)
    shown.set(after, shownAfter)
  }
  const distinct = wholeWhereAlike(shown)
  return (term) => quoted(distinct.get(term) ?? term)
}

function termListChange({ path, old, new: next }: At, context: ProseContext): Change {
  const before = listOf(old)
  const after = listOf(next)
  if (before === undefined || after === undefined) return mistypedAt(path)
  const [column, ...inner] = path.split('.')
  // An unregistered list, as metadata.retrievalQueries, matches exactly (world.md → Change prose).
  const match = termMatchOf(context.table, column, inner.length > 0 ? inner : undefined) ?? 'exact'
  // By display key: a spacing or NFD twin is one term here.
  const diff = listDiff(before.map(cleanTerm), after.map(cleanTerm), match)
  if (diff !== null) return listText(diff, cutTerms(diff))
  // A set compare misses a dropped or added twin, which only the lengths show.
  const unchanged = before.length === after.length && termChanges(before, after, match).size === 0
  return unchanged ? SAME : RESPACED
}

const countText = (count: number | null) => (count === null ? none() : String(count))

const plus = (total: number | null, count: number | null | undefined) =>
  count == null ? total : (total ?? 0) + count

// A key's null in the old partial is a key absent before; a null partial is a record absent before.
// Keys that read alike are one name, their counts summed: a chapter close folds them.
function recordChange({ path, old, new: next }: At): Change {
  const after = next ?? {}
  if (!isJsonObject(after)) return mistypedAt(path)
  let before: Readonly<Record<string, unknown>> | null
  if (old == null) before = null
  else if (isJsonObject(old)) before = old
  else return mistypedAt(path)
  const written = Object.keys(before ?? after)
  const names = new Set(written.map(cleanTerm))
  const totals = new Map<string, { was: number | null; now: number | null }>()
  let moved = false
  for (const key of new Set([...written, ...Object.keys(after)])) {
    const name = cleanTerm(key)
    if (!names.has(name)) continue
    const now = Object.hasOwn(after, key) ? after[key] : null
    // The partial leaves out a key whose count held.
    const held = before !== null && !Object.hasOwn(before, key)
    const was = before === null ? null : held ? now : before[key]
    if (!isNullableNumber(was) || !isNullableNumber(now)) return mistypedAt(path)
    if ((was ?? null) !== (now ?? null)) moved = true
    const total = totals.get(name) ?? { was: null, now: null }
    totals.set(name, { was: plus(total.was, was), now: plus(total.now, now) })
  }
  const parts = [...totals]
    .filter(([, { was, now }]) => was !== now)
    .map(([name, { was, now }]) =>
      fill('history:prose.quantity', { name, change: changed(countText(was), countText(now)) }),
    )
  if (parts.length > 0) return parts.join(t('history:prose.listSeparator'))
  return moved ? RESPACED : SAME
}

type NullableId = string | null | undefined

// A host's `liveName` answers for every row of the branch, so a ref it has no name for is gone.
function rowNamed(id: string, entry: DiffCacheEntry, context: ProseContext): Named {
  const live = context.liveName(id)
  if (live !== null) return { name: live, deleted: false, standIn: false }
  if (Object.hasOwn(entry.names, id))
    return { name: entry.names[id], deleted: true, standIn: false }
  return { name: t('history:unknownTarget'), deleted: false, standIn: true }
}

function labelNamed(label: string | null, unknown: string): Named {
  const found = labelOrNull(label)
  return { name: found ?? unknown, deleted: false, standIn: found === null }
}

type RefNamer = (id: string) => string

/** Names one clause's ids, told apart from each other and from the words for no row. */
function namerOf(ids: readonly NullableId[], namedOf: (id: string) => Named): RefNamer {
  const named = new Map<string, Named>()
  for (const id of ids) if (id != null && id !== '') named.set(id, namedOf(id))
  const labels = tellRefsApart(named)
  return (id) => labels.get(id) ?? namedOf(id).name
}

const rowNamer = (ids: readonly NullableId[], entry: DiffCacheEntry, context: ProseContext) =>
  namerOf(ids, (id) => rowNamed(id, entry, context))

const entryNamer = (ids: readonly NullableId[], context: ProseContext) =>
  namerOf(ids, (id) => labelNamed(context.entryLabel(id), t('history:unknownEntry')))

const chapterNamer = (ids: readonly NullableId[], context: ProseContext) =>
  namerOf(ids, (id) => labelNamed(context.chapterLabel(id), t('history:unknownChapter')))

function refText(id: NullableId, name: RefNamer): string {
  return id == null || id === '' ? none() : name(id)
}

function rowRefChange({ path, old, new: next, entry }: At, context: ProseContext): Change {
  if (!isNullableString(old) || !isNullableString(next)) return mistypedAt(path)
  if (sameScalar(old, next)) return SAME
  const name = rowNamer([old, next], entry, context)
  return changed(refText(old, name), refText(next, name))
}

function refListChange({ path, old, new: next, entry }: At, context: ProseContext): Change {
  const before = listOf(old)
  const after = listOf(next)
  if (before === undefined || after === undefined) return mistypedAt(path)
  const diff = listDiff(before, after, 'exact')
  if (diff === null) return SAME
  return listText(diff, rowNamer([...diff.added, ...diff.removed], entry, context))
}

function entryRefChange({ path, old, new: next }: At, context: ProseContext): Change {
  if (!isNullableString(old) || !isNullableString(next)) return mistypedAt(path)
  if (sameScalar(old, next)) return SAME
  const name = entryNamer([old, next], context)
  return changed(refText(old, name), refText(next, name))
}

function chapterRefChange({ path, old, new: next }: At, context: ProseContext): Change {
  if (!isNullableString(old) || !isNullableString(next)) return mistypedAt(path)
  if (sameScalar(old, next)) return SAME
  const name = chapterNamer([old, next], context)
  return changed(refText(old, name), refText(next, name))
}

const isNullableSeconds = (value: unknown): value is number | null | undefined =>
  value == null || (typeof value === 'number' && value >= 0)

const secondsText = (seconds: number | null | undefined): string =>
  seconds == null ? none() : t('history:prose.seconds', { count: seconds })

// Compares raw seconds; a coarse calendar that labels two moments alike reads both in seconds.
function worldTimeChange({ path, old, new: next }: At, context: ProseContext): Change {
  if (!isNullableSeconds(old) || !isNullableSeconds(next)) return mistypedAt(path)
  if (sameScalar(old, next)) return SAME
  const shown = (seconds: number | null | undefined): string =>
    seconds == null
      ? none()
      : (labelOrNull(context.formatWorldTime(seconds)) ?? secondsText(seconds))
  const before = shown(old)
  const after = shown(next)
  return before === after ? changed(secondsText(old), secondsText(next)) : changed(before, after)
}

type Seen = { readonly entryId: string; readonly locationId: string | null }

function seenOf(value: unknown): Seen | null | undefined {
  if (value == null) return null
  if (!isJsonObject(value)) return undefined
  const { entryId, locationId } = value
  if (typeof entryId !== 'string' || !isNullableString(locationId)) return undefined
  return { entryId, locationId: locationId == null || locationId === '' ? null : locationId }
}

const sameSeen = (a: Seen | null, b: Seen | null) =>
  a === null || b === null ? a === b : a.entryId === b.entryId && a.locationId === b.locationId

function seenText(seen: Seen | null, entryName: RefNamer, placeName: RefNamer): string {
  if (seen === null) return none()
  const entry = refText(seen.entryId, entryName)
  if (seen.locationId === null) return fill('history:prose.lastSeenNoPlace', { entry })
  return fill('history:prose.lastSeen', { entry, place: placeName(seen.locationId) })
}

// World time neither shows nor compares; a partial old takes the keys it lacks from new.
function lastSeenChange({ path, old, new: next, entry }: At, context: ProseContext): Change {
  const before = seenOf(isJsonObject(old) && isJsonObject(next) ? { ...next, ...old } : old)
  const after = seenOf(next)
  if (before === undefined || after === undefined) return mistypedAt(path)
  if (sameSeen(before, after)) return SAME
  const entryName = entryNamer([before?.entryId, after?.entryId], context)
  const placeName = rowNamer([before?.locationId, after?.locationId], entry, context)
  return changed(seenText(before, entryName, placeName), seenText(after, entryName, placeName))
}

const PARENT = 'parent_location_id'
const UNPLACED = 'unplaced'
const COLLISION_FLAG = 'nameCollisionFlag'
const COLLISION_PARTNER = 'nameCollisionPartnerId'

function stateOf(values: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const state = values.state
  return isJsonObject(state) ? state : {}
}

// A column group's old side takes the members its payload lacks from the new side.
const memberOf = (
  old: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
  key: string,
): unknown => (Object.hasOwn(old, key) ? old[key] : next[key])

type Placement =
  | { readonly kind: 'under'; readonly id: string }
  | { readonly kind: 'top' | 'unplaced' }

function placementOf(parent: unknown, unplaced: unknown): Placement | undefined {
  if (!isNullableString(parent)) return undefined
  if (parent != null && parent !== '') return { kind: 'under', id: parent }
  return { kind: unplaced === true ? 'unplaced' : 'top' }
}

const placementKey = (placement: Placement) =>
  placement.kind === 'under' ? `under:${placement.id}` : placement.kind

// The parent picker's words for a place with no parent.
function placementText(placement: Placement, name: RefNamer) {
  if (placement.kind === 'under') return name(placement.id)
  return placement.kind === 'top'
    ? t('world:connections.placementTopLevel')
    : t('world:connections.placementUnknown')
}

const placementRef = (placement: Placement) => (placement.kind === 'under' ? placement.id : null)

function placementChange({ entry }: At, context: ProseContext): Change {
  const oldState = stateOf(entry.old)
  const newState = stateOf(entry.new)
  const before = placementOf(
    memberOf(oldState, newState, PARENT),
    memberOf(oldState, newState, UNPLACED),
  )
  const after = placementOf(newState[PARENT], newState[UNPLACED])
  if (before === undefined || after === undefined) return mistypedAt(`state.${PARENT}`)
  if (placementKey(before) === placementKey(after)) return SAME
  const name = rowNamer([placementRef(before), placementRef(after)], entry, context)
  return changed(placementText(before, name), placementText(after, name))
}

// The flag reads its partner while raised; the reason never shows.
function collisionPartner(flag: unknown, partner: unknown): string | null | Mistyped {
  const raised = flagOf(flag)
  if (raised === undefined) return mistypedAt(COLLISION_FLAG)
  if (!isNullableString(partner)) return mistypedAt(COLLISION_PARTNER)
  return raised === true && partner != null && partner !== '' ? partner : null
}

function collisionChange({ entry }: At, context: ProseContext): Change {
  const { old, new: next } = entry
  const before = collisionPartner(
    memberOf(old, next, COLLISION_FLAG),
    memberOf(old, next, COLLISION_PARTNER),
  )
  if (isMistyped(before)) return before
  const after = collisionPartner(next[COLLISION_FLAG], next[COLLISION_PARTNER])
  if (isMistyped(after)) return after
  if (before === after) return SAME
  const name = rowNamer([before, after], entry, context)
  return changed(refText(before, name), refText(after, name))
}

const isNullableObject = (
  value: unknown,
): value is Readonly<Record<string, unknown>> | null | undefined =>
  value == null || isJsonObject(value)

type BlobSummary<Key> = {
  readonly key: Key
  readonly read: (value: unknown) => string | undefined
}

const itemCount = (value: unknown) =>
  Array.isArray(value) ? t('history:prose.items', { count: value.length }) : undefined

const word = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined)

// world.md → Change prose: three blobs read one field of theirs where the rest read `recorded`.
const BLOB_SUMMARIES: Readonly<Record<string, BlobSummary<string>>> = {
  'metadata.nextTurnSuggestions': { key: 'items', read: itemCount },
  'metadata.cutOff': { key: 'cause', read: word },
  'metadata.systemFailure': { key: 'kind', read: word },
} satisfies {
  [K in keyof EntryMetadata as `metadata.${K}`]?: BlobSummary<keyof NonNullable<EntryMetadata[K]>>
}

function blobSummary(path: string, blob: Readonly<Record<string, unknown>>): string | undefined {
  if (!Object.hasOwn(BLOB_SUMMARIES, path)) return undefined
  const { key, read } = BLOB_SUMMARIES[path]
  return read(blob[key])
}

// The reversal's own decode, one key at a time: the column's other keys never reach it.
function decodedOld(table: DiffTable, path: string, old: unknown, next: unknown): unknown {
  const [column, ...inner] = path.split('.')
  const nest = (value: unknown) =>
    inner.reduceRight<unknown>((held, key) => ({ [key]: held }), value)
  return valueAt({ [column]: undoneColumnOf(table, column, nest(old), nest(next)) }, path)
}

// A partial old side is laid over new before the compare, as lastSeenAt and the groups read theirs.
function structuredChange({ path, old, new: next }: At, context: ProseContext): Change {
  if (!isNullableObject(old) || !isNullableObject(next)) return mistypedAt(path)
  const shown = (blob: Readonly<Record<string, unknown>>) =>
    blobSummary(path, blob) ?? t('history:prose.recorded')
  if (old == null || next == null) {
    if (old == null && next == null) return SAME
    return changed(old == null ? none() : shown(old), next == null ? none() : shown(next))
  }
  let before: unknown
  try {
    before = decodedOld(context.table, path, old, next)
  } catch {
    // An entry the walk didn't produce must not throw in a render; the walk decodes the same
    // partial first and throws there.
    return mistypedAt(path)
  }
  if (deepEqual(before, next)) return SAME
  const was = isJsonObject(before) ? blobSummary(path, before) : undefined
  const now = blobSummary(path, next)
  return was !== undefined && now !== undefined && was !== now
    ? changed(was, now)
    : t('history:prose.updated')
}

function changeOf(kind: ProseFieldKind, at: At, context: ProseContext): Change {
  switch (kind) {
    case 'text':
      return textChange(at)
    case 'enum':
      return enumChange(at, context)
    case 'number':
      return numberChange(at)
    case 'flag':
      return flagChange(at)
    case 'termList':
      return termListChange(at, context)
    case 'record':
      return recordChange(at)
    case 'rowRef':
      return rowRefChange(at, context)
    case 'refList':
      return refListChange(at, context)
    case 'entryRef':
      return entryRefChange(at, context)
    case 'lastSeen':
      return lastSeenChange(at, context)
    case 'placement':
      return placementChange(at, context)
    case 'collision':
      return collisionChange(at, context)
    case 'chapterRef':
      return chapterRefChange(at, context)
    case 'worldTime':
      return worldTimeChange(at, context)
    case 'structured':
      return structuredChange(at, context)
  }
}

/**
 * world.md → Change prose for one update; null when no clause renders, a path has no wording, or a
 * value isn't its field's type.
 */
export function diffProse(entry: DiffCacheEntry, context: ProseContext): string | null {
  const clauses: string[] = []
  const groupsDone = new Set<ProseFieldKind>()
  let unworded = false
  // Clauses that only name respaced fields say no more than the field-name summary.
  let tells = false
  const expands = expandsMetadata(context.table, entry)
  let metadataAt: number | undefined
  let metadataRead = false
  for (const path of diffPaths(context.table, entry)) {
    const expanded = expands && path.startsWith(METADATA_PREFIX)
    if (expanded) metadataAt ??= clauses.length
    const kind = proseFieldOf(context.table, path)
    if (kind === undefined) {
      unworded = true
      continue
    }
    if (GROUP_KINDS.has(kind)) {
      if (groupsDone.has(kind)) continue
      groupsDone.add(kind)
    }
    const at: At = { path, old: valueAt(entry.old, path), new: valueAt(entry.new, path), entry }
    const change = changeOf(kind, at, context)
    if (isMistyped(change)) {
      context.onMistyped(change.mistyped)
      return null
    }
    if (change === UNWORDED) unworded = true
    else if (change !== SAME) {
      const field = labelOf(path, entry, context)
      const told = change === RESPACED ? t('history:prose.updated') : change
      clauses.push(fill('history:prose.clause', { field, change: told }))
      if (change !== RESPACED) tells = true
      if (expanded) metadataRead = true
    }
  }
  if (unworded) return null
  if (metadataAt !== undefined && !metadataRead) {
    tells = true
    clauses.splice(
      metadataAt,
      0,
      fill('history:prose.clause', {
        field: labelOf('metadata', entry, context),
        change: changed(none(), t('history:prose.recorded')),
      }),
    )
  }
  return tells ? clauses.join(t('history:prose.separator')) : null
}
