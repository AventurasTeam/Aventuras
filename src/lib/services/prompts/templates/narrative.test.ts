import { describe, it, expect } from 'vitest'
import { Liquid } from 'liquidjs'
import { storyTemplates } from './narrative'
import { variableIsHonoured } from './templateReferences'
import { TARGET_RESPONSE_LENGTH_VAR } from './narratorSettingReasons'
import { styleReviewVariables } from '#lib/services/ai/sdk/schemas/style.ts'
import type { StyleGuidance } from '#lib/types/index.ts'

const engine = new Liquid()

const review = (overrides: Partial<StyleGuidance> = {}): StyleGuidance => ({
  id: 'r1',
  storyId: 's1',
  entryId: 'e1',
  reviewedEntryCount: 24,
  createdAt: 0,
  overallAssessment: 'Leans on silence.',
  phrases: [
    {
      phrase: 'a beat passed',
      frequency: 7,
      issue: 'Every pause is marked the same way.',
      fix: 'Show the pause through what the characters do.',
      alternatives: ['she waited', 'time stretched'],
    },
    { phrase: 'the room holds', frequency: 4, issue: '', fix: '', alternatives: [] },
  ],
  failure: null,
  ...overrides,
})

const render = (content: string) =>
  engine.parseAndRender(content, {
    chapterSummaries: '<<CHAPTERS>>',
    storyTime: 'Year 1, Day 13',
    tieredContextBlock: '<<WORLDSTATE>>',
    ...styleReviewVariables(review({ overallAssessment: '<<STYLE>>' })),
    inlineImageMode: false,
    visualProseMode: false,
    protagonistName: 'Aria',
  })

describe.each(storyTemplates.map((t) => [t.id, t.content] as const))(
  '%s system prompt',
  (_id, content) => {
    it('puts the chapter summaries ahead of everything that changes each turn', async () => {
      // This ordering is the whole point, not a style choice. The summaries are the largest
      // stable block in the prompt -- byte-identical across turns on a measured run -- and
      // anything volatile in front of them invalidates them for prefix caching. Putting the
      // world-state block back on top would silently cost ~13k tokens of reprocessing every
      // turn, with nothing failing to show for it.
      const out = await render(content)

      expect(out.indexOf('<<CHAPTERS>>')).toBeGreaterThan(-1)
      expect(out.indexOf('<<CHAPTERS>>')).toBeLessThan(out.indexOf('[CURRENT STORY TIME]'))
      expect(out.indexOf('<<CHAPTERS>>')).toBeLessThan(out.indexOf('<<WORLDSTATE>>'))
      expect(out.indexOf('<<WORLDSTATE>>')).toBeLessThan(out.indexOf('<<STYLE>>'))
    })

    it('keeps the rules ahead of the summaries, since they never change at all', async () => {
      const out = await render(content)

      expect(out.indexOf('# Role')).toBeLessThan(out.indexOf('<<CHAPTERS>>'))
    })

    it('emits no template machinery into the prompt', async () => {
      const out = await render(content)

      expect(out).not.toMatch(/\{%|\{\{/)
      expect(out).not.toContain('byte-identical')
    })

    it('omits each optional block cleanly when it is empty', async () => {
      const out = await engine.parseAndRender(content, {
        chapterSummaries: '',
        storyTime: '',
        tieredContextBlock: '',
        ...styleReviewVariables(null),
        inlineImageMode: false,
        visualProseMode: false,
        protagonistName: 'Aria',
      })

      expect(out).not.toContain('[CURRENT STORY TIME]')
      // Deliberately not asserting on blank-line runs: the template carries a few from
      // before this change, and tightening them here would be churn unrelated to ordering.
    })
  },
)

describe.each(storyTemplates.map((t) => [t.id, t.content] as const))(
  '%s — absent optional blocks',
  (_id, content) => {
    it('omits every optional block when the variable is missing entirely, not just empty', async () => {
      // Not the same case as an empty string. Liquid reads an absent variable as nil, and
      // `nil != ''` is true -- so `{% if storyTime != '' %}` *passes* and prints a bare
      // `[CURRENT STORY TIME]` header with nothing under it. Any story without a time
      // tracker hit that. The guards only mean what they read as because
      // `NarrativeService.buildPrompts` seeds every one of these keys to ''.
      const out = await engine.parseAndRender(content, {
        inlineImageMode: false,
        visualProseMode: false,
        protagonistName: 'Aria',
      })

      expect(out).not.toContain('[CURRENT STORY TIME]')
      expect(out).not.toContain('<style_guidance>')
      expect(out).not.toMatch(/\{%|\{\{/)
    })
  },
)

describe.each(storyTemplates.map((t) => [t.id, t.content] as const))(
  '%s — style guidance',
  (_id, content) => {
    const guidance = async (r: StyleGuidance | null) => {
      const out: string = await engine.parseAndRender(content, {
        ...styleReviewVariables(r),
        inlineImageMode: false,
        visualProseMode: false,
        protagonistName: 'Aria',
      })
      const start = out.indexOf('<style_guidance>')
      return start === -1 ? null : out.slice(start, out.indexOf('</style_guidance>') + 17)
    }

    it('words a full review', async () => {
      expect(await guidance(review())).toBe(
        [
          '<style_guidance>',
          'Based on analysis of 24 recent entries.',
          '',
          '<overused_patterns>',
          'Avoid these patterns in what you write next; the alternatives are options, not replacements.',
          '',
          'Pattern: a beat passed',
          'Repetitions: 7 (high)',
          'Issue: Every pause is marked the same way.',
          'Change: Show the pause through what the characters do.',
          'Alternatives:',
          '- she waited',
          '- time stretched',
          '',
          'Pattern: the room holds',
          'Repetitions: 4 (medium)',
          '</overused_patterns>',
          '',
          '<overall_assessment>',
          'Leans on silence.',
          '</overall_assessment>',
          '</style_guidance>',
        ].join('\n'),
      )
    })

    it('leaves out an empty assessment', async () => {
      const out = await guidance(review({ overallAssessment: '' }))
      expect(out).toContain('<overused_patterns>')
      expect(out).not.toContain('<overall_assessment>')
    })

    it('words an assessment without patterns', async () => {
      expect(await guidance(review({ phrases: [] }))).toBe(
        [
          '<style_guidance>',
          'Based on analysis of 24 recent entries.',
          '',
          '<overall_assessment>',
          'Leans on silence.',
          '</overall_assessment>',
          '</style_guidance>',
        ].join('\n'),
      )
    })

    it('renders nothing without patterns or an assessment', async () => {
      expect(await guidance(review({ phrases: [], overallAssessment: '' }))).toBeNull()
      expect(await guidance(null)).toBeNull()
    })
  },
)

const userHalf = (id: string) => {
  const template = storyTemplates.find((t) => t.id === id)
  if (!template?.userContent) throw new Error(`${id} has no userContent`)
  return template.userContent
}

const renderUser = (
  id: string,
  narratorReinforcement: string | undefined,
  pov: string,
  tense: string,
) =>
  engine.parseAndRender(userHalf(id), {
    narratorReinforcement,
    pov,
    tense,
    protagonistName: 'Aria',
  })

describe.each(['adventure', 'creative-writing'])('%s user message', (id) => {
  const povs = ['first', 'second', 'third']

  it('emits no template machinery at any level', async () => {
    for (const level of ['full', 'minimal', 'none']) {
      for (const pov of povs) {
        for (const tense of ['present', 'past']) {
          expect(await renderUser(id, level, pov, tense)).not.toMatch(/\{%|\{\{/)
        }
      }
    }
  })

  it('renders nothing at none', async () => {
    // Whitespace, not '': a level with no branch of its own still leaves the line breaks
    // between the branches that did not match. `joinReinforcement` is what keeps that off
    // the message.
    for (const pov of povs) {
      expect((await renderUser(id, 'none', pov, 'present')).trim()).toBe('')
    }
  })

  it('renders something at full and minimal, and reaches every pov branch', async () => {
    const seen = new Set<string>()
    for (const pov of povs) {
      const full = await renderUser(id, 'full', pov, 'present')
      expect(full.length).toBeGreaterThan(0)
      seen.add(full)
    }
    expect(seen.size).toBe(povs.length)
    expect((await renderUser(id, 'minimal', povs[0], 'present')).length).toBeGreaterThan(0)
  })

  it('varies full with tense', async () => {
    for (const pov of povs) {
      const present = await renderUser(id, 'full', pov, 'present')
      const past = await renderUser(id, 'full', pov, 'past')
      expect(present).toContain('present tense')
      expect(past).toContain('past tense')
      expect(present).not.toBe(past)
    }
  })
})

// What the shipped `full` text must say, rather than the exact bytes it says it in. Pinning
// the wording would fight every edit to the templates, which are meant to be edited; these
// are the properties a reworded template still has to hold.
describe.each(['adventure', 'creative-writing'])('%s — full is complete for every pov', (id) => {
  it('names the point of view it was rendered for', async () => {
    for (const [pov, word] of [
      ['first', 'first person'],
      ['second', 'second person'],
      ['third', 'third person'],
    ]) {
      expect(await renderUser(id, 'full', pov, 'present')).toContain(word)
    }
  })

  it('leaves no unsubstituted variable name behind', async () => {
    // Not asserting the name is present: creative writing's third-person branch never needs
    // it, since it directs the writer rather than describing the protagonist.
    for (const pov of ['first', 'second', 'third']) {
      expect(await renderUser(id, 'full', pov, 'present')).not.toContain('protagonistName')
    }
  })

  it('leaves no dangling example where an assign did not resolve', async () => {
    // The adventure template builds its "I do X" example through {% assign %} inside a
    // nested {% case pov %}. A pov the inner case does not cover renders the example empty
    // and the line reads `-> "..."`, which nothing else here would catch.
    for (const pov of ['first', 'second', 'third']) {
      const out = await renderUser(id, 'full', pov, 'present')
      expect(out).not.toMatch(/->\s*"\.\.\."/)
      expect(out).not.toMatch(/->\s*""/)
    }
  })
})

describe('the agency rule is what the levels actually differ on', () => {
  const AGENCY = /NEVER write/

  it('adventure carries it at full and not below', async () => {
    expect(await renderUser('adventure', 'full', 'second', 'present')).toMatch(AGENCY)
    expect(await renderUser('adventure', 'minimal', 'second', 'present')).not.toMatch(AGENCY)
    expect(await renderUser('adventure', 'none', 'second', 'present')).not.toMatch(AGENCY)
  })

  it('creative writing never carries it, since the author controls every character', async () => {
    for (const level of ['full', 'minimal', 'none']) {
      expect(await renderUser('creative-writing', level, 'third', 'present')).not.toMatch(AGENCY)
    }
  })
})

// The system half and the turn message must agree about the point of view. They disagreed
// for first-person adventures: the system prompt fell through to its second-person branch
// while the turn message named first person.
describe('adventure system prompt covers every pov', () => {
  const adventureSystem = storyTemplates.find((t) => t.id === 'adventure')!.content
  const renderSystem = (pov: string, tense: string) =>
    engine.parseAndRender(adventureSystem, {
      pov,
      tense,
      protagonistName: 'Aria',
      inlineImageMode: false,
      visualProseMode: false,
    })

  it('gives first person its own voice rules in both tenses', async () => {
    for (const tense of ['present', 'past']) {
      const out = await renderSystem('first', tense)
      expect(out).toContain('FIRST PERSON')
      expect(out).not.toContain('SECOND PERSON')
      expect(out).not.toMatch(/Use "you\/your" for the protagonist/)
    }
  })

  it('leaves second and third person as they were', async () => {
    expect(await renderSystem('second', 'present')).toContain('SECOND PERSON')
    expect(await renderSystem('third', 'past')).toContain('THIRD PERSON')
  })

  it('agrees with the turn message about the pov', async () => {
    for (const pov of ['first', 'second', 'third']) {
      const system = await renderSystem(pov, 'present')
      const turn = await renderUser('adventure', 'full', pov, 'present')
      const word = { first: 'FIRST PERSON', second: 'SECOND PERSON', third: 'THIRD PERSON' }[pov]!
      expect(system).toContain(word)
      expect(turn).toContain(word.toLowerCase())
    }
  })
})

describe.each(['adventure', 'creative-writing'])('%s — full survives an unexpected pov', (id) => {
  // `pov` comes from the settings blob with no runtime validation. A `case` without a
  // fallback renders nothing for a value it does not list, which degrades `full` to `none`
  // with no error anywhere.
  it('still renders for a pov the template does not name', async () => {
    for (const pov of ['fourth', 'omniscient']) {
      const out = await renderUser(id, 'full', pov, 'present')
      expect(out.trim().length).toBeGreaterThan(0)
      expect(out).toContain('Your role:')
    }
  })

  it('leaves no dangling example for an unexpected pov', async () => {
    const out = await renderUser(id, 'full', 'fourth', 'present')
    expect(out).not.toMatch(/->\s*"\.\.\."/)
    expect(out).not.toMatch(/->\s*""/)
  })
})

describe.each(['adventure', 'creative-writing'])('%s — full is clean whitespace', (id) => {
  // Whitespace-control slips leak literal spaces that survive into every turn. The
  // machinery and trimmed-emptiness assertions elsewhere do not see them.
  it('has no space before a line break and no double space', async () => {
    for (const pov of ['first', 'second', 'third']) {
      for (const tense of ['present', 'past']) {
        const out = await renderUser(id, 'full', pov, tense)
        expect(out).not.toMatch(/ \n/)
        expect(out).not.toMatch(/ {2}/)
      }
    }
  })
})

// The two templates fall back differently on purpose, each matching its own system half:
// adventure's pov chain ends in SECOND PERSON, creative-writing's in THIRD PERSON. A turn
// message that fell back the other way would contradict the system prompt beside it.
describe('an unexpected pov falls back the way the system half does', () => {
  it('adventure says second person and gives a second-person example', async () => {
    const out = await renderUser('adventure', 'full', 'fourth', 'present')
    expect(out).toContain('second person')
    expect(out).toContain('You push open the heavy door')
    expect(out).not.toContain('fourth person')
  })

  it('creative writing says third person', async () => {
    const out = await renderUser('creative-writing', 'full', 'fourth', 'present')
    expect(out).toContain('third person')
    expect(out).not.toContain('fourth person')
  })
})

// The pack words each length now; these are the properties the shipped wording has to keep,
// not its exact bytes.
const lengthLine = async (id: string, targetResponseLength: string | undefined) => {
  const template = storyTemplates.find((t) => t.id === id)
  if (!template) throw new Error(`no ${id} template`)
  const out: string = await engine.parseAndRender(template.content, {
    targetResponseLength,
    protagonistName: 'Aria',
  })
  const line = out.split('\n').find((l) => l.startsWith('- Length:'))
  if (!line) throw new Error(`${id} rendered no length line for ${targetResponseLength}`)
  return line
}

describe.each(['adventure', 'creative-writing'])('%s — target response length', (id) => {
  const lengths = ['dynamic', 'short', 'medium', 'long']

  it('renders a distinct length line for each of the four lengths', async () => {
    const lines = await Promise.all(lengths.map((length) => lengthLine(id, length)))
    expect(new Set(lines).size).toBe(lengths.length)
    for (const line of lines) expect(line).not.toMatch(/\{%|\{\{/)
  })

  it('falls back to dynamic for a missing or unrecognised length, without naming it', async () => {
    const dynamic = await lengthLine(id, 'dynamic')
    expect(await lengthLine(id, undefined)).toBe(dynamic)
    const unknown = await lengthLine(id, 'enormous')
    expect(unknown).toBe(dynamic)
    expect(unknown).not.toContain('enormous')
  })

  it('is honoured by the shipped pack', () => {
    const template = storyTemplates.find((t) => t.id === id)
    expect(
      variableIsHonoured(TARGET_RESPONSE_LENGTH_VAR, {
        userTemplate: template?.userContent,
        systemTemplate: template?.content,
        customSystemPrompt: undefined,
      }),
    ).toBe(true)
  })
})

describe('each mode words its own lengths', () => {
  it("serves no length in one mode with the other mode's text", async () => {
    for (const length of ['dynamic', 'short', 'medium', 'long']) {
      expect(await lengthLine('adventure', length)).not.toBe(
        await lengthLine('creative-writing', length),
      )
    }
  })
})
