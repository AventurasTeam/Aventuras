import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { nativeJsonSchema as nativeJsonSchemaFromBarrel } from '@/lib/ai'
import { classifierExtractionSchema, classifierExtractionWithPlacesSchema } from '@/lib/classifier'
import {
  chapterBoundarySchema,
  chapterMetadataSchema,
  chapterPartSummarySchema,
  fallbackClassifierSchema,
  fallbackClassifierWithSuggestionsSchema,
  suggestionRefreshSchema,
} from '@/lib/pipeline'
import {
  castSuggestionsSchema,
  descriptionOutputSchema,
  labeledPromptOutputSchema,
  loreSuggestionsSchema,
  openingOutputSchema,
  settingOutputSchema,
  titleChipsSchema,
} from '@/lib/wizard'

import { nativeJsonSchema, withoutAddedNulls } from './native-schema'
import type { JsonSchema } from './prompt-schema'

type Node = Readonly<Record<string, unknown>>

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

const typesOf = (node: Node): readonly unknown[] =>
  Array.isArray(node.type) ? node.type : node.type === undefined ? [] : [node.type]

const membersOf = (node: Node): readonly unknown[] => [...listOf(node.anyOf), ...listOf(node.oneOf)]

const toJson = (schema: z.ZodType): JsonSchema => z.toJSONSchema(schema) as JsonSchema

const hasDefault = (node: Node): boolean => Object.hasOwn(node, 'default')

const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] }
const NULLABLE_NUMBER = { anyOf: [{ type: 'number' }, { type: 'null' }] }

/** Every node under `node`, itself included, through the keywords the conversion walks. */
function nodesOf(node: unknown): Node[] {
  if (!isNode(node)) return []
  const children = [
    ...membersOf(node),
    ...listOf(node.prefixItems),
    ...(isNode(node.properties) ? Object.values(node.properties) : []),
    ...(isNode(node.$defs) ? Object.values(node.$defs) : []),
    node.items,
    node.additionalProperties,
  ]
  return [node, ...children.flatMap(nodesOf)]
}

/** An object or a list, or a union holding one. */
function isContainer(node: unknown): boolean {
  if (!isNode(node)) return false
  const members = membersOf(node)
  return (members.length > 0 ? members : [node]).some(
    (member) => isNode(member) && typesOf(member).some((t) => t === 'object' || t === 'array'),
  )
}

/**
 * A reply `node` describes: optional leaves omitted or `null` under `nulls`, optional objects and
 * lists filled in, one list entry per union member. Reply schemas inline subschemas, so `$ref`
 * is refused.
 */
function sampleOf(node: unknown, nulls: boolean): unknown {
  if (!isNode(node)) throw new Error('sampleOf reads object schemas only')
  if (node.$ref !== undefined) throw new Error('sampleOf reads no $ref')
  if (Object.hasOwn(node, 'const')) return node.const
  if (Array.isArray(node.enum)) return node.enum[0]
  const members = membersOf(node)
  if (members.length > 0) {
    const nonNull = members.find((member) => isNode(member) && !typesOf(member).includes('null'))
    return sampleOf(nonNull ?? members[0], nulls)
  }
  const types = typesOf(node)
  const type = types.find((t) => t !== 'null') ?? types[0]
  if (type === 'object') {
    const properties = isNode(node.properties) ? node.properties : {}
    const required = new Set(listOf(node.required))
    return Object.fromEntries(
      Object.entries(properties).flatMap(([key, prop]): [string, unknown][] => {
        if (required.has(key) || isContainer(prop)) return [[key, sampleOf(prop, nulls)]]
        return nulls ? [[key, null]] : []
      }),
    )
  }
  if (type === 'array') {
    const { items } = node
    const itemMembers = isNode(items) ? membersOf(items) : []
    return (itemMembers.length > 0 ? itemMembers : [items]).map((member) => sampleOf(member, nulls))
  }
  if (type === 'number' || type === 'integer') return 1
  if (type === 'boolean') return true
  if (type === 'null') return null
  return 'x'
}

function jsonTypeOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number'
  return typeof value
}

/** A small JSON Schema check: types, constants, enums, required keys, closed objects, items, unions. */
function accepts(node: unknown, value: unknown): boolean {
  if (node === true) return true
  if (!isNode(node)) return false
  if (Object.hasOwn(node, 'const') && value !== node.const) return false
  if (Array.isArray(node.enum) && !node.enum.includes(value)) return false
  const types = typesOf(node)
  const type = jsonTypeOf(value)
  if (types.length > 0 && !types.some((t) => t === type || (t === 'number' && type === 'integer')))
    return false
  if (Array.isArray(node.anyOf) && !node.anyOf.some((member) => accepts(member, value)))
    return false
  if (
    Array.isArray(node.oneOf) &&
    node.oneOf.filter((member) => accepts(member, value)).length !== 1
  )
    return false
  if (Array.isArray(value))
    return node.items === undefined || value.every((item) => accepts(node.items, item))
  if (!isNode(value)) return true
  const properties = isNode(node.properties) ? node.properties : {}
  if (listOf(node.required).some((key) => typeof key === 'string' && !Object.hasOwn(value, key)))
    return false
  return Object.entries(value).every(([key, field]) =>
    Object.hasOwn(properties, key)
      ? accepts(properties[key], field)
      : node.additionalProperties !== false,
  )
}

const PLACE_REF = '#/$defs/place'
// Hand-written: zod inlines a reused subschema by default, so its output holds no $ref.
const REF_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { home: { $ref: PLACE_REF }, away: { $ref: PLACE_REF } },
  required: ['home'],
  additionalProperties: false,
  $defs: {
    place: {
      type: 'object',
      properties: { name: { type: 'string' }, note: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
  },
}

describe('nativeJsonSchema', () => {
  it('requires every property, makes an optional one nullable and leaves a nullable one as it is', () => {
    const sent = nativeJsonSchema(
      toJson(
        z.object({
          title: z.string(),
          note: z.string().optional().describe('a short note'),
          place: z.string().nullable(),
          aside: z.string().nullable().optional(),
        }),
      ),
    )

    expect(sent.required).toEqual(['title', 'note', 'place', 'aside'])
    expect(sent.properties).toEqual({
      title: { type: 'string' },
      note: { anyOf: [{ type: 'string', description: 'a short note' }, { type: 'null' }] },
      place: NULLABLE_STRING,
      aside: NULLABLE_STRING,
    })
    expect(sent.additionalProperties).toBe(false)
  })

  it('converts nested objects, array items and union members alike', () => {
    const sent = nativeJsonSchema(
      toJson(
        z.object({
          outer: z.object({ inner: z.string().optional() }),
          list: z.array(z.object({ tag: z.string().optional() })),
          either: z.union([z.object({ a: z.string().optional() }), z.object({ b: z.number() })]),
        }),
      ),
    )

    expect(sent.properties).toMatchObject({
      outer: {
        required: ['inner'],
        properties: { inner: NULLABLE_STRING },
        additionalProperties: false,
      },
      list: {
        items: {
          required: ['tag'],
          properties: { tag: NULLABLE_STRING },
          additionalProperties: false,
        },
      },
      either: {
        anyOf: [
          { required: ['a'], properties: { a: NULLABLE_STRING }, additionalProperties: false },
          { required: ['b'], properties: { b: { type: 'number' } }, additionalProperties: false },
        ],
      },
    })
  })

  it('drops the default keywords .default() and .catch() emit, at any depth', () => {
    const original = toJson(
      z.object({
        tags: z.array(z.string()).catch([]),
        nested: z.object({ count: z.number().default(0) }),
      }),
    )

    expect(nodesOf(original).filter(hasDefault)).toHaveLength(2)
    expect(nodesOf(nativeJsonSchema(original)).filter(hasDefault)).toEqual([])
  })

  it("closes an object that leaves additionalProperties unset, and keeps a record's value schema", () => {
    const sent = nativeJsonSchema({
      type: 'object',
      properties: {
        open: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
        counts: {
          type: 'object',
          additionalProperties: { type: 'object', properties: { n: { type: 'number' } } },
        },
      },
      required: ['open', 'counts'],
    })

    expect(sent.additionalProperties).toBe(false)
    expect(sent.properties?.open).toMatchObject({ additionalProperties: false })
    expect(sent.properties?.counts).toEqual({
      type: 'object',
      additionalProperties: {
        type: 'object',
        properties: { n: NULLABLE_NUMBER },
        required: ['n'],
        additionalProperties: false,
      },
    })
  })

  it('converts $defs and makes an optional $ref property nullable', () => {
    const sent = nativeJsonSchema(REF_SCHEMA)

    expect(sent.required).toEqual(['home', 'away'])
    expect(sent.properties).toEqual({
      home: { $ref: PLACE_REF },
      away: { anyOf: [{ $ref: PLACE_REF }, { type: 'null' }] },
    })
    expect(sent.$defs?.place).toEqual({
      type: 'object',
      properties: { name: { type: 'string' }, note: NULLABLE_STRING },
      required: ['name', 'note'],
      additionalProperties: false,
    })
  })

  it('leaves an optional $ref property whose target admits null as it is', () => {
    const sent = nativeJsonSchema({
      type: 'object',
      properties: { maybe: { $ref: '#/$defs/maybe' } },
      additionalProperties: false,
      $defs: { maybe: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
    })

    expect(sent.properties?.maybe).toEqual({ $ref: '#/$defs/maybe' })
  })

  it("rewrites a discriminated union's oneOf as anyOf, which OpenAI's strict mode takes", () => {
    const original = toJson(
      z.object({
        cast: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('a'), x: z.string() }),
          z.object({ kind: z.literal('b'), y: z.number().optional() }),
        ]),
      }),
    )
    const sent = nativeJsonSchema(original)
    const cast = (sent.properties as Record<string, Node>).cast
    expect(cast.oneOf).toBeUndefined()
    expect(listOf(cast.anyOf)).toHaveLength(2)
    expect(nodesOf(sent).filter((node) => node.oneOf !== undefined)).toEqual([])
  })

  it('is exported from the lib/ai barrel', () => {
    expect(nativeJsonSchemaFromBarrel).toBe(nativeJsonSchema)
  })
})

describe('withoutAddedNulls', () => {
  const reply = z.object({
    title: z.string(),
    note: z.string().optional(),
    place: z.string().nullable(),
  })

  it('removes a null the conversion allowed, so the reply parses as one that left it out', () => {
    const value = withoutAddedNulls({ title: 't', note: null, place: 'p' }, toJson(reply))

    expect(value).toStrictEqual({ title: 't', place: 'p' })
    expect(reply.parse(value)).toStrictEqual(reply.parse({ title: 't', place: 'p' }))
  })

  // data-model.md → Entry metadata shape: the wizard's currentLocationId is nullable by design.
  it('keeps the null of a property the original schema admits null on', () => {
    expect(withoutAddedNulls({ title: 't', place: null }, toJson(reply))).toStrictEqual({
      title: 't',
      place: null,
    })

    const opening = toJson(openingOutputSchema)
    const value = { prose: 'p', sceneEntities: [], currentLocationId: null, worldTime: 0 }
    expect(openingOutputSchema.parse(withoutAddedNulls(value, opening))).toStrictEqual(value)
    expect(nativeJsonSchema(opening).properties?.currentLocationId).toEqual(
      opening.properties?.currentLocationId,
    )
  })

  it('keeps the null of an optional property that admits null', () => {
    const aside = z.object({ aside: z.string().nullable().optional() })

    expect(withoutAddedNulls({ aside: null }, toJson(aside))).toStrictEqual({ aside: null })
  })

  it('prefers the union member whose required keys the value holds', () => {
    const either = z.union([
      z.object({ id: z.string(), note: z.string().optional() }),
      z.object({ note: z.string().nullable() }),
    ])

    expect(withoutAddedNulls({ note: null }, toJson(either))).toStrictEqual({ note: null })
    expect(withoutAddedNulls({ id: 'a', note: null }, toJson(either))).toStrictEqual({ id: 'a' })
  })

  it('removes a null for an optional property inside an array item inside a union member', () => {
    const schema = z.object({
      groups: z.array(
        z.union([
          z.object({
            kind: z.literal('list'),
            items: z.array(z.object({ id: z.string(), note: z.string().optional() })),
          }),
          z.object({ kind: z.literal('count'), size: z.number() }),
        ]),
      ),
    })
    const withNull = {
      groups: [
        {
          kind: 'list',
          items: [
            { id: 'a', note: null },
            { id: 'b', note: 'kept' },
          ],
        },
        { kind: 'count', size: 2 },
      ],
    }
    const omitted = {
      groups: [
        { kind: 'list', items: [{ id: 'a' }, { id: 'b', note: 'kept' }] },
        { kind: 'count', size: 2 },
      ],
    }

    expect(() => schema.parse(withNull)).toThrow()
    expect(schema.parse(withoutAddedNulls(withNull, toJson(schema)))).toStrictEqual(
      schema.parse(omitted),
    )
  })

  it('finds a union member by its constant, keeping a null that member admits', () => {
    const json = toJson(
      z.discriminatedUnion('kind', [
        z.object({
          kind: z.literal('a'),
          status: z.string().default('on'),
          note: z.string().optional(),
        }),
        z.object({ kind: z.literal('b'), note: z.string().nullable() }),
      ]),
    )

    // A reply that left out a key with a default still finds its member.
    expect(withoutAddedNulls({ kind: 'a', note: null }, json)).toStrictEqual({ kind: 'a' })
    expect(withoutAddedNulls({ kind: 'b', note: null }, json)).toStrictEqual({
      kind: 'b',
      note: null,
    })
  })

  // zod writes z.enum and a many-valued z.literal as `enum`, not `const`.
  it.each([
    [
      'a union of z.enum members',
      z.union([
        z.object({ kind: z.enum(['a']), note: z.string().optional() }),
        z.object({ kind: z.enum(['b']), note: z.string().nullable() }),
      ]),
    ],
    [
      'a discriminated union on a z.enum',
      z.discriminatedUnion('kind', [
        z.object({ kind: z.enum(['a']), note: z.string().optional() }),
        z.object({ kind: z.enum(['b']), note: z.string().nullable() }),
      ]),
    ],
    [
      'a many-valued literal member before a single-valued one',
      z.union([
        z.object({ kind: z.literal(['a', 'x']), note: z.string().optional() }),
        z.object({ kind: z.literal('b'), note: z.string().nullable() }),
      ]),
    ],
  ])('finds a union member by its enum in %s', (_label, schema: z.ZodType) => {
    const json = toJson(schema)

    expect(schema.parse(withoutAddedNulls({ kind: 'b', note: null }, json))).toStrictEqual({
      kind: 'b',
      note: null,
    })
    expect(withoutAddedNulls({ kind: 'a', note: null }, json)).toStrictEqual({ kind: 'a' })
  })

  it('finds the member when an optional enum or constant property holds an added null', () => {
    const schema = z.union([
      z.object({
        kind: z.enum(['a']),
        mood: z.enum(['calm', 'tense']).optional(),
        tag: z.literal('t').optional(),
      }),
      z.object({ kind: z.enum(['b']), note: z.string().nullable() }),
    ])
    const json = toJson(schema)

    expect(withoutAddedNulls({ kind: 'a', mood: null }, json)).toStrictEqual({ kind: 'a' })
    expect(withoutAddedNulls({ kind: 'a', tag: null }, json)).toStrictEqual({ kind: 'a' })
  })

  it('prefers a member that admits the nulls over one that admits them only as added', () => {
    const schema = z.union([
      z.object({ kind: z.literal('a').optional(), note: z.string().optional() }),
      z.object({ kind: z.null(), note: z.string().nullable() }),
    ])
    const reply = { kind: null, note: null }

    expect(schema.parse(withoutAddedNulls(reply, toJson(schema)))).toStrictEqual(reply)
  })

  it('reads a null as sent only where the property admits null', () => {
    const schema = z.union([
      z.object({ kind: z.string().optional(), note: z.string().optional() }),
      z.object({ kind: z.null(), note: z.string().nullable() }),
    ])
    const reply = { kind: null, note: null }

    expect(schema.parse(withoutAddedNulls(reply, toJson(schema)))).toStrictEqual(reply)
  })

  it('ranks a nested union by its own members', () => {
    const a = z.object({ x: z.string().optional() })
    const b = z.object({ y: z.number() })
    const c = z.object({ x: z.string().nullable().optional() })
    const schema = z.union([z.union([a, b]), c])

    expect(schema.parse(withoutAddedNulls({ x: null }, toJson(schema)))).toStrictEqual({ x: null })
  })

  it('passes over a member whose property type the value does not fit', () => {
    const schema = z.union([
      z.object({ id: z.number(), note: z.string().nullable() }),
      z.object({ id: z.string(), note: z.string().optional() }),
    ])

    expect(schema.parse(withoutAddedNulls({ id: 'x', note: null }, toJson(schema)))).toStrictEqual({
      id: 'x',
    })
  })

  it.each([
    [
      'a nullable number',
      z.union([
        z.object({ id: z.number().nullable(), note: z.string().nullable() }),
        z.object({ id: z.string(), note: z.string().optional() }),
      ]),
      { id: 'x', note: null },
      { id: 'x' },
    ],
    [
      'a nullable enum',
      z.union([
        z.object({ kind: z.enum(['a']).nullable(), note: z.string().nullable() }),
        z.object({ kind: z.enum(['b']), note: z.string().optional() }),
      ]),
      { kind: 'b', note: null },
      { kind: 'b' },
    ],
  ])(
    'reads a property typed as %s through its union members',
    (_label, schema: z.ZodType, reply, parsed) => {
      expect(schema.parse(withoutAddedNulls(reply, toJson(schema)))).toStrictEqual(parsed)
    },
  )

  it("reads a key a member doesn't name through that member's value schema", () => {
    const schema = z.union([
      z.record(z.string(), z.number()),
      z.object({ note: z.string().optional() }),
    ])

    expect(schema.parse(withoutAddedNulls({ note: null }, toJson(schema)))).toStrictEqual({})
  })

  it('prefers a member the reply completes over one it leaves short', () => {
    const schema = z.union([
      z.object({ kind: z.enum(['a']).optional(), data: z.string() }),
      z.object({ kind: z.null(), data: z.string(), extra: z.string() }),
    ])

    expect(
      schema.parse(withoutAddedNulls({ kind: null, data: 'x' }, toJson(schema))),
    ).toStrictEqual({ data: 'x' })
  })

  it('reads a $ref through the original schema', () => {
    expect(
      withoutAddedNulls({ home: { name: 'h', note: null }, away: null }, REF_SCHEMA),
    ).toStrictEqual({ home: { name: 'h' } })
  })

  it('passes through what the schema does not describe, leaving its input as it was', () => {
    const json = toJson(reply)
    const value = { title: 't', note: null, extra: null }

    expect(withoutAddedNulls(value, json)).toStrictEqual({ title: 't', extra: null })
    expect(value).toStrictEqual({ title: 't', note: null, extra: null })
    expect(withoutAddedNulls('text', json)).toBe('text')
    expect(withoutAddedNulls([null, 1], json)).toStrictEqual([null, 1])
  })
})

// Every schema a structured call parses its reply with: generateStructured's callers in
// lib/pipeline and the wizard's assist.
const REPLY_SCHEMAS: [string, z.ZodType][] = [
  ['fallback classifier', fallbackClassifierSchema],
  ['fallback classifier with suggestions', fallbackClassifierWithSuggestionsSchema],
  ['periodic pass', classifierExtractionSchema],
  ['periodic pass with places', classifierExtractionWithPlacesSchema],
  ['suggestion refresh', suggestionRefreshSchema],
  ['chapter boundary', chapterBoundarySchema],
  ['chapter metadata', chapterMetadataSchema],
  ['chapter part summary', chapterPartSummarySchema],
  ['wizard opening', openingOutputSchema],
  ['wizard title chips', titleChipsSchema],
  ['wizard description', descriptionOutputSchema],
  ['wizard lore', loreSuggestionsSchema],
  ['wizard genre and tone', labeledPromptOutputSchema],
  ['wizard setting', settingOutputSchema],
  ['wizard cast', castSuggestionsSchema],
]

describe('every reply schema, sent natively', () => {
  it.each(REPLY_SCHEMAS)(
    '%s: every property required, closed objects, no default',
    (_name, schema) => {
      const original = toJson(schema)
      const before: unknown = JSON.parse(JSON.stringify(original))
      const sent = nativeJsonSchema(original)

      expect(original).toEqual(before)
      expect(nodesOf(sent).filter(hasDefault)).toEqual([])
      expect(nodesOf(sent).filter((node) => node.oneOf !== undefined)).toEqual([])
      for (const node of nodesOf(sent)) {
        if (!isNode(node.properties)) continue
        expect([...listOf(node.required)].sort()).toEqual(Object.keys(node.properties).sort())
        expect(node.additionalProperties).toBe(false)
      }
      expect(nativeJsonSchema(sent)).toEqual(sent)
    },
  )

  it.each(REPLY_SCHEMAS)(
    '%s: a reply holding null for its optional properties parses as one leaving them out',
    (_name, schema) => {
      const original = toJson(schema)
      const sent = nativeJsonSchema(original)
      const withNulls = sampleOf(original, true)
      const omitted = sampleOf(original, false)

      expect(accepts(original, omitted)).toBe(true)
      expect(accepts(sent, withNulls)).toBe(true)
      if (JSON.stringify(withNulls) !== JSON.stringify(omitted)) {
        expect(accepts(original, withNulls)).toBe(false)
        expect(accepts(sent, omitted)).toBe(false)
      }
      expect(schema.parse(withoutAddedNulls(withNulls, original))).toStrictEqual(
        schema.parse(omitted),
      )
    },
  )

  it('reaches optional properties in the schemas that have them', () => {
    const withOptional = REPLY_SCHEMAS.filter(([, schema]) => {
      const json = toJson(schema)
      return JSON.stringify(sampleOf(json, true)) !== JSON.stringify(sampleOf(json, false))
    }).map(([name]) => name)

    expect(withOptional).toEqual(
      expect.arrayContaining(['fallback classifier', 'periodic pass', 'wizard cast']),
    )
  })
})
