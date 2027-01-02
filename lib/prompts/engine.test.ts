import { describe, expect, it } from 'vitest'

import { createEngine, macroGlobals, packIdCollisions, renderWith, templateGlobals } from './engine'
import { registerFilters } from './filters'
import { MACRO_IDS } from './ids'
import type { Pack } from './types'

const pack: Pack = {
  templates: {
    greet: {
      group: 'generationContext',
      system: '',
      user: 'Hi {{ name }}. {% include "footer" %}',
    },
  },
  macros: {
    footer: { group: 'staticContent', source: 'Bye.' },
  },
}

describe('engine', () => {
  it('renders a template synchronously, resolving includes from the in-memory map', () => {
    const engine = createEngine(pack)
    expect(renderWith(engine, 'greet', { name: 'Aria' }).user).toBe('Hi Aria. Bye.')
  })

  it('throws when a template and a macro share an id', () => {
    expect(() =>
      createEngine({
        templates: { dup: { group: 'generationContext', system: '', user: 'T' } },
        macros: { dup: { group: 'staticContent', source: 'M' } },
      }),
    ).toThrow(/id collision: 'dup'/)
  })

  it('throws when a macro id would replace a template half', () => {
    expect(() =>
      createEngine({
        templates: { t: { group: 'generationContext', system: '', user: 'T' } },
        macros: { 't#user': { group: 'staticContent', source: 'M' } },
      }),
    ).toThrow(/id collision: 't#user'/)
  })

  it('lists every colliding macro id in pack order, and throws on the first', () => {
    const colliding: Pack = {
      templates: {
        t: { group: 'generationContext', system: '', user: 'T' },
        dup: { group: 'generationContext', system: '', user: 'T' },
      },
      macros: {
        't#user': { group: 'staticContent', source: 'M' },
        fine: { group: 'staticContent', source: 'M' },
        't#system': { group: 'staticContent', source: 'M' },
        dup: { group: 'staticContent', source: 'M' },
      },
    }
    expect(packIdCollisions(colliding)).toEqual(['t#user', 't#system', 'dup'])
    expect(() => createEngine(colliding)).toThrow(
      "pack id collision: 't#user' is already registered as a template or half",
    )
  })

  it('finds no collision where every id is its own, one every object inherits included', () => {
    expect(
      packIdCollisions({
        ...pack,
        macros: { ...pack.macros, constructor: { group: 'staticContent' as const, source: 'M' } },
      }),
    ).toEqual([])
  })
})

// LiquidJS skips a filter it doesn't know without an error, so a lost or misspelled name shows
// only in what a render gives.
describe('custom filters', () => {
  // No two of the selectors below keep the same rows.
  const rows = [
    { id: 'c1', kind: 'character', status: 'active' },
    { id: 'l1', kind: 'location', status: 'staged' },
    { id: 'c2', kind: 'character', status: 'retired' },
    { id: 'l2', kind: 'location', status: 'active' },
  ]
  const circular: Record<string, unknown> = {}
  circular.self = circular
  const context = { rows, broken: 'two\n\n lines', circular }
  const idsKept = (selector: string): string => `{{ rows | ${selector} | map: 'id' | join: ' ' }}`

  const CASES: readonly [name: string, source: string, text: string][] = [
    ['by_kind', idsKept("by_kind: 'character'"), 'c1 c2'],
    ['active', idsKept('active'), 'c1 l2'],
    ['staged', idsKept('staged'), 'l1'],
    ['recent', idsKept('recent: 2'), 'c2 l2'],
    ['prose_join', "{{ rows | map: 'id' | prose_join }}", 'c1, l1, c2, and l2'],
    ['one_line', '{{ broken | one_line }}', 'two lines'],
    // LiquidJS has a `json` of its own, which throws on the circular value.
    ['json', '{{ broken | json }}[{{ circular | json }}]', '"two\\n\\n lines"[]'],
  ]

  it.each(CASES)('renders %s by its name', (_name, user, text) => {
    const engine = createEngine({
      templates: { f: { group: 'generationContext', system: '', user } },
      macros: {},
    })
    expect(renderWith(engine, 'f', context).user).toBe(text)
  })

  it('has a case for every filter it registers', () => {
    const registered: string[] = []
    registerFilters({ registerFilter: (name: string) => registered.push(name) } as never)
    expect(CASES.map(([name]) => name).toSorted()).toEqual(registered.toSorted())
  })
})

// The bundled templates include a macro once per row, so an uncached engine re-parses it per row.
describe('parse cache', () => {
  const looped = (macroSource: string): Pack => ({
    templates: {
      t: {
        group: 'generationContext',
        system: '',
        user: "{% for r in rows %}{% include 'm', r: r %}{% endfor %}",
      },
    },
    macros: { m: { group: 'staticContent', source: macroSource } },
  })

  it('parses an included macro once across rows and renders', () => {
    const engine = createEngine(looped('{% probe %}{{ r }}'))
    let parses = 0
    engine.registerTag('probe', {
      parse() {
        parses += 1
      },
      render() {
        return ''
      },
    })

    expect(renderWith(engine, 't', { rows: ['a', 'b', 'c'] }).user).toBe('abc')
    expect(renderWith(engine, 't', { rows: ['a', 'b', 'c'] }).user).toBe('abc')
    expect(renderWith(engine, 't', { rows: ['d'] }).user).toBe('d')
    expect(parses).toBe(1)
  })

  it("keeps each engine's cache to its own pack", () => {
    const first = createEngine(looped('<{{ r }}>'))
    const second = createEngine(looped('[{{ r }}]'))

    expect(renderWith(first, 't', { rows: ['a'] }).user).toBe('<a>')
    expect(renderWith(second, 't', { rows: ['a'] }).user).toBe('[a]')
    expect(renderWith(first, 't', { rows: ['b'] }).user).toBe('<b>')
  })
})

// architecture.md → System and user halves.
describe('template halves', () => {
  const halves: Pack = {
    templates: {
      both: {
        group: 'generationContext',
        system: 'You narrate for {{ name }}.',
        user: 'What does {{ name }} do? {% include "footer" %}',
      },
      systemInclude: {
        group: 'generationContext',
        system: 'Rules. {% include "footer" %}',
        user: 'Go.',
      },
      emptyUser: { group: 'generationContext', system: 'Rules.', user: '' },
      whitespaceUser: {
        group: 'generationContext',
        system: 'Rules.',
        user: '{% if never %}x{% endif %} \n ',
      },
      blankSystem: { group: 'generationContext', system: '', user: 'Go, {{ name }}.' },
    },
    macros: { footer: { group: 'staticContent', source: 'Bye.' } },
  }

  it('renders both halves against the same context', () => {
    expect(renderWith(createEngine(halves), 'both', { name: 'Aria' })).toEqual({
      system: 'You narrate for Aria.',
      user: 'What does Aria do? Bye.',
    })
  })

  it('resolves an include from the system half', () => {
    expect(renderWith(createEngine(halves), 'systemInclude', {}).system).toBe('Rules. Bye.')
  })

  it.each(['emptyUser', 'whitespaceUser'])(
    'throws, naming the template, when %s renders a blank user half',
    (templateId) => {
      expect(() => renderWith(createEngine(halves), templateId, {})).toThrow(
        `template '${templateId}' rendered a blank user half`,
      )
    },
  )

  it('renders a blank system half as an empty string', () => {
    expect(renderWith(createEngine(halves), 'blankSystem', { name: 'Aria' })).toEqual({
      system: '',
      user: 'Go, Aria.',
    })
  })
})

// buildGenerationContext skips the query behind a variable this reports as
// unread, so a variable it misses is a silently empty one — no render error, a
// truncated prompt.
describe('templateGlobals', () => {
  const globalsFor = (source: string, macros: Pack['macros'] = {}) => [
    ...templateGlobals(
      createEngine({
        templates: { t: { group: 'generationContext', system: '', user: source } },
        macros,
      }),
      't',
    ),
  ]

  it('reports the variables a template reads directly', () => {
    expect(globalsFor('{{ name }}{% if piggybackFires %}x{% endif %}').toSorted()).toEqual([
      'name',
      'piggybackFires',
    ])
  })

  it('follows an include into a macro that reads a variable the template never names', () => {
    const globals = globalsFor("Hi {% include 'buffer' %}", {
      buffer: {
        group: 'generationContext',
        source: '{% for e in entries %}{{ e.content }}{% endfor %}',
      },
    })
    expect(globals).toContain('entries')
  })

  it('follows a chain of includes', () => {
    const globals = globalsFor("{% include 'outer' %}", {
      outer: { group: 'generationContext', source: "{% include 'inner' %}" },
      inner: { group: 'generationContext', source: '{{ sceneMetadata.summary }}' },
    })
    expect(globals).toContain('sceneMetadata')
  })

  // A macro taking arguments (the bundled entity-state macro): its hash keys are the macro's own
  // names, and only the value expressions are reads of the caller's context.
  it("takes an include's arguments as the macro's own names, their values as reads", () => {
    const macros = {
      m: {
        group: 'generationContext' as const,
        source: '{% if here %}{{ e.name }}{% endif %}{% if ids %}x{% endif %}',
      },
    }
    expect(
      globalsFor(
        "{% for e in rows %}{% include 'm', e: e, here: true, ids: flag %}{% endfor %}",
        macros,
      ).toSorted(),
    ).toEqual(['flag', 'rows'])
    // The hazard the bundled templates guard against: a site that leaves an argument out reads it.
    expect(
      globalsFor(
        "{% for e in rows %}{% include 'm', e: e, here: true %}{% endfor %}",
        macros,
      ).toSorted(),
    ).toEqual(['ids', 'rows'])
  })

  it('excludes a name the template assigns itself', () => {
    expect(globalsFor("{% assign lastTurns = 'x' %}{{ lastTurns }}{{ entries }}")).toEqual([
      'entries',
    ])
  })

  // A half is asked for first: a union and a half memoized under one key would
  // hand the later union call the user half alone.
  it('unions both halves, and reports one half alone when asked', () => {
    const engine = createEngine({
      templates: {
        t: {
          group: 'generationContext',
          system: '{{ calendarVocabulary }}',
          user: '{% for e in entries %}{{ e.content }}{% endfor %}',
        },
      },
      macros: {},
    })

    expect([...templateGlobals(engine, 't', 'user')]).toEqual(['entries'])
    expect([...templateGlobals(engine, 't')].toSorted()).toEqual(['calendarVocabulary', 'entries'])
    expect([...templateGlobals(engine, 't', 'system')]).toEqual(['calendarVocabulary'])
  })
})

describe('macroGlobals', () => {
  // A close macro that includes another is checked through it, as the stability check relies on.
  it('follows an include into a macro that reads a variable the outer one never names', () => {
    const engine = createEngine({
      templates: {},
      macros: {
        [MACRO_IDS.closeInstructions]: {
          group: 'chapter',
          source: "{{ mode }}{% include 'inner' %}",
        },
        inner: { group: 'chapter', source: '{{ x }}' },
      },
    })
    expect([...macroGlobals(engine, MACRO_IDS.closeInstructions)].toSorted()).toEqual(['mode', 'x'])
  })

  it('takes any macro id, not the shipped ones alone', () => {
    const engine = createEngine({
      templates: {},
      macros: { row: { group: 'chapter', source: '{{ x }}' } },
    })
    expect([...macroGlobals(engine, 'row')]).toEqual(['x'])
  })
})
