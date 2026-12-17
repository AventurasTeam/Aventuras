import { describe, expect, it } from 'vitest'

import {
  droppedCustomJsonPaths as droppedFromBarrel,
  RESERVED_CUSTOM_JSON_PATHS as reservedFromBarrel,
} from '@/lib/ai'

import {
  droppedCustomJsonPaths,
  keptCustomJson,
  mergeCustomJson,
  RESERVED_CUSTOM_JSON_PATHS,
} from './custom-json'
import { providerInstanceSchema } from '../db'

type Json = Readonly<Record<string, unknown>>

const CHAT_COMPLETIONS = [
  'model',
  'messages',
  'tools',
  'tool_choice',
  'stream',
  'stream_options',
  'max_tokens',
  'max_completion_tokens',
]
const MESSAGES = ['model', 'messages', 'system', 'tools', 'tool_choice', 'stream', 'max_tokens']
const RESPONSES = [
  'model',
  'input',
  'instructions',
  'tools',
  'tool_choice',
  'stream',
  'max_output_tokens',
  'store',
  'include',
]
const GEMINI = [
  'contents',
  'systemInstruction',
  'system_instruction',
  'tools',
  'toolConfig',
  'tool_config',
  'generationConfig.maxOutputTokens',
  'generationConfig.max_output_tokens',
  'generation_config',
]

// Bodies shaped as each wire's adapter builds them.
const CHAT_BODY = {
  model: 'local-model',
  messages: [{ role: 'user', content: 'hi' }],
  max_tokens: 500,
  stream: false,
  stream_options: { include_usage: true },
}
const MESSAGES_BODY = {
  model: 'claude-sonnet-4-5',
  max_tokens: 500,
  system: [{ type: 'text', text: 'The drowned city.' }],
  messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
}
const RESPONSES_BODY = {
  model: 'gpt-5',
  input: [{ role: 'user', content: 'hi' }],
  max_output_tokens: 500,
  store: false,
  include: ['reasoning.encrypted_content'],
  reasoning: { effort: 'medium', summary: 'detailed' },
}
const GEMINI_BODY = {
  contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
  generationConfig: { maxOutputTokens: 500, temperature: 0.7 },
}

function objectAt(path: readonly string[], value: unknown): Record<string, unknown> {
  return path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as Record<
    string,
    unknown
  >
}

function valueAt(json: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (node, key) => (typeof node === 'object' && node !== null ? (node as Json)[key] : undefined),
    json,
  )
}

// Every path to a value that isn't a non-empty plain object, in key order.
function leafPaths(json: Json, at: readonly string[] = []): string[][] {
  return Object.entries(json).flatMap(([key, value]) =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0
      ? leafPaths(value as Json, [...at, key])
      : [[...at, key]],
  )
}

// patterns/model-settings.md → Fields: merged over the body the adapter built.
describe('mergeCustomJson', () => {
  it("merges a nested object key by key, keeping the adapter's keys", () => {
    expect(mergeCustomJson('google', GEMINI_BODY, { generationConfig: { topK: 40 } })).toEqual({
      ...GEMINI_BODY,
      generationConfig: { maxOutputTokens: 500, temperature: 0.7, topK: 40 },
    })
  })

  it('merges at any depth', () => {
    const body = { ...CHAT_BODY, chat_template_kwargs: { a: { b: 1, c: 2 } } }

    expect(
      mergeCustomJson('openai-compatible', body, { chat_template_kwargs: { a: { c: 3, d: 4 } } }),
    ).toEqual({ ...CHAT_BODY, chat_template_kwargs: { a: { b: 1, c: 3, d: 4 } } })
  })

  it('replaces an array rather than merging it', () => {
    expect(
      mergeCustomJson('openai-compatible', { ...CHAT_BODY, stop: ['a', 'b'] }, { stop: ['c'] }),
    ).toEqual({ ...CHAT_BODY, stop: ['c'] })
  })

  it('sends null as null, replacing the value the adapter set', () => {
    expect(
      mergeCustomJson(
        'openai-compatible',
        { ...CHAT_BODY, temperature: 0.7 },
        { temperature: null },
      ),
    ).toEqual({ ...CHAT_BODY, temperature: null })
  })

  it('replaces a scalar with an object, and an object with a scalar', () => {
    const body = { ...CHAT_BODY, response_format: { type: 'json_object' }, seed: 1 }

    expect(
      mergeCustomJson('openai-compatible', body, { response_format: 'text', seed: { value: 2 } }),
    ).toEqual({ ...CHAT_BODY, response_format: 'text', seed: { value: 2 } })
  })

  it('adds a key the adapter did not send', () => {
    expect(mergeCustomJson('anthropic', MESSAGES_BODY, { top_k: 7 })).toEqual({
      ...MESSAGES_BODY,
      top_k: 7,
    })
  })

  it('changes neither the body nor the custom JSON it was given', () => {
    const body = Object.freeze({
      ...GEMINI_BODY,
      generationConfig: Object.freeze({ ...GEMINI_BODY.generationConfig }),
    })
    const customJson = Object.freeze({ generationConfig: Object.freeze({ topK: 40 }) })

    expect(() => mergeCustomJson('google', body, customJson)).not.toThrow()
    expect(body.generationConfig).toEqual({ maxOutputTokens: 500, temperature: 0.7 })
    expect(customJson.generationConfig).toEqual({ topK: 40 })
  })
})

describe('the reserved paths', () => {
  it.each([
    ['openai-compatible', CHAT_COMPLETIONS],
    ['nanogpt', CHAT_COMPLETIONS],
    ['nvidia-nim', CHAT_COMPLETIONS],
    ['openrouter', CHAT_COMPLETIONS],
    ['anthropic', MESSAGES],
    ['stub', MESSAGES],
    ['openai', RESPONSES],
    ['google', GEMINI],
  ] as const)("reserves the %s wire's paths", (type, paths) => {
    expect(RESERVED_CUSTOM_JSON_PATHS[type]).toEqual(paths)
  })

  it('has a row for every provider type, the stub included', () => {
    expect(Object.keys(RESERVED_CUSTOM_JSON_PATHS).sort()).toEqual(
      [...providerInstanceSchema.shape.type.options, 'stub'].sort(),
    )
  })

  it('exports both names from the lib/ai barrel', () => {
    expect(reservedFromBarrel).toBe(RESERVED_CUSTOM_JSON_PATHS)
    expect(droppedFromBarrel).toBe(droppedCustomJsonPaths)
  })

  it.each(Object.keys(RESERVED_CUSTOM_JSON_PATHS) as (keyof typeof RESERVED_CUSTOM_JSON_PATHS)[])(
    "drops each of %s's reserved paths, and returns each",
    (type) => {
      for (const path of RESERVED_CUSTOM_JSON_PATHS[type]) {
        const segments = path.split('.')
        const customJson = objectAt(segments, 'custom')

        expect(droppedCustomJsonPaths(type, customJson)).toEqual([path])
        expect(
          valueAt(mergeCustomJson(type, objectAt(segments, 'adapter'), customJson), segments),
        ).toBe('adapter')
      }
    },
  )
})

describe('droppedCustomJsonPaths', () => {
  it.each([
    ['a number', 4],
    ['null', null],
    ['an array', [1]],
    ['a string', 'all'],
  ])('drops an ancestor of a reserved path holding %s, by its own path', (_label, value) => {
    const customJson = { generationConfig: value }

    expect(droppedCustomJsonPaths('google', customJson)).toEqual(['generationConfig'])
    expect(mergeCustomJson('google', GEMINI_BODY, customJson)).toEqual(GEMINI_BODY)
  })

  it('walks a plain object at an ancestor, dropping only the reserved key inside it', () => {
    const customJson = { generationConfig: { topK: 7, maxOutputTokens: 1 } }

    expect(droppedCustomJsonPaths('google', customJson)).toEqual([
      'generationConfig.maxOutputTokens',
    ])
    expect(mergeCustomJson('google', GEMINI_BODY, customJson)).toEqual({
      ...GEMINI_BODY,
      generationConfig: { maxOutputTokens: 500, temperature: 0.7, topK: 7 },
    })
  })

  it('reads a root key spelled with a dot as one literal key, not a reserved path', () => {
    const customJson = { 'generationConfig.maxOutputTokens': 9 }

    expect(droppedCustomJsonPaths('google', customJson)).toEqual([])
    expect(mergeCustomJson('google', GEMINI_BODY, customJson)).toEqual({
      ...GEMINI_BODY,
      'generationConfig.maxOutputTokens': 9,
    })
  })

  it("returns the paths in the custom JSON's key order", () => {
    expect(
      droppedCustomJsonPaths('openai-compatible', {
        top_k: 1,
        stream: true,
        model: 'x',
        seed: 2,
        max_tokens: 3,
      }),
    ).toEqual(['stream', 'model', 'max_tokens'])
  })

  it('drops a key only on a wire that reserves it', () => {
    expect(droppedCustomJsonPaths('openai-compatible', { system: 'x' })).toEqual([])
    expect(droppedCustomJsonPaths('anthropic', { system: 'x' })).toEqual(['system'])
    expect(droppedCustomJsonPaths('google', { model: 'x' })).toEqual([])
    expect(droppedCustomJsonPaths('openai', { store: true })).toEqual(['store'])
    expect(droppedCustomJsonPaths('openrouter', { store: true })).toEqual([])
  })

  it('returns nothing for an empty custom JSON', () => {
    expect(droppedCustomJsonPaths('google', {})).toEqual([])
  })
})

describe('keptCustomJson', () => {
  it('is the custom JSON less exactly the dropped paths', () => {
    expect(
      keptCustomJson('google', {
        generationConfig: { maxOutputTokens: 1, topK: 7 },
        contents: [],
        safetySettings: [],
      }),
    ).toEqual({ generationConfig: { topK: 7 }, safetySettings: [] })
  })
})

// One rule, not two: whatever the merge leaves out is what droppedCustomJsonPaths names.
describe('one rule', () => {
  it.each([
    [
      'openai-compatible',
      CHAT_BODY,
      {
        model: 'other',
        max_tokens: 1,
        stream_options: { include_usage: false },
        top_k: 7,
        chat_template_kwargs: { enable_thinking: false },
      },
    ],
    [
      'anthropic',
      MESSAGES_BODY,
      { system: 'x', max_tokens: 1, tools: [], top_k: 7, thinking: { type: 'disabled' } },
    ],
    [
      'openai',
      RESPONSES_BODY,
      { input: [], store: true, include: [], service_tier: 'flex', reasoning: { effort: 'low' } },
    ],
    [
      'google',
      GEMINI_BODY,
      { contents: [], generationConfig: { maxOutputTokens: 1, topK: 7 }, safetySettings: [] },
    ],
    ['google', GEMINI_BODY, { generationConfig: null, safetySettings: [] }],
    [
      'google',
      GEMINI_BODY,
      {
        system_instruction: 'x',
        generation_config: { top_k: 7 },
        safetySettings: [],
      },
    ],
  ] as const)(
    'on %s, the merge leaves out exactly what droppedCustomJsonPaths returns',
    (type, body, customJson) => {
      const dropped = droppedCustomJsonPaths(type, customJson).map((path) => path.split('.'))
      const merged = mergeCustomJson(type, body, customJson)

      expect(dropped).not.toEqual([])
      for (const path of leafPaths(customJson)) {
        const isDropped = dropped.some((prefix) => prefix.every((key, i) => path[i] === key))
        expect(valueAt(merged, path)).toEqual(valueAt(isDropped ? body : customJson, path))
      }
    },
  )
})

// Gemini's JSON takes snake_case and camelCase field names alike, so an alias is reserved as its
// twin is.
describe("Google's snake_case and mixed spellings", () => {
  it.each([
    ['system_instruction', { system_instruction: { parts: [{ text: 'x' }] } }, GEMINI_BODY],
    ['tool_config', { tool_config: { function_calling_config: { mode: 'ANY' } } }, GEMINI_BODY],
    [
      'generationConfig.max_output_tokens',
      { generationConfig: { max_output_tokens: 9 } },
      GEMINI_BODY,
    ],
  ])('drops %s and names it', (path, customJson, merged) => {
    expect(droppedCustomJsonPaths('google', customJson)).toEqual([path])
    expect(mergeCustomJson('google', GEMINI_BODY, customJson)).toEqual(merged)
  })

  // A second config object beside the adapter's generationConfig is never sent, whatever it holds.
  it.each([
    ['a sampler key', { generation_config: { top_k: 40 } }],
    ['the output limit', { generation_config: { max_output_tokens: 9 } }],
    ['a camelCase key', { generation_config: { maxOutputTokens: 9 } }],
    ['a scalar', { generation_config: 4 }],
  ])('drops generation_config whole when it holds %s', (_what, customJson) => {
    expect(droppedCustomJsonPaths('google', customJson)).toEqual(['generation_config'])
    expect(mergeCustomJson('google', GEMINI_BODY, customJson)).toEqual(GEMINI_BODY)
  })

  it('reserves the aliases on Google alone', () => {
    expect(
      droppedCustomJsonPaths('openai-compatible', {
        system_instruction: 'x',
        generation_config: 4,
      }),
    ).toEqual([])
    expect(droppedCustomJsonPaths('anthropic', { tool_config: {} })).toEqual([])
  })
})
