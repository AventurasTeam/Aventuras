import { describe, it, expect } from 'vitest'
import { cleanStructuredText, jsonExtractMiddleware } from './jsonExtract'

const object = '{"phrases":[{"phrase":"eyes widening","frequency":5}],"overallAssessment":"ok"}'
const array = '[{"index":0,"type":"character"},{"index":1,"type":"location"}]'

const wrappings = {
  clean: (json: string) => json,
  'prose before': (json: string) => `Here is my analysis:\n\n${json}`,
  'prose after': (json: string) => `${json}\n\nLet me know if you need more.`,
  fence: (json: string) => '```json\n' + json + '\n```',
  'think block': (json: string) => `<think>Counting openers: 5 of 7.</think>\n${json}`,
  'think block with brackets': (json: string) => `<think>maybe {"a":1} or [2]?</think>\n${json}`,
  'brackets in the prose': (json: string) => `I flagged {3} patterns [roughly]:\n${json}`,
  'an unclosed bracket in the prose': (json: string) => `Patterns { and [ follow:\n${json}`,
  'think block after prose': (json: string) =>
    `Sure. <think>maybe {"a":1} or [2]?</think>\n${json}\nDone {ok}.`,
}

describe('cleanStructuredText', () => {
  for (const [name, wrap] of Object.entries(wrappings)) {
    it(`reaches the schema as the object: ${name}`, () => {
      expect(JSON.parse(cleanStructuredText(wrap(object), 'object'))).toEqual(JSON.parse(object))
    })

    it(`reaches the schema as the array: ${name}`, () => {
      expect(JSON.parse(cleanStructuredText(wrap(array), 'array'))).toEqual(JSON.parse(array))
    })
  }

  it('does not cut without a schema type', () => {
    const text = `Here is my analysis:\n\n${object}`
    expect(JSON.parse(cleanStructuredText(text, undefined))).toEqual([
      'Here is my analysis:',
      JSON.parse(object),
    ])
  })

  /** Runs the middleware over one text reply that finished for `finish`. */
  async function throughMiddleware(text: string, root: 'object' | 'array', finish = 'stop') {
    const result = await jsonExtractMiddleware().wrapGenerate!({
      doGenerate: async () =>
        ({
          content: [{ type: 'text', text }],
          finishReason: { unified: finish, raw: finish },
        }) as never,
      doStream: async () => ({}) as never,
      params: { prompt: [], responseFormat: { type: 'json', schema: { type: root } } },
      model: {} as never,
    })
    const part = result.content[0]
    return part.type === 'text' ? part.text : ''
  }

  it('reads the root type from the request in the middleware', async () => {
    expect(JSON.parse(await throughMiddleware(`Here they are: ${array}`, 'array'))).toEqual(
      JSON.parse(array),
    )
  })

  it('repairs a cut-off reply whole, never taking its first child', async () => {
    const cut =
      '{"phrases": [{"phrase": "a", "frequency": 5, "severity": "high", "alternatives": ["x"]}, ' +
      '{"phrase": "b", "frequency": 4, "severity": "medium", "alternatives": ["half a sugg'
    const repaired = JSON.parse(await throughMiddleware(cut, 'object', 'length'))
    expect(repaired.phrases.map((p: { phrase: string }) => p.phrase)).toEqual(['a', 'b'])
  })

  it('never invents an object from a reply that has none', () => {
    const cleaned = cleanStructuredText('<think>never closed', 'object')
    expect(typeof JSON.parse(cleaned)).not.toBe('object')
  })

  it('passes a bare array through whole when the schema asks for an object', () => {
    const scenes = '[{"sourceText":"a","priority":3},{"sourceText":"b","priority":5}]'
    expect(JSON.parse(cleanStructuredText(`Scenes:\n${scenes}`, 'object'))).toEqual(
      JSON.parse(scenes),
    )
  })

  it('skips a value whose only brackets are inside its strings', () => {
    const reply = `Notes {"note":"use [brackets]"}\n${array}`
    expect(JSON.parse(cleanStructuredText(reply, 'array'))).toEqual(JSON.parse(array))
  })

  it('repairs the enclosing reply rather than taking a child of it', () => {
    const reply = '{"entryUpdates":{"newCharacters":[]},"scene":{"currentLocationName":null},}'
    expect(JSON.parse(cleanStructuredText(reply, 'object'))).toEqual({
      entryUpdates: { newCharacters: [] },
      scene: { currentLocationName: null },
    })
  })

  it('strips a reasoning block that follows an unmatched bracket in the prose', () => {
    expect(
      JSON.parse(cleanStructuredText('Note [ <think>{"x":1}</think> {"x":2}', 'object')),
    ).toEqual({ x: 2 })
  })

  it('keeps a lone think opener inside a JSON string and strips a separate block', () => {
    const reply = '{"phrases":[],"overallAssessment":"Use <think> literally."}'
    expect(cleanStructuredText(`${reply}\n<think>done</think>`, 'object')).toBe(reply)
  })

  it('keeps a think tag inside a JSON string', () => {
    const reply = '{"overallAssessment":"Avoid <think>hidden</think> tags.","phrases":[]}'
    expect(cleanStructuredText(`<think>plan</think>\n${reply}`, 'object')).toBe(reply)
  })
})
