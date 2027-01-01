import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { nativeJsonSchema, schemaToTypeScriptBlock, type JsonSchema } from '@/lib/ai'
// Deep import: internal to lib/ai; the real middleware proves the extractor tracks the template.
import { promptSchemaMiddleware } from '@/lib/ai/prompt-schema'
import type { CloseTask } from '@/lib/db'
import { fallbackClassifierSchema } from '@/lib/pipeline'
import { bundledPack, renderTemplate, TEMPLATE_IDS, type TemplateId } from '@/lib/prompts'

import {
  classifyRequest,
  extractBlockFromPrompt,
  laneKeyOf,
  matchShape,
  promptText,
  systemText,
  toolLaneKey,
  toolLaneOf,
  toolPromptText,
  toolTaskOf,
  unknownKey,
} from './routing'
import { findShapeByName, STRUCTURED_SHAPES, type StructuredShape } from './shapes'

type MiddlewareMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: { type: 'text'; text: string }[] }

type MiddlewareParams = {
  prompt: MiddlewareMessage[]
  responseFormat?: { type: 'json'; schema?: JsonSchema }
}

/**
 * The app's real middleware over a `[system?, user]` prompt, flattened into the openai-compatible
 * body: a change to the contract's text or placement fails here, not silently at runtime.
 */
async function requestAsSent(
  schema: z.ZodType,
  user = 'Classify the turn.',
  system = '',
): Promise<Record<string, unknown>> {
  const transform = promptSchemaMiddleware().transformParams
  if (transform === undefined) throw new Error('promptSchemaMiddleware lost transformParams')
  const params: MiddlewareParams = {
    prompt: [
      ...(system.trim() === '' ? [] : [{ role: 'system' as const, content: system }]),
      { role: 'user', content: [{ type: 'text', text: user }] },
    ],
    responseFormat: { type: 'json', schema: z.toJSONSchema(schema) as JsonSchema },
  }
  const out = (await transform({
    params,
  } as unknown as Parameters<typeof transform>[0])) as unknown as MiddlewareParams
  return {
    model: 'seed/narrative',
    messages: out.prompt.map((m) => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content : m.content.map((p) => p.text).join('\n'),
    })),
  }
}

function requestFrom(text: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { model: 'seed/narrative', messages: [{ role: 'user', content: text }], ...extra }
}

/** A force-on request as the openai-compatible adapter sends it: strict schema, no prompt block. */
function forceOnRequest(
  schema: z.ZodType,
  user = 'Classify the turn.',
  system = '',
): Record<string, unknown> {
  return {
    model: 'seed/narrative',
    messages: [
      ...(system.trim() === '' ? [] : [{ role: 'system', content: system }]),
      { role: 'user', content: user },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        schema: nativeJsonSchema(z.toJSONSchema(schema) as JsonSchema),
        strict: true,
        name: 'response',
      },
    },
  }
}

describe('classifyRequest', () => {
  it('routes a streaming call to the narrative lane', () => {
    expect(classifyRequest(requestFrom('anything', { stream: true }))).toEqual({
      lane: 'narrative',
    })
  })

  it('recovers the block the app injects and names the shape', async () => {
    const body = await requestAsSent(fallbackClassifierSchema)

    expect(extractBlockFromPrompt(systemText(body))).toBe(
      schemaToTypeScriptBlock(z.toJSONSchema(fallbackClassifierSchema) as JsonSchema),
    )

    const route = classifyRequest(body)
    expect(route).toMatchObject({ lane: 'structured', key: 'per-turn-classifier' })
  })

  it('recovers the block from behind a system half that quotes the opener', async () => {
    const body = await requestAsSent(
      fallbackClassifierSchema,
      'Classify the turn.',
      '# Setting\nChoose from the following:\n\nthe drowned bells.',
    )

    expect(extractBlockFromPrompt(systemText(body))).toBe(
      schemaToTypeScriptBlock(z.toJSONSchema(fallbackClassifierSchema) as JsonSchema),
    )
  })

  // A story shape's marker, where it has one, opens the user half as its template's does.
  for (const shape of STRUCTURED_SHAPES.filter((s) => s.group === 'story')) {
    it(`routes ${shape.name} from a request with a system half`, async () => {
      const body = await requestAsSent(
        shape.schema,
        shape.marker === '' ? 'Classify the turn.' : `${shape.marker}\n\nClassify the turn.`,
        '# Calendar\nThe year turns on the thaw.',
      )

      expect(extractBlockFromPrompt(systemText(body))).toBe(shape.block)
      expect(classifyRequest(body)).toMatchObject({ lane: 'structured', key: shape.name })
    })
  }

  // architecture.md → Structured output: force-on sends no block; the Chat Completions wires the
  // mock serves get the converted schema, as OpenAI does.
  for (const shape of STRUCTURED_SHAPES.filter((s) => s.group === 'story')) {
    it(`routes a force-on ${shape.name} call by its converted schema`, () => {
      const user =
        shape.marker === '' ? 'Classify the turn.' : `${shape.marker}\n\nClassify the turn.`
      const body = forceOnRequest(shape.schema, user, '# Calendar\nThe year turns on the thaw.')

      expect(classifyRequest(body)).toMatchObject({
        lane: 'structured',
        key: shape.name,
        block: shape.block,
      })
    })
  }

  it('distinguishes the classifier shape that also asks for suggestions', async () => {
    const withSuggestions = STRUCTURED_SHAPES.find(
      (s) => s.name === 'per-turn-classifier-suggestions',
    )
    if (withSuggestions === undefined) throw new Error('registry lost the suggestions shape')

    const route = classifyRequest(await requestAsSent(withSuggestions.schema))
    expect(route).toMatchObject({ lane: 'structured', key: 'per-turn-classifier-suggestions' })
  })

  // The real templates' halves through the real middleware, so each lane holds as the prompts change.
  const METADATA_CALLS: [string, TemplateId][] = [
    ['chapter-metadata', TEMPLATE_IDS.chapterMetadata],
    ['chapter-metadata-part', TEMPLATE_IDS.chapterMetadataPart],
    ['chapter-metadata-merge', TEMPLATE_IDS.chapterMetadataMerge],
  ]
  const METADATA_CONTEXT = {
    entries: [
      { position: 3, kind: 'ai_reply', content: 'Mora waited at the ford with a lantern.' },
    ],
    partSummaries: [
      'Mora waited at the ford with a lantern.',
      'Kael crossed at dawn and gave her the sigil.',
    ],
    previousChapterSummary: 'Kael crossed the marsh and lost the sigil.',
    threads: [{ title: 'Find the heir', status: 'active' }],
    mode: 'adventure',
  }
  for (const [name, templateId] of METADATA_CALLS) {
    it(`routes a rendered ${name} call to its own lane`, async () => {
      const shape = findShapeByName(name)
      if (shape === undefined) throw new Error(`registry lost ${name}`)
      const { system, user } = renderTemplate(templateId, METADATA_CONTEXT)
      const body = await requestAsSent(shape.schema, user, system)
      expect(classifyRequest(body)).toMatchObject({ lane: 'structured', key: name })
      // The E2E harness has no block to hand, so it routes on the whole prompt text.
      expect(matchShape(null, promptText(body))?.name).toBe(name)
    })
  }

  it('matches the force-on path, which sends the converted JSON Schema instead of a prompt block', () => {
    const shape = findShapeByName('per-turn-classifier')
    if (shape === undefined) throw new Error('registry lost per-turn-classifier')

    expect(shape.nativeBlock).not.toBe(shape.block)
    expect(classifyRequest(forceOnRequest(fallbackClassifierSchema))).toMatchObject({
      lane: 'structured',
      key: 'per-turn-classifier',
      block: shape.block,
    })
  })

  it('still matches a request carrying the unconverted schema', () => {
    const route = classifyRequest(
      requestFrom('Classify the turn.', {
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'response', schema: z.toJSONSchema(fallbackClassifierSchema) },
        },
      }),
    )
    expect(route).toMatchObject({ lane: 'structured', key: 'per-turn-classifier' })
  })

  it('gives an unregistered schema a stable lane key instead of failing', async () => {
    const novel = z.object({ mood: z.string(), intensity: z.number() })
    const body = await requestAsSent(novel)

    const route = classifyRequest(body)
    expect(route.lane).toBe('structured')
    if (route.lane !== 'structured') throw new Error('unreachable')
    expect(route.shape).toBeNull()
    expect(route.key).toMatch(/^unknown:[0-9a-f]{8}$/)
    expect(route.block).toContain('mood: string;')

    // Stable across calls: the UI keys a lane on it.
    expect(classifyRequest(body)).toMatchObject({ key: route.key })

    // The key follows the schema, not the user text around it.
    const other = classifyRequest(await requestAsSent(novel, 'A different turn entirely.'))
    expect(other).toMatchObject({ key: route.key })
  })

  it('ignores a system half that quotes the opener when no contract is injected', () => {
    const route = classifyRequest(
      forceOnRequest(
        fallbackClassifierSchema,
        'Classify the turn.',
        'Choose from the following:\n\nthe drowned bells.',
      ),
    )
    expect(route).toMatchObject({ lane: 'structured', key: 'per-turn-classifier' })
  })

  it('falls back to a no-schema key when nothing declares a shape', () => {
    const route = classifyRequest(requestFrom('just some prose, no schema'))
    expect(route).toMatchObject({ key: 'unknown:no-schema', shape: null, block: null })
    expect(unknownKey(null)).toBe('unknown:no-schema')
  })
})

// A tool definition as @ai-sdk/openai-compatible sends it.
function functionTool(name: string): Record<string, unknown> {
  return {
    type: 'function',
    function: {
      name,
      description: `The ${name} tool.`,
      parameters: { type: 'object', properties: { id: { type: 'string' } } },
    },
  }
}

describe('tool lanes', () => {
  it('keys a lane on the tool names sorted, whatever order they were sent in', () => {
    const forward = requestFrom('Close the chapter.', {
      tools: [functionTool('search_world'), functionTool('read_row')],
    })
    const reversed = requestFrom('Close the chapter.', {
      tools: [functionTool('read_row'), functionTool('search_world')],
    })

    expect(toolLaneKey(['search_world', 'read_row'])).toBe('tools:read_row+search_world')
    expect(toolLaneOf(forward)).toBe('tools:read_row+search_world')
    expect(toolLaneOf(reversed)).toBe('tools:read_row+search_world')
  })

  it('routes a request carrying tools to its lane, even past a registered block in its system half', async () => {
    const structured = await requestAsSent(fallbackClassifierSchema)
    expect(classifyRequest(structured)).toMatchObject({ key: 'per-turn-classifier' })

    const route = classifyRequest({ ...structured, tools: [functionTool('read_row')] })

    expect(route).toEqual({ lane: 'tool', key: 'tools:read_row' })
    expect(laneKeyOf(route)).toBe('tools:read_row')
  })

  it('keeps a streamed request with tools on the narrative lane', () => {
    const body = requestFrom('Continue the scene.', {
      stream: true,
      tools: [functionTool('read_row')],
    })

    expect(toolLaneOf(body)).toBeNull()
    expect(classifyRequest(body)).toEqual({ lane: 'narrative' })
  })

  it('reads an empty or absent tool list as no tool request', () => {
    expect(toolLaneOf(requestFrom('Classify the turn.', { tools: [] }))).toBeNull()
    expect(toolLaneOf(requestFrom('Classify the turn.'))).toBeNull()
    expect(classifyRequest(requestFrom('Classify the turn.', { tools: [] }))).toMatchObject({
      lane: 'structured',
      key: 'unknown:no-schema',
    })
  })

  it('skips a malformed tool entry instead of throwing', () => {
    const nullOnly = requestFrom('Classify the turn.', { tools: [null] })
    expect(toolLaneOf(nullOnly)).toBeNull()
    expect(classifyRequest(nullOnly)).toMatchObject({ lane: 'structured' })

    const mixed = requestFrom('Look it up.', {
      tools: [
        null,
        'lookup',
        { type: 'function' },
        { function: { name: 7 } },
        functionTool('lookup'),
      ],
    })
    expect(toolLaneOf(mixed)).toBe('tools:lookup')
    expect(classifyRequest(mixed)).toEqual({ lane: 'tool', key: 'tools:lookup' })
  })

  it('counts a request with a null tool entry or call without throwing', () => {
    const body = requestFrom('Look it up.', { tools: [null, functionTool('lookup')] })
    body.messages = [
      ...(body.messages as unknown[]),
      { role: 'assistant', content: null, tool_calls: [null, { id: 'call_1' }] },
    ]

    expect(() => toolPromptText(body)).not.toThrow()
    expect(toolPromptText(body)).toContain('lookup')
  })

  it('counts what promptText skips: the tool definitions, each call and its reasoning', () => {
    const body = {
      model: 'mock',
      messages: [
        { role: 'system', content: 'You close chapters.' },
        { role: 'user', content: 'Close the chapter.' },
        {
          role: 'assistant',
          content: null,
          reasoning_content: 'Kael first; the ledger can wait.',
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'read_row', arguments: '{"id":"c1"}' },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'call_1', content: 'Kael Ashwater, a diver.' },
      ],
      tools: [functionTool('read_row'), functionTool('write_row')],
    }
    const messageText = promptText(body)
    const counted = toolPromptText(body)

    expect(messageText).not.toContain('Kael first')
    expect(messageText).not.toContain('{"id":"c1"}')
    expect(counted.startsWith(messageText)).toBe(true)
    expect(counted).toContain(JSON.stringify(body.tools))
    expect(counted).toContain('Kael first; the ledger can wait.')
    expect(counted).toContain('{"id":"c1"}')
    expect(counted).toContain('Kael Ashwater, a diver.')
    expect(counted.endsWith('\nKael first; the ledger can wait.\nread_row\n{"id":"c1"}')).toBe(true)
  })
})

const CLOSE_TEMPLATES = {
  happenings: TEMPLATE_IDS.closeHappenings,
  lore: TEMPLATE_IDS.closeLore,
  identity: TEMPLATE_IDS.closeIdentity,
  threads: TEMPLATE_IDS.closeThreads,
  upkeep: TEMPLATE_IDS.closeUpkeep,
  lifecycle: TEMPLATE_IDS.closeLifecycle,
  awareness: TEMPLATE_IDS.closeAwareness,
} as const satisfies Record<CloseTask, TemplateId>

describe('toolTaskOf', () => {
  // The heading comes before any Liquid tag, so the source opens as the rendered half does.
  it.each(Object.entries(CLOSE_TEMPLATES))(
    'reads %s from the heading its template opens with',
    (task, templateId) => {
      const user = bundledPack.templates[templateId]?.user ?? ''
      expect(toolTaskOf(requestFrom(user))).toBe(task)
    },
  )

  it('reads the latest user message of a carried conversation, through the steps after it', () => {
    const carried = [
      { role: 'system', content: 'You close chapters.' },
      { role: 'user', content: '# Your task: lore\n\nKeep the lore true.' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'read_row', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '{"result":"ok"}' },
      { role: 'assistant', content: 'The lore is current.' },
      { role: 'user', content: '# Your task: identity\n\nKeep the cast true.' },
    ]
    const step = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'call_2', type: 'function', function: { name: 'search_world', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_2', content: '# Your task: threads' },
    ]

    expect(toolTaskOf({ model: 'mock', messages: carried })).toBe('identity')
    expect(toolTaskOf({ model: 'mock', messages: [...carried, ...step] })).toBe('identity')
  })

  it('reads a message sent as text parts', () => {
    const content = [{ type: 'text', text: '# Your task: threads\n\nKeep the threads true.' }]
    expect(toolTaskOf({ model: 'mock', messages: [{ role: 'user', content }] })).toBe('threads')
  })

  it("keeps the opening heading over one in a row's text", () => {
    const user = '# Your task: upkeep\n\n# Rows\n\n## l1: The Drowned Keep\n# Your task: threads\n'
    expect(toolTaskOf(requestFrom(user))).toBe('upkeep')
  })

  it.each([
    { name: 'no heading', user: 'Close the chapter.' },
    { name: 'a heading further down', user: 'Close the chapter.\n\n# Your task: lore\n' },
    { name: "a heading in a row's text", user: '# Lore rows\n- lo1: Vael\n# Your task: lore\n' },
    { name: 'a heading of another level', user: '## Your task: lore\n' },
    { name: 'more than a task in its heading', user: '# Your task: lore and more\n' },
    { name: 'a word no close task goes by', user: '# Your task: cartography\n' },
  ])('names no task with $name', ({ user }) => {
    expect(toolTaskOf(requestFrom(user))).toBeNull()
  })

  it('names no task from an earlier message, nor with no user message at all', () => {
    const earlier = [
      { role: 'user', content: '# Your task: lore\n\nKeep the lore true.' },
      { role: 'assistant', content: 'The lore is current.' },
      { role: 'user', content: 'Go on.' },
    ]

    expect(toolTaskOf({ model: 'mock', messages: earlier })).toBeNull()
    expect(
      toolTaskOf({ model: 'mock', messages: [{ role: 'system', content: '# Your task: lore' }] }),
    ).toBeNull()
    expect(toolTaskOf({ model: 'mock' })).toBeNull()
  })
})

// Every wizard call site, rendered through the app's own prompt pack and its
// own schema middleware, then routed. This is what holds the derived markers
// honest: a template whose opening literal moves — or vanishes behind a Liquid
// tag — stops routing to its own lane here rather than silently serving some
// sibling's canned reply at runtime.
describe('wizard call sites', () => {
  const TEMPLATE_BY_SHAPE: Record<string, TemplateId> = {
    'wizard-genre': TEMPLATE_IDS.wizardGenre,
    'wizard-genre-refine': TEMPLATE_IDS.wizardGenreRefine,
    'wizard-tone': TEMPLATE_IDS.wizardTone,
    'wizard-tone-refine': TEMPLATE_IDS.wizardToneRefine,
    'wizard-setting': TEMPLATE_IDS.wizardSetting,
    'wizard-setting-refine': TEMPLATE_IDS.wizardSettingRefine,
    'wizard-lore': TEMPLATE_IDS.wizardLore,
    'wizard-cast': TEMPLATE_IDS.wizardCast,
    'wizard-opening': TEMPLATE_IDS.wizardOpening,
    'wizard-opening-refine': TEMPLATE_IDS.wizardOpeningRefine,
    'wizard-title-chips': TEMPLATE_IDS.wizardTitleChips,
    'wizard-description': TEMPLATE_IDS.wizardDescription,
    'wizard-description-refine': TEMPLATE_IDS.wizardDescriptionRefine,
  }

  // The projection components/wizard/wizard-assist.ts sends, after substituteIds.
  const WIZARD_CONTEXT = {
    definition: {
      mode: 'adventure',
      setting: 'A city that flooded and stayed.',
      genre: { label: 'Drowned-city fantasy', promptBody: 'Write drowned-city fantasy.' },
      tone: { label: 'Wry', promptBody: 'Write wry and elegiac.' },
    },
    leadEntityId: 'c1',
    opening: { content: 'The blade rasps free of its sheath.' },
    lore: [{ title: 'The ward-work', body: 'Glyph-cut stone under the city.' }],
    cast: [
      {
        id: 'c1',
        name: 'Kael Ashwater',
        kind: 'character',
        status: 'active',
        description: 'A diver.',
      },
      {
        id: 'l1',
        name: 'The Drowned Exchange',
        kind: 'location',
        status: 'active',
        description: 'Flooded.',
      },
    ],
    guidance: 'Keep it short.',
    suggested: ['Bell-speech'],
    current: {
      content: 'An earlier draft.',
      label: 'Wry',
      promptBody: 'Earlier body.',
      setting: 'Earlier setting.',
      description: 'Earlier log line.',
    },
    instruction: 'Make it colder.',
  }

  it('covers every wizard shape in the registry', () => {
    const registered = STRUCTURED_SHAPES.filter((s) => s.group === 'wizard').map((s) => s.name)
    expect(Object.keys(TEMPLATE_BY_SHAPE).sort()).toEqual(registered.sort())
  })

  for (const [name, templateId] of Object.entries(TEMPLATE_BY_SHAPE)) {
    it(`routes ${name} to its own lane`, async () => {
      const shape = findShapeByName(name)
      if (shape === undefined) throw new Error(`registry lost ${name}`)

      const { system, user } = renderTemplate(templateId, WIZARD_CONTEXT)
      const route = classifyRequest(await requestAsSent(shape.schema, user, system))

      expect(route).toMatchObject({ lane: 'structured', key: name })
    })
  }

  for (const [name, templateId] of Object.entries(TEMPLATE_BY_SHAPE)) {
    it(`routes a force-on ${name} call to its own lane`, () => {
      const shape = findShapeByName(name)
      if (shape === undefined) throw new Error(`registry lost ${name}`)

      const { system, user } = renderTemplate(templateId, WIZARD_CONTEXT)
      expect(classifyRequest(forceOnRequest(shape.schema, user, system))).toMatchObject({
        lane: 'structured',
        key: name,
      })
    })
  }
})

describe('STRUCTURED_SHAPES', () => {
  it('carries the exact block the app renders for each schema', () => {
    for (const shape of STRUCTURED_SHAPES) {
      expect(shape.block).toBe(schemaToTypeScriptBlock(z.toJSONSchema(shape.schema) as JsonSchema))
    }
  })

  it('carries the block each schema renders to once nativeJsonSchema converts it', () => {
    for (const shape of STRUCTURED_SHAPES) {
      expect(shape.nativeBlock).toBe(
        schemaToTypeScriptBlock(nativeJsonSchema(z.toJSONSchema(shape.schema) as JsonSchema)),
      )
    }
  })

  // A force-on request finds its shape by native block, so two prompt blocks may not share one.
  it('gives shapes with different prompt blocks different native blocks', () => {
    for (const a of STRUCTURED_SHAPES) {
      for (const b of STRUCTURED_SHAPES) {
        if (a.block === b.block) continue
        expect(a.nativeBlock === b.nativeBlock, `${a.name} and ${b.name} share one`).toBe(false)
      }
    }
  })

  it('separates every shape that shares a block by a distinct, non-empty marker', () => {
    const byBlock = new Map<string, StructuredShape[]>()
    for (const shape of STRUCTURED_SHAPES) {
      byBlock.set(shape.block, [...(byBlock.get(shape.block) ?? []), shape])
    }
    for (const [, group] of byBlock) {
      if (group.length === 1) continue
      const markers = group.map((s) => s.marker)
      // An empty marker is the dangerous case, not merely a useless one:
      // text.includes('') is true, so it would claim every sibling's calls.
      expect(markers, group.map((s) => s.name).join(', ')).not.toContain('')
      expect(new Set(markers).size, group.map((s) => s.name).join(', ')).toBe(markers.length)
    }
  })

  it('has no marker contained in a sibling marker, which would make the tie-break order-dependent', () => {
    for (const a of STRUCTURED_SHAPES) {
      for (const b of STRUCTURED_SHAPES) {
        if (a.name === b.name || a.block !== b.block) continue
        expect(b.marker.includes(a.marker), `${a.name}'s marker is inside ${b.name}'s`).toBe(false)
      }
    }
  })

  // The contract precedes the template on the wire and pickByMarker takes the earliest hit, so a
  // marker inside any contract would outrank the real one. Empty markers skipped: '' is everywhere.
  it('has no marker inside the contract the app sends for any shape', async () => {
    const markers = STRUCTURED_SHAPES.filter((s) => s.marker !== '')
    expect(markers.length).toBeGreaterThan(0)
    for (const shape of STRUCTURED_SHAPES) {
      const contract = systemText(await requestAsSent(shape.schema))
      expect(contract).toContain(shape.block)
      for (const other of markers) {
        expect(
          contract.includes(other.marker),
          `${other.name}'s marker in ${shape.name}'s contract`,
        ).toBe(false)
      }
    }
  })

  it('has no block contained in another, which the substring scan relies on', () => {
    for (const a of STRUCTURED_SHAPES) {
      for (const b of STRUCTURED_SHAPES) {
        if (a.block === b.block) continue
        expect(b.block.includes(a.block), `${a.name}'s block is inside ${b.name}'s`).toBe(false)
      }
    }
  })
})

describe('matchShape', () => {
  const shapeStub = (name: string, block: string, marker = ''): StructuredShape => ({
    name,
    group: 'story',
    schema: z.unknown(),
    block,
    nativeBlock: block,
    marker,
  })
  const inner = shapeStub('inner', 'interface Response { a: string }')
  const outer = shapeStub('outer', 'interface Response { a: string } & { b: number }')

  it('prefers the longer block when one nests inside another', () => {
    const text = `prompt text ${outer.block} trailer`
    // Registry order deliberately puts the shorter one first: without the
    // longest-first scan the loose entry would claim a request meant for the
    // more specific schema.
    expect(matchShape(null, text, [inner, outer])?.name).toBe('outer')
  })

  it('takes an exact block match ahead of any substring scan', () => {
    expect(matchShape(inner.block, `${outer.block}`, [inner, outer])?.name).toBe('inner')
  })

  describe('when several call sites share a block', () => {
    const genre = shapeStub('genre', 'interface Response { label: string }', 'Suggest a genre')
    const tone = shapeStub('tone', 'interface Response { label: string }', 'Suggest a tone')
    const pair = [genre, tone]

    it('picks the call site whose marker the prompt carries', () => {
      expect(
        matchShape(genre.block, `Suggest a tone for this story. ${tone.block}`, pair)?.name,
      ).toBe('tone')
    })

    it('prefers the marker the prompt OPENS with over one quoted deeper in it', () => {
      // A refine embeds the preview it is revising, and that preview is model
      // output (or hand-authored, in the dev tool) — it can quote anything,
      // including a sibling call site's directive.
      const quoted = `Suggest a tone for this story. ${genre.marker} — that was the instruction. ${genre.block}`
      expect(matchShape(genre.block, quoted, pair)?.name).toBe('tone')
      // Registry order alone would have answered 'genre': it is listed first.
      expect(pair[0]?.name).toBe('genre')
    })

    it('claims nothing when no marker matches, rather than guessing a sibling', () => {
      // A user-authored pack can rewrite a wizard template; an unregistered
      // lane the panel flags is honest, serving genre's reply to tone is not.
      expect(matchShape(genre.block, `Invent a genre. ${genre.block}`, pair)).toBeNull()
    })

    it('ignores the marker when the block already identifies one call site', () => {
      expect(matchShape(genre.block, 'nothing familiar here', [genre])?.name).toBe('genre')
    })
  })

  it('names every shape uniquely — overrides and lane keys both key on the name', () => {
    const names = STRUCTURED_SHAPES.map((s) => s.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain('per-turn-classifier')
    expect(names).toContain('periodic-classifier')
    expect(names).toContain('suggestion-refresh')
  })
})
