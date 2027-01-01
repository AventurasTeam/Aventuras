import { ParseError, type Template } from 'liquidjs'
import { describe, expect, it } from 'vitest'

import { createEngine } from './engine'
import { filtersOf, walkSource } from './template-walk'
import type { Pack } from './types'

const packOf = (user: string, macros: Readonly<Record<string, string>> = {}): Pack => ({
  templates: { t: { group: 'generationContext', system: '', user } },
  macros: Object.fromEntries(
    Object.entries(macros).map(([id, source]) => [id, { group: 'staticContent' as const, source }]),
  ),
})

const walk = (pack: Pack, followIncludes: boolean, sourceKey = 't#user'): Template[] =>
  walkSource(createEngine(pack), sourceKey, { followIncludes })

const textsOf = (nodes: readonly Template[]): string[] =>
  nodes.map((node) => node.token.getText().trim())

const filterNames = (nodes: readonly Template[]): string[] =>
  nodes.flatMap(filtersOf).map((filter) => filter.name)

describe('walkSource', () => {
  it('returns every node of a half, depth first in source order', () => {
    const pack = packOf(
      'a{% if x %}b{{ y }}{% else %}c{% endif %}{% for r in rows %}d{% endfor %}e',
    )
    expect(textsOf(walk(pack, true))).toEqual([
      'a',
      '{% if x %}',
      'b',
      '{{ y }}',
      'c',
      '{% for r in rows %}',
      'd',
      'e',
    ])
  })

  it('reads the half its key names', () => {
    const pack: Pack = {
      templates: { t: { group: 'generationContext', system: '{{ s }}', user: '{{ u }}' } },
      macros: {},
    }
    expect(textsOf(walk(pack, true, 't#system'))).toEqual(['{{ s }}'])
    expect(textsOf(walk(pack, true, 't#user'))).toEqual(['{{ u }}'])
  })

  it("returns a macro's body once and each of its tags", () => {
    const pack = packOf("{% include 'm' %}{% include 'm' %}", { m: '[{{ x }}]' })
    expect(textsOf(walk(pack, true))).toEqual([
      "{% include 'm' %}",
      '[',
      '{{ x }}',
      ']',
      "{% include 'm' %}",
    ])
  })

  it('follows an include two macros deep', () => {
    const pack = packOf("{% include 'outer' %}", {
      outer: "{% include 'inner' %}",
      inner: '{{ x | upcase }}',
    })
    expect(filterNames(walk(pack, true))).toEqual(['upcase'])
  })

  it('ends on an include cycle, from a template or from a macro in it', () => {
    const pack = packOf("{% include 'a' %}", {
      a: "{% include 'b' %}",
      b: "{% include 'a' %}{{ x | upcase }}",
    })
    expect(textsOf(walk(pack, true))).toEqual([
      "{% include 'a' %}",
      "{% include 'b' %}",
      "{% include 'a' %}",
      '{{ x | upcase }}',
    ])
    expect(textsOf(walk(pack, true, 'a'))).toEqual([
      "{% include 'b' %}",
      "{% include 'a' %}",
      '{{ x | upcase }}',
    ])
  })

  it('stays in the source when not following, its include tags among the nodes', () => {
    const pack = packOf("{% include 'm' %}{{ y | upcase }}", { m: '{{ x | downcase }}' })
    expect(textsOf(walk(pack, false))).toEqual(["{% include 'm' %}", '{{ y | upcase }}'])
  })

  it('follows a render tag into its macro as it does an include', () => {
    const pack = packOf("{% render 'm', x: y %}", { m: '{{ x | upcase }}' })
    expect(textsOf(walk(pack, true))).toEqual(["{% render 'm', x: y %}", '{{ x | upcase }}'])
  })

  // A layout tag's children are the rest of its own source and its partial's nodes together.
  it('keeps the nodes after a layout tag whose macro was already entered', () => {
    const pack = packOf("{% include 'm' %}{% layout 'm' %}{{ x | upcase }}", { m: 'M' })
    expect(textsOf(walk(pack, true))).toEqual([
      "{% include 'm' %}",
      'M',
      "{% layout 'm' %}",
      '{{ x | upcase }}',
    ])
  })

  it("goes into a layout tag's macro only when following, and keeps the tag's own nodes", () => {
    const pack = packOf("{% layout 'm' %}{{ x | upcase }}", { m: 'M' })
    expect(textsOf(walk(pack, true))).toEqual(["{% layout 'm' %}", '{{ x | upcase }}', 'M'])
    expect(textsOf(walk(pack, false))).toEqual(["{% layout 'm' %}", '{{ x | upcase }}'])
  })

  it.each([true, false])(
    'returns an include by variable as a tag with no partial scope (following: %s)',
    (followIncludes) => {
      const nodes = walk(packOf('{% include which %}', { m: '{{ x }}' }), followIncludes)
      expect(textsOf(nodes)).toEqual(['{% include which %}'])
      expect(nodes[0]?.partialScope).toBeTypeOf('function')
      expect(nodes[0]?.partialScope?.()).toBeUndefined()
    },
  )

  it('throws what a parse throws, a macro only when following', () => {
    const broken = '{% if x %}'
    expect(() => walk(packOf(broken), false)).toThrow(ParseError)

    const brokenMacro = packOf("{% include 'm' %}", { m: broken })
    expect(() => walk(brokenMacro, true)).toThrow(ParseError)
    expect(textsOf(walk(brokenMacro, false))).toEqual(["{% include 'm' %}"])

    const missingMacro = packOf("{% include 'ghost' %}")
    expect(() => walk(missingMacro, true)).toThrow(/ENOENT/)
    expect(textsOf(walk(missingMacro, false))).toEqual(["{% include 'ghost' %}"])
  })
})

describe('filtersOf', () => {
  it.each([
    ['an output', '{{ x | upcase | append: y }}', ['upcase', 'append']],
    ['an if condition', '{% if x | size %}a{% endif %}', ['size']],
    ['an elsif condition', '{% if x %}a{% elsif y | first %}b{% endif %}', ['first']],
    ['an unless condition', '{% unless x | last %}a{% endunless %}', ['last']],
    ['an assign', '{% assign y = x | strip %}', ['strip']],
    ['a case', "{% case x | downcase %}{% when 'a' %}b{% endcase %}", ['downcase']],
    ['a section', "{% section 'lore' %}{{ x | strip }}{% endsection %}", ['strip']],
    ['a capture', '{% capture y %}{{ x | strip }}{% endcapture %}', ['strip']],
    [
      'a liquid tag',
      '{% liquid\n  assign y = x | upcase\n  echo y | downcase\n%}',
      ['upcase', 'downcase'],
    ],
  ])('finds the filters in %s', (_place, source, names) => {
    expect(filterNames(walk(packOf(source), true))).toEqual(names)
  })

  it('finds a filter the engine does not know', () => {
    expect(filterNames(walk(packOf('{{ x | nosuch }}'), true))).toEqual(['nosuch'])
  })

  it('finds none in text, or in arguments that are bare tokens', () => {
    const source = "text{% for x in xs limit: 2 %}{% cycle 'a', 'b' %}{% endfor %}"
    const nodes = walk(packOf(`${source}{% include 'm', x: y %}`, { m: 'M' }), true)
    expect(nodes).toHaveLength(5)
    expect(nodes.flatMap(filtersOf)).toEqual([])
  })
})
