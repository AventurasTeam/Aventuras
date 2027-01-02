import { describe, expect, it } from 'vitest'

import { createEngine, renderWith } from './engine'
import { loadPack, PackLoadError } from './load-pack'
import type { ContextGroup, Pack } from './types'
import { includeEdges, validatePackIncludes } from './validate-includes'

const include = (...ids: string[]): string => ids.map((id) => `{% include '${id}' %}`).join('')

const macro = (source: string, group: ContextGroup = 'staticContent') => ({ group, source })

const packWith = (
  macros: Pack['macros'],
  users: Readonly<Record<string, string>> = { t: 'Go.' },
): Pack => ({
  templates: Object.fromEntries(
    Object.entries(users).map(([id, user]) => [
      id,
      { group: 'generationContext' as const, system: '', user },
    ]),
  ),
  macros,
})

// architecture.md → Variable registry: what LiquidJS would include, and nothing else.
describe('the includes a source holds', () => {
  const ghost = include('ghost')

  it.each([
    ['in double quotes, trimmed', '{%- include "ghost" -%}'],
    ['with a value', "{% include 'ghost' with a %}"],
    ['by a render tag', "{% render 'ghost' %}"],
    ['by a render tag over a list', "{% render 'ghost' for rows as r %}"],
    ['by a layout tag', "{% layout 'ghost' %}x"],
    ['after a layout tag that names none', `{% layout none %}${ghost}`],
    ['in an if', `{% if a %}${ghost}{% endif %}`],
    ['in an else', `{% if a %}{% else %}${ghost}{% endif %}`],
    ['in an elsif', `{% if a %}{% elsif b %}${ghost}{% endif %}`],
    ['in an unless', `{% unless a %}${ghost}{% endunless %}`],
    ["in an unless's else", `{% unless a %}{% else %}${ghost}{% endunless %}`],
    ['in a for', `{% for r in rows %}${ghost}{% endfor %}`],
    ["in a for's else", `{% for r in rows %}{% else %}${ghost}{% endfor %}`],
    ['in a when', `{% case a %}{% when 1 %}${ghost}{% endcase %}`],
    ["in a case's else", `{% case a %}{% else %}${ghost}{% endcase %}`],
    ['in a capture', `{% capture c %}${ghost}{% endcapture %}`],
    ['in a section', `{% section 'lore' %}${ghost}{% endsection %}`],
    ['in a block', `{% block b %}${ghost}{% endblock %}`],
    ['in a tablerow', `{% tablerow r in rows %}${ghost}{% endtablerow %}`],
    ['in a liquid tag', "{% liquid\nif a\ninclude 'ghost'\nendif\n%}"],
    [
      'four blocks deep',
      `{% for r in rows %}{% if a %}{% section 'lore' %}{% capture c %}${ghost}{% endcapture %}{% endsection %}{% endif %}{% endfor %}`,
    ],
  ])('count one %s', (_place, user) => {
    expect(validatePackIncludes(packWith({}, { t: user }))).toEqual([
      {
        templateId: 't',
        templateGroup: 'generationContext',
        macroId: 'ghost',
        reason: 'missing-macro',
      },
    ])
  })

  it.each([
    ['in a comment', `{% comment %}${ghost}{% endcomment %}`],
    ['in a raw block', `{% raw %}${ghost}{% endraw %}`],
    ['in an inline comment', "{% # include 'ghost' %}"],
    ["in a liquid tag's comment", "{% liquid\ncomment\ninclude 'ghost'\nendcomment\n%}"],
    ['that a variable names', '{% include ghost %}'],
    ['that a quoted variable names', '{% include "{{ ghost }}" %}'],
  ])('count none %s', (_place, user) => {
    expect(validatePackIncludes(packWith({}, { t: user }))).toEqual([])
  })

  it('loads and renders a macro whose header comment shows its own include', () => {
    const shown = "{% comment %}{% include 'card', name: lead.name %}{% endcomment %}[{{ name }}]"
    const pack = packWith({ card: macro(shown) }, { t: "{% include 'card', name: 'Kael' %}" })
    expect(renderWith(loadPack(pack).engine, 't', {}).user).toBe('[Kael]')
  })

  it("leaves a source that doesn't parse to its render, which says what is wrong", () => {
    const { engine } = loadPack(packWith({}, { t: `{% if a %}${ghost}` }))
    expect(() => renderWith(engine, 't', {})).toThrow('tag {% if a %} not closed')
  })

  it("takes another template's half for a missing macro, and no part of a cycle", () => {
    const pack = packWith({ m: macro(include('t#user')) }, { t: include('m') })
    expect(validatePackIncludes(pack)).toEqual([
      {
        sourceMacroId: 'm',
        sourceMacroGroup: 'staticContent',
        macroId: 't#user',
        reason: 'missing-macro',
      },
    ])
  })
})

// loadPack runs at the app's first render, so it parses only what can hold an include.
describe('the sources the include check parses', () => {
  it('leave out one without an including tag', () => {
    const pack = packWith({ m: macro('{% probe m %}') }, { t: `{% probe t %}${include('m')}` })
    const engine = createEngine(pack)
    const parsed: string[] = []
    engine.registerTag('probe', {
      parse(token) {
        parsed.push(token.args)
      },
      render: () => '',
    })
    expect([...includeEdges(pack, engine)]).toEqual([
      ['t#system', []],
      ['t#user', ['m']],
      ['m', []],
    ])
    expect(parsed).toEqual(['t'])
  })

  it('cover every tag the engine has that names another source', () => {
    const { tags } = createEngine(packWith({}))
    const including = Object.keys(tags).filter((name) => 'partialScope' in tags[name].prototype)
    expect(including.toSorted()).toEqual(['include', 'layout', 'render'])
  })
})

describe('validatePackIncludes', () => {
  it('accepts a staticContent include from any group', () => {
    const pack: Pack = {
      templates: { t: { group: 'generationContext', system: '', user: `{% include 'fmt' %}` } },
      macros: { fmt: { group: 'staticContent', source: 'FORMAT' } },
    }
    expect(validatePackIncludes(pack)).toEqual([])
  })

  it('rejects a generationContext template including a wizard-tagged macro', () => {
    const pack: Pack = {
      templates: { t: { group: 'generationContext', system: '', user: `{% include 'wiz' %}` } },
      macros: { wiz: { group: 'wizard', source: 'WIZ' } },
    }
    expect(validatePackIncludes(pack)).toEqual([
      {
        templateId: 't',
        macroId: 'wiz',
        reason: 'group-mismatch',
        templateGroup: 'generationContext',
        macroGroup: 'wizard',
      },
    ])
  })

  it('rejects a missing macro', () => {
    const pack: Pack = {
      templates: { t: { group: 'wizard', system: '', user: `{% include 'ghost' %}` } },
      macros: {},
    }
    expect(validatePackIncludes(pack)).toEqual([
      { templateId: 't', macroId: 'ghost', reason: 'missing-macro', templateGroup: 'wizard' },
    ])
  })

  // architecture.md → System and user halves.
  it('rejects a missing macro included only from the system half', () => {
    const pack: Pack = {
      templates: { t: { group: 'wizard', system: `{% include 'ghost' %}`, user: 'Go.' } },
      macros: {},
    }
    expect(validatePackIncludes(pack)).toEqual([
      { templateId: 't', macroId: 'ghost', reason: 'missing-macro', templateGroup: 'wizard' },
    ])
  })

  it('rejects a group-mismatched macro included only from the system half', () => {
    const pack: Pack = {
      templates: {
        t: { group: 'generationContext', system: `{% include 'wiz' %}`, user: 'Go.' },
      },
      macros: { wiz: { group: 'wizard', source: 'WIZ' } },
    }
    expect(validatePackIncludes(pack)).toEqual([
      {
        templateId: 't',
        macroId: 'wiz',
        reason: 'group-mismatch',
        templateGroup: 'generationContext',
        macroGroup: 'wizard',
      },
    ])
  })

  it('reports a macro both halves include once', () => {
    const pack: Pack = {
      templates: {
        t: {
          group: 'generationContext',
          system: `{% include 'wiz' %}`,
          user: `{% include 'wiz' %} {% include 'ghost' %}`,
        },
      },
      macros: { wiz: { group: 'wizard', source: 'WIZ' } },
    }
    expect(validatePackIncludes(pack)).toEqual([
      {
        templateId: 't',
        macroId: 'wiz',
        reason: 'group-mismatch',
        templateGroup: 'generationContext',
        macroGroup: 'wizard',
      },
      {
        templateId: 't',
        macroId: 'ghost',
        reason: 'missing-macro',
        templateGroup: 'generationContext',
      },
    ])
  })
})

// architecture.md → Macros: a macro's edges follow the rule a template's do.
describe('validatePackIncludes over macro edges', () => {
  it('rejects a staticContent macro that includes a grouped one', () => {
    const pack = packWith({
      block: macro(include('row')),
      row: macro('ROW', 'generationContext'),
    })
    expect(validatePackIncludes(pack)).toEqual([
      {
        sourceMacroId: 'block',
        sourceMacroGroup: 'staticContent',
        macroId: 'row',
        reason: 'group-mismatch',
        macroGroup: 'generationContext',
      },
    ])
  })

  it("rejects a grouped macro that includes another group's", () => {
    const pack = packWith({
      block: macro(include('wiz'), 'generationContext'),
      wiz: macro('WIZ', 'wizard'),
    })
    expect(validatePackIncludes(pack)).toEqual([
      {
        sourceMacroId: 'block',
        sourceMacroGroup: 'generationContext',
        macroId: 'wiz',
        reason: 'group-mismatch',
        macroGroup: 'wizard',
      },
    ])
  })

  it("accepts a macro that includes its own group's or a staticContent one", () => {
    const pack = packWith(
      {
        block: macro(include('row', 'fmt'), 'generationContext'),
        row: macro('ROW', 'generationContext'),
        fmt: macro(include('mark')),
        mark: macro('MARK'),
      },
      { t: include('block') },
    )
    expect(validatePackIncludes(pack)).toEqual([])
  })

  it('rejects a macro that includes a missing one', () => {
    expect(validatePackIncludes(packWith({ block: macro(include('ghost'), 'chapter') }))).toEqual([
      {
        sourceMacroId: 'block',
        sourceMacroGroup: 'chapter',
        macroId: 'ghost',
        reason: 'missing-macro',
      },
    ])
  })

  it('reports a bad macro edge once, at the macro, however often it is included', () => {
    const pack = packWith(
      { block: macro(include('row', 'row')), row: macro('ROW', 'generationContext') },
      { t: include('block'), u: include('block') },
    )
    expect(validatePackIncludes(pack)).toEqual([
      {
        sourceMacroId: 'block',
        sourceMacroGroup: 'staticContent',
        macroId: 'row',
        reason: 'group-mismatch',
        macroGroup: 'generationContext',
      },
    ])
  })

  it('takes a name every object inherits for a missing macro', () => {
    const pack = packWith({ block: macro(include('toString')) }, { t: include('constructor') })
    expect(validatePackIncludes(pack)).toEqual([
      {
        templateId: 't',
        templateGroup: 'generationContext',
        macroId: 'constructor',
        reason: 'missing-macro',
      },
      {
        sourceMacroId: 'block',
        sourceMacroGroup: 'staticContent',
        macroId: 'toString',
        reason: 'missing-macro',
      },
    ])
  })

  it("lists the templates' violations, then the macros', then the cycles", () => {
    const pack = packWith(
      { loop: macro(include('loop')), block: macro(include('ghost')) },
      { t: include('phantom') },
    )
    expect(validatePackIncludes(pack)).toEqual([
      {
        templateId: 't',
        templateGroup: 'generationContext',
        macroId: 'phantom',
        reason: 'missing-macro',
      },
      {
        sourceMacroId: 'block',
        sourceMacroGroup: 'staticContent',
        macroId: 'ghost',
        reason: 'missing-macro',
      },
      { reason: 'include-cycle', cycle: ['loop'] },
    ])
  })
})

describe('include cycles', () => {
  const cyclesOf = (sources: Readonly<Record<string, string>>, user = 'Go.') =>
    validatePackIncludes(
      packWith(
        Object.fromEntries(Object.entries(sources).map(([id, source]) => [id, macro(source)])),
        { t: user },
      ),
    )

  it('reports a macro that includes itself as one id', () => {
    expect(cyclesOf({ loop: include('loop') }, include('loop'))).toEqual([
      { reason: 'include-cycle', cycle: ['loop'] },
    ])
  })

  it('reports a three-macro cycle once, from its smallest id, wherever it is entered', () => {
    expect(
      cyclesOf({ c: include('a'), a: include('b'), b: include('c') }, include('b', 'c')),
    ).toEqual([{ reason: 'include-cycle', cycle: ['a', 'b', 'c'] }])
  })

  it('reports a cycle no template reaches', () => {
    expect(cyclesOf({ a: include('b'), b: include('a') })).toEqual([
      { reason: 'include-cycle', cycle: ['a', 'b'] },
    ])
  })

  // A locale's order would start this one at `a`.
  it('takes the smallest id by code unit', () => {
    expect(cyclesOf({ a: include('B'), B: include('a') })).toEqual([
      { reason: 'include-cycle', cycle: ['B', 'a'] },
    ])
  })

  it('reports each of two cycles that share a macro once', () => {
    expect(cyclesOf({ hub: include('b', 'a'), b: include('hub'), a: include('hub') })).toEqual([
      { reason: 'include-cycle', cycle: ['a', 'hub'] },
      { reason: 'include-cycle', cycle: ['b', 'hub'] },
    ])
  })

  it('reports a cycle and the shortcut through it, in include order', () => {
    expect(cyclesOf({ a: include('b', 'c'), b: include('c'), c: include('a') })).toEqual([
      { reason: 'include-cycle', cycle: ['a', 'b', 'c'] },
      { reason: 'include-cycle', cycle: ['a', 'c'] },
    ])
  })

  it('leaves out a macro that only leads into a cycle, or out of one', () => {
    expect(
      cyclesOf({ a: include('m'), m: include('n'), n: include('m', 'z'), z: 'END' }, include('a')),
    ).toEqual([{ reason: 'include-cycle', cycle: ['m', 'n'] }])
  })

  // 2^30 include paths and no cycle. loadPack asks this at the app's first render, so a check that
  // walked the paths would hang it.
  it('answers at once for 30 layers of two macros that each include both of the next', () => {
    const sources: Record<string, string> = {}
    for (let layer = 0; layer < 30; layer += 1) {
      const source = layer < 29 ? include(`layer${layer + 1}a`, `layer${layer + 1}b`) : 'END'
      sources[`layer${layer}a`] = source
      sources[`layer${layer}b`] = source
    }
    expect(Object.keys(sources)).toHaveLength(60)
    expect(cyclesOf(sources, include('layer0a', 'layer0b'))).toEqual([])
  })

  // 2^22 paths lead down the chain and only 45 cycles close, so a check that walked on from where
  // no cycle can close would hang loadPack.
  it('answers at once for a chain of 22 diamonds, each with one include back up it', () => {
    const id = (kind: string, at: number): string => `${kind}${String(at).padStart(2, '0')}`
    const sources: Record<string, string> = { a: include('d00'), d22: include('d21') }
    for (let at = 0; at < 22; at += 1) {
      const back = at === 0 ? 'a' : id('d', at - 1)
      sources[id('d', at)] = include(id('x', at), id('y', at), back)
      sources[id('x', at)] = include(id('d', at + 1))
      sources[id('y', at)] = include(id('d', at + 1))
    }
    expect(Object.keys(sources)).toHaveLength(68)
    // `a` and the first link, then each link to the next by either side: no cycle spans two links.
    const expected = [['a', 'd00']]
    for (let at = 0; at < 22; at += 1) {
      for (const side of ['x', 'y']) expected.push([id('d', at), id(side, at), id('d', at + 1)])
    }
    expect(cyclesOf(sources, include('a'))).toEqual(
      expected.map((cycle) => ({ reason: 'include-cycle', cycle })),
    )
  })

  // Every macro leads back to the smallest id, so a search that scans all the edges for each of them
  // outlasts the test's timeout.
  it('answers at once for 1000 macros that each include the three before', () => {
    const id = (at: number): string => `m${String(at).padStart(4, '0')}`
    const sources = Object.fromEntries(
      Array.from({ length: 1000 }, (_, at) => [
        id(at),
        include(...[at - 1, at - 2, at - 3].filter((to) => to >= 0).map(id)),
      ]),
    )
    expect(cyclesOf(sources, include(id(999)))).toEqual([])
  })
})

describe('loadPack', () => {
  it('throws a typed PackLoadError when includes are incompatible', () => {
    const pack: Pack = {
      templates: { t: { group: 'generationContext', system: '', user: `{% include 'wiz' %}` } },
      macros: { wiz: { group: 'wizard', source: 'WIZ' } },
    }
    expect(() => loadPack(pack)).toThrow(PackLoadError)
  })

  it.each<[string, Pack['macros']]>([
    ['a macro includes a missing one', { block: macro(include('ghost')) }],
    [
      "a macro includes another group's",
      { block: macro(include('wiz')), wiz: macro('WIZ', 'wizard') },
    ],
    ['macros include each other', { a: macro(include('b')), b: macro(include('a')) }],
  ])('throws a typed PackLoadError when %s', (_case, macros) => {
    expect(() => loadPack(packWith(macros))).toThrow(PackLoadError)
  })

  // Every test that renders the bundled pack fails on this error, so its message is what CI shows.
  it('says what is wrong with each include in its message', () => {
    const pack = packWith(
      {
        a: macro(include('b')),
        b: macro(include('a', 'ghost')),
        wiz: macro('WIZ', 'wizard'),
      },
      { t: include('wiz') },
    )
    expect(() => loadPack(pack)).toThrow(
      'pack failed include validation: t (generationContext) may not include wiz (wizard); b includes ghost, which the pack lacks; include cycle: a > b > a',
    )
  })

  it('returns a loaded pack with a render-ready engine for a valid pack', () => {
    const pack: Pack = {
      templates: {
        t: { group: 'generationContext', system: '', user: `ok {% include 'fmt' %}` },
      },
      macros: { fmt: { group: 'staticContent', source: 'FORMAT' } },
    }
    const loaded = loadPack(pack)
    expect(renderWith(loaded.engine, 't', {})).toEqual({ system: '', user: 'ok FORMAT' })
  })
})
