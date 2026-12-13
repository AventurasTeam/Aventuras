import { isJsonObject } from '@/lib/json-object'

import type { JsonSchema } from './prompt-schema'

// Read defensively: a node is any schema zod emits, and a `$ref` may point anywhere in the root.
type SchemaNode = Readonly<Record<string, unknown>>

/**
 * The schema a `force-on` call sends on the strict wires (architecture.md → Structured output). At
 * every object node, nested, in array items, in union members and in `$defs`, every property is
 * required, one the original leaves optional is made nullable, and an unset `additionalProperties`
 * is `false`; `oneOf` becomes `anyOf` and `default` keywords go. Strict structured output refuses an
 * optional property.
 */
export function nativeJsonSchema(schema: JsonSchema): JsonSchema {
  const root: unknown = schema
  return (isJsonObject(root) ? convert(root, root) : root) as JsonSchema
}

/**
 * `value` less each `null` the conversion allowed: one a property holds that `schema` leaves
 * optional and whose own schema admits no null. Read against the original schema, so a property
 * that was nullable before the conversion keeps its null.
 */
export function withoutAddedNulls(value: unknown, schema: JsonSchema): unknown {
  const root: unknown = schema
  return isJsonObject(root) ? strip(value, root, root, new Set()) : value
}

const LIST_KEYWORDS = ['anyOf', 'oneOf', 'prefixItems'] as const
const MAP_KEYWORDS = ['$defs', 'definitions'] as const

function convert(node: SchemaNode, root: SchemaNode): SchemaNode {
  const { default: _default, ...kept } = node
  const child = (value: unknown): unknown => (isJsonObject(value) ? convert(value, root) : value)
  const out: Record<string, unknown> = { ...kept }
  for (const keyword of LIST_KEYWORDS) {
    const list = kept[keyword]
    if (Array.isArray(list)) out[keyword] = list.map(child)
  }
  for (const keyword of MAP_KEYWORDS) {
    const map = kept[keyword]
    if (isJsonObject(map)) out[keyword] = mapValues(map, child)
  }
  // OpenAI's strict mode takes anyOf only; zod writes a discriminated union as oneOf, whose
  // discriminator keeps the members disjoint, so both accept the same values.
  if (Array.isArray(out.oneOf) && out.anyOf === undefined) {
    out.anyOf = out.oneOf
    delete out.oneOf
  }
  const { items, additionalProperties, properties } = kept
  if (items !== undefined) out.items = Array.isArray(items) ? items.map(child) : child(items)
  // A record's value schema stays: closing the object would drop every entry.
  if (isJsonObject(additionalProperties)) out.additionalProperties = child(additionalProperties)
  else if (additionalProperties === undefined && isObjectNode(kept))
    out.additionalProperties = false
  if (isJsonObject(properties)) {
    const required = requiredOf(kept)
    out.properties = mapValues(properties, (prop, key) =>
      !isJsonObject(prop) || required.has(key) || admitsNull(prop, root, new Set())
        ? child(prop)
        : { anyOf: [convert(prop, root), { type: 'null' }] },
    )
    out.required = Object.keys(properties)
  }
  return out
}

/** Whether `node` accepts null; a `$ref` is read through `root`, and one it can't resolve as no. */
function admitsNull(node: SchemaNode, root: SchemaNode, seen: ReadonlySet<SchemaNode>): boolean {
  return admits(node, null, root, seen)
}

// Read as far as a field's own value goes: its constants, enums, types and union members, not the
// shape inside an object or a list.
function admits(
  node: SchemaNode,
  value: unknown,
  root: SchemaNode,
  seen: ReadonlySet<SchemaNode>,
): boolean {
  if (seen.has(node)) return false
  const inner = new Set(seen).add(node)
  const memberAdmits = (member: unknown): boolean =>
    member === true || (isJsonObject(member) && admits(member, value, root, inner))
  if (typeof node.$ref === 'string') {
    const target = resolveRef(node.$ref, root)
    if (target === undefined || !admits(target, value, root, inner)) return false
  }
  if (Object.hasOwn(node, 'const') && node.const !== value) return false
  if (Array.isArray(node.enum) && !node.enum.includes(value)) return false
  if (!fitsType(node, value)) return false
  if (Array.isArray(node.anyOf) && !node.anyOf.some(memberAdmits)) return false
  return !Array.isArray(node.oneOf) || node.oneOf.some(memberAdmits)
}

function strip(
  value: unknown,
  node: SchemaNode,
  root: SchemaNode,
  seen: ReadonlySet<SchemaNode>,
): unknown {
  if (value === null || typeof value !== 'object') return value
  const target = deref(node, root, seen)
  if (target === undefined) return value
  const members = unionOf(target)
  if (members.length > 0) {
    const member = memberFor(value, members, root)
    return member === undefined ? value : strip(value, member, root, new Set(seen).add(target))
  }
  if (Array.isArray(value))
    return value.map((item: unknown, index: number) => {
      const itemNode = itemAt(target, index)
      return itemNode === undefined ? item : strip(item, itemNode, root, new Set())
    })
  return isJsonObject(value) ? stripObject(value, target, root) : value
}

function stripObject(
  value: Readonly<Record<string, unknown>>,
  node: SchemaNode,
  root: SchemaNode,
): Record<string, unknown> {
  const properties: SchemaNode = isJsonObject(node.properties) ? node.properties : {}
  const required = requiredOf(node)
  const rest = isJsonObject(node.additionalProperties) ? node.additionalProperties : undefined
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, field]): [string, unknown][] => {
      if (!Object.hasOwn(properties, key))
        return [[key, rest === undefined ? field : strip(field, rest, root, new Set())]]
      const prop = properties[key]
      if (!isJsonObject(prop)) return [[key, field]]
      if (field === null && !required.has(key) && !admitsNull(prop, root, new Set())) return []
      return [[key, strip(field, prop, root, new Set())]]
    }),
  )
}

// The member whose properties and closed keys admit each of `value`'s fields. One holding every
// key it requires comes first (a reply may leave out a key that has a default and still name its
// member), and, of those, one taking each null as sent before one taking it as the conversion's.
function memberFor(
  value: object,
  members: readonly unknown[],
  root: SchemaNode,
): SchemaNode | undefined {
  const targets = leavesOf(members, root, new Set())
  const asSent = targets.filter((target) => couldBe(value, target, root, false))
  const withAddedNulls = targets.filter((target) => couldBe(value, target, root, true))
  const complete = (candidates: readonly SchemaNode[]): SchemaNode | undefined =>
    candidates.find((target) => holdsRequired(value, target))
  return complete(asSent) ?? complete(withAddedNulls) ?? asSent[0] ?? withAddedNulls[0]
}

// A nested union's members stand beside their siblings, so each is ranked on its own.
function leavesOf(
  members: readonly unknown[],
  root: SchemaNode,
  seen: ReadonlySet<SchemaNode>,
): SchemaNode[] {
  return members.flatMap((member) => {
    const target = isJsonObject(member) ? deref(member, root, new Set()) : undefined
    if (target === undefined || seen.has(target)) return []
    const inner = unionOf(target)
    return inner.length > 0 ? leavesOf(inner, root, new Set(seen).add(target)) : [target]
  })
}

function couldBe(value: object, node: SchemaNode, root: SchemaNode, addedNulls: boolean): boolean {
  if (Array.isArray(value)) return admitsKind(node, 'array')
  if (!admitsKind(node, 'object') || !isJsonObject(value)) return false
  const properties: SchemaNode = isJsonObject(node.properties) ? node.properties : {}
  const required = requiredOf(node)
  return Object.entries(value).every(([key, field]) => {
    if (!Object.hasOwn(properties, key)) {
      const rest = node.additionalProperties
      return isJsonObject(rest) ? admits(rest, field, root, new Set()) : rest !== false
    }
    // A null for an optional property may be the conversion's, which strip removes.
    if (addedNulls && field === null && !required.has(key)) return true
    const prop = properties[key]
    return !isJsonObject(prop) || admits(prop, field, root, new Set())
  })
}

function fitsType(node: SchemaNode, value: unknown): boolean {
  const types = typesOf(node)
  if (types.length === 0) return true
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  return types.some((type) => type === kind || (type === 'integer' && Number.isInteger(value)))
}

function holdsRequired(value: object, node: SchemaNode): boolean {
  return [...requiredOf(node)].every((key) => typeof key !== 'string' || Object.hasOwn(value, key))
}

/** `node` with its `$ref` chain followed; undefined for one it can't resolve, or a cycle. */
function deref(
  node: SchemaNode,
  root: SchemaNode,
  seen: ReadonlySet<SchemaNode>,
): SchemaNode | undefined {
  const visited = new Set(seen)
  let current: SchemaNode | undefined = node
  while (current !== undefined && !visited.has(current)) {
    if (typeof current.$ref !== 'string') return current
    visited.add(current)
    current = resolveRef(current.$ref, root)
  }
  return undefined
}

// A local JSON Pointer (`#`, `#/$defs/name`); any other reference resolves to nothing.
function resolveRef(ref: string, root: SchemaNode): SchemaNode | undefined {
  if (ref === '#') return root
  if (!ref.startsWith('#/')) return undefined
  let node: unknown = root
  for (const token of ref.slice(2).split('/')) {
    const key = token.replace(/~1/g, '/').replace(/~0/g, '~')
    node =
      typeof node === 'object' && node !== null && Object.hasOwn(node, key)
        ? (node as Readonly<Record<string, unknown>>)[key]
        : undefined
  }
  return isJsonObject(node) ? node : undefined
}

function unionOf(node: SchemaNode): readonly unknown[] {
  return [
    ...(Array.isArray(node.anyOf) ? node.anyOf : []),
    ...(Array.isArray(node.oneOf) ? node.oneOf : []),
  ]
}

function positionalItems(node: SchemaNode): readonly unknown[] {
  if (Array.isArray(node.prefixItems)) return node.prefixItems
  if (Array.isArray(node.items)) return node.items
  return []
}

function itemAt(node: SchemaNode, index: number): SchemaNode | undefined {
  const positional = positionalItems(node)
  const rest = Array.isArray(node.items) ? undefined : node.items
  const item = index < positional.length ? positional[index] : rest
  return isJsonObject(item) ? item : undefined
}

function admitsKind(node: SchemaNode, kind: 'array' | 'object'): boolean {
  const types = typesOf(node)
  if (types.length > 0) return types.includes(kind)
  return kind === 'array' ? !isJsonObject(node.properties) : node.items === undefined
}

function isObjectNode(node: SchemaNode): boolean {
  return typesOf(node).includes('object') || isJsonObject(node.properties)
}

function typesOf(node: SchemaNode): readonly unknown[] {
  if (Array.isArray(node.type)) return node.type
  return node.type === undefined ? [] : [node.type]
}

function requiredOf(node: SchemaNode): ReadonlySet<unknown> {
  return new Set(Array.isArray(node.required) ? node.required : [])
}

function mapValues(
  map: Readonly<Record<string, unknown>>,
  fn: (value: unknown, key: string) => unknown,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(map).map(([key, value]) => [key, fn(value, key)]))
}
