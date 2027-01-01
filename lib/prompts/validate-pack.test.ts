import { describe, expect, it } from 'vitest'

import { createEngine } from './engine'
import { TEMPLATE_IDS } from './ids'
import type { PromptRegistry } from './templateContextMap'
import type { ContextGroup, MacroEntry, Pack, TemplateEntry } from './types'
import { validatePackVariables } from './validate-pack'

// Two templates, t and u, whose renders supply `declared` and `rows`.
const REGISTRY: PromptRegistry = {
  templateGroups: { t: 'generationContext', u: 'generationContext' },
  variables: {
    generationContext: [],
    classifierContext: [],
    wizard: [],
    chapter: [],
    staticContent: [],
  },
  templateVariables: { t: ['declared', 'rows'], u: ['declared', 'rows'] },
  displayGroups: {},
}

const template = (
  user: string,
  system = '',
  group: ContextGroup = 'generationContext',
): TemplateEntry => ({ group, system, user })

const macro = (source: string, group: ContextGroup = 'staticContent'): MacroEntry => ({
  group,
  source,
})

const check = (templates: Pack['templates'], macros: Pack['macros'] = {}) =>
  validatePackVariables({ templates, macros }, REGISTRY)

describe('validatePackVariables: the pack as a whole', () => {
  it('reports every id collision and nothing else, since no engine can be built', () => {
    expect(
      check(
        { t: template('{{ stray }}') },
        { 't#user': macro('A'), fine: macro('B'), t: macro("{% include 'ghost' %}") },
      ),
    ).toEqual([
      { kind: 'id-collision', id: 't#user' },
      { kind: 'id-collision', id: 't' },
    ])
  })

  it('wraps a missing macro', () => {
    expect(check({ t: template("{% include 'ghost' %}") })).toEqual([
      {
        kind: 'include-violation',
        violation: {
          templateId: 't',
          templateGroup: 'generationContext',
          macroId: 'ghost',
          reason: 'missing-macro',
        },
      },
    ])
  })

  it('wraps a group mismatch, and still checks the template', () => {
    expect(
      check(
        { t: template("{% include 'wiz' %}{{ stray }}") },
        { wiz: macro('{{ lead }}', 'wizard') },
      ),
    ).toEqual([
      {
        kind: 'include-violation',
        violation: {
          templateId: 't',
          templateGroup: 'generationContext',
          macroId: 'wiz',
          reason: 'group-mismatch',
          macroGroup: 'wizard',
        },
      },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'lead' },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'stray' },
    ])
  })

  it('wraps an include cycle', () => {
    expect(
      check(
        { t: template('Go.') },
        { a: macro("{% include 'b' %}"), b: macro("{% include 'a' %}") },
      ),
    ).toEqual([
      { kind: 'include-violation', violation: { reason: 'include-cycle', cycle: ['a', 'b'] } },
    ])
  })

  // `unmapped` is in no registry map either, and gets no issue for that.
  it('gives a template that reaches a missing macro or a cycle no issue of its own', () => {
    expect(
      check(
        {
          t: template("{{ stray | nosuch }}{% include 'outer' %}"),
          unmapped: template('Go.', "{% include 'loop' %}"),
          u: template('{{ stray }}'),
        },
        {
          outer: macro("{% include 'inner' %}"),
          inner: macro("{% include 'ghost' %}"),
          loop: macro("{{ stray }}{% include 'loop' %}"),
        },
      ),
    ).toEqual([
      {
        kind: 'include-violation',
        violation: {
          sourceMacroId: 'inner',
          sourceMacroGroup: 'staticContent',
          macroId: 'ghost',
          reason: 'missing-macro',
        },
      },
      { kind: 'include-violation', violation: { reason: 'include-cycle', cycle: ['loop'] } },
      { kind: 'undeclared-variable', templateId: 'u', half: 'user', name: 'stray' },
    ])
  })

  it.each<[string, PromptRegistry]>([
    ['group', { ...REGISTRY, templateGroups: {} }],
    ['entry', { ...REGISTRY, templateVariables: {} }],
  ])('reports a template with no %s, checking its filters and not its reads', (_map, registry) => {
    expect(
      validatePackVariables(
        { templates: { t: template('{{ stray | nosuch }}') }, macros: {} },
        registry,
      ),
    ).toEqual([
      { kind: 'unmapped-template', templateId: 't' },
      { kind: 'unknown-filter', templateId: 't', half: 'user', name: 'nosuch' },
    ])
  })

  it('takes a template id every object inherits for an unmapped one', () => {
    expect(check({ constructor: template('{{ stray }}'), toString: template('Go.') })).toEqual([
      { kind: 'unmapped-template', templateId: 'constructor' },
      { kind: 'unmapped-template', templateId: 'toString' },
    ])
  })

  it("reports a template whose group isn't the registry's, and checks it against its entry", () => {
    expect(check({ t: template('{{ declared }}{{ stray }}', '', 'wizard') })).toEqual([
      {
        kind: 'template-group-mismatch',
        templateId: 't',
        group: 'wizard',
        registryGroup: 'generationContext',
      },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'stray' },
    ])
  })

  it('lists violations, then templates in pack order, system before user', () => {
    expect(
      check(
        {
          t: template("{{ beta }}{% include 'shared' %}", '{{ zeta }}{{ alpha | nosuch }}'),
          stray: template('{{ x | nosuch }}'),
          u: template('{{ delta }}', '', 'chapter'),
        },
        {
          shared: macro('{{ gamma }}'),
          loop: macro("{% include 'loop' %}"),
          bad: macro("{% include 'ghost' %}"),
        },
      ),
    ).toEqual([
      {
        kind: 'include-violation',
        violation: {
          sourceMacroId: 'bad',
          sourceMacroGroup: 'staticContent',
          macroId: 'ghost',
          reason: 'missing-macro',
        },
      },
      { kind: 'include-violation', violation: { reason: 'include-cycle', cycle: ['loop'] } },
      { kind: 'undeclared-variable', templateId: 't', half: 'system', name: 'alpha' },
      { kind: 'undeclared-variable', templateId: 't', half: 'system', name: 'zeta' },
      { kind: 'unknown-filter', templateId: 't', half: 'system', name: 'nosuch' },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'beta' },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'gamma' },
      { kind: 'unmapped-template', templateId: 'stray' },
      { kind: 'unknown-filter', templateId: 'stray', half: 'user', name: 'nosuch' },
      {
        kind: 'template-group-mismatch',
        templateId: 'u',
        group: 'chapter',
        registryGroup: 'generationContext',
      },
      { kind: 'undeclared-variable', templateId: 'u', half: 'user', name: 'delta' },
    ])
  })

  it('checks against the shipped registry when given none', () => {
    const templates = {
      [TEMPLATE_IDS.closeLore]: template('{{ closeLore }}{{ entries }}', '', 'chapter'),
    }
    expect(validatePackVariables({ templates, macros: {} })).toEqual([
      {
        kind: 'undeclared-variable',
        templateId: TEMPLATE_IDS.closeLore,
        half: 'user',
        name: 'entries',
      },
    ])
  })
})

describe('validatePackVariables: a half that cannot be read', () => {
  it('reports an unclosed tag in the system half, and still checks the user half', () => {
    expect(check({ t: template('{{ stray }}', '{% if declared %}') })).toEqual([
      {
        kind: 'parse-error',
        templateId: 't',
        half: 'system',
        message: 'tag {% if declared %} not closed, file:t#system, line:1, col:1',
      },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'stray' },
    ])
  })

  it('reports an unclosed tag in the user half, and nothing else of that half', () => {
    expect(check({ t: template('{{ other | nosuch }}{% if declared %}', '{{ stray }}') })).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'system', name: 'stray' },
      {
        kind: 'parse-error',
        templateId: 't',
        half: 'user',
        message: 'tag {% if declared %} not closed, file:t#user, line:1, col:21',
      },
    ])
  })

  it('reports a macro that does not parse at the templates that include it alone', () => {
    expect(
      check(
        { t: template("{% include 'broken' %}{{ stray }}"), u: template('{{ stray }}') },
        { broken: macro('{% if x %}') },
      ),
    ).toEqual([
      {
        kind: 'parse-error',
        templateId: 't',
        half: 'user',
        message: 'tag {% if x %} not closed, file:broken, line:1, col:1',
      },
      { kind: 'undeclared-variable', templateId: 'u', half: 'user', name: 'stray' },
    ])
  })

  // The include validator's regex doesn't look inside a liquid tag; the parser does.
  it('reports a missing macro named inside a liquid tag', () => {
    expect(check({ t: template("{% liquid\n  include 'ghost'\n%}") })).toEqual([
      {
        kind: 'parse-error',
        templateId: 't',
        half: 'user',
        message: 'ENOENT: Failed to lookup "ghost" in "."',
      },
    ])
  })

  it('reports an inherited name included inside a liquid tag as missing too', () => {
    expect(check({ t: template("{% liquid\n  include 'constructor'\n%}") })).toEqual([
      {
        kind: 'parse-error',
        templateId: 't',
        half: 'user',
        message: 'ENOENT: Failed to lookup "constructor" in "."',
      },
    ])
  })

  // `t`'s filter walk ends, and only its analysis overflows: what the walk found goes unreported.
  it('reports a cycle inside liquid tags instead of overflowing, and nothing else for the half', () => {
    expect(
      check(
        {
          t: template("{{ declared | nosuch }}{% include 'a' %}"),
          u: template('{{ stray }}'),
        },
        {
          a: macro("{% liquid\n  include 'b'\n%}"),
          b: macro("{% liquid\n  include 'a'\n%}"),
        },
      ),
    ).toEqual([
      {
        kind: 'parse-error',
        templateId: 't',
        half: 'user',
        message: 'Maximum call stack size exceeded',
      },
      { kind: 'undeclared-variable', templateId: 'u', half: 'user', name: 'stray' },
    ])
  })
})

describe('validatePackVariables: reads', () => {
  it.each<[string, string, Pack['macros']]>([
    ['directly', '{{ stray }}', {}],
    ['inside a section', "{% section 'lore' %}{{ stray }}{% endsection %}", {}],
    ['as an include argument', "{% include 'm', x: stray %}", { m: macro('{{ x }}') }],
    [
      'through two macros',
      "{% include 'outer' %}",
      { outer: macro("{% include 'inner' %}"), inner: macro('{{ stray }}') },
    ],
  ])('reports an undeclared name read %s', (_place, user, macros) => {
    expect(check({ t: template(user) }, macros)).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'stray' },
    ])
  })

  it("reports an argument left out at a macro's first include site", () => {
    expect(
      check(
        { t: template("{% include 'm' %}{% include 'm', x: declared %}") },
        { m: macro('{{ x }}') },
      ),
    ).toEqual([{ kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'x' }])
  })

  it('reports a bad read inside a macro at every template that includes it', () => {
    expect(
      check(
        { t: template("{% include 'm' %}"), u: template('Go.', "{% include 'm' %}") },
        { m: macro('{{ stray }}') },
      ),
    ).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'stray' },
      { kind: 'undeclared-variable', templateId: 'u', half: 'system', name: 'stray' },
    ])
  })

  it('reports each name once a half, in code-unit order', () => {
    expect(
      check({ t: template('{{ zeta }}{{ alpha }}{{ Beta }}{{ zeta.size }}', '{{ zeta }}') }),
    ).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'system', name: 'zeta' },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'Beta' },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'alpha' },
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'zeta' },
    ])
  })

  it.each<[string, string, Pack['macros']]>([
    ['a declared name inside a section', "{% section 'lore' %}{{ declared }}{% endsection %}", {}],
    ["a loop's own names", '{% for r in rows %}{{ r.id }}{{ forloop.index }}{% endfor %}', {}],
    ["a macro's own assign", "{% include 'm' %}", { m: macro('{% assign x = declared %}{{ x }}') }],
    [
      "an include's hash keys",
      "{% include 'm', x: declared, y: 1 %}",
      { m: macro('{{ x }}{{ y }}') },
    ],
  ])('reports nothing for %s', (_case, user, macros) => {
    expect(check({ t: template(user) }, macros)).toEqual([])
  })
})

describe('validatePackVariables: filters', () => {
  it.each<[string, string, Pack['macros']]>([
    ['an output', '{{ declared | nosuch }}', {}],
    ['an if condition', '{% if declared | nosuch %}a{% endif %}', {}],
    ['an assign', '{% assign x = declared | nosuch %}{{ x }}', {}],
    ['an included macro', "{% include 'm' %}", { m: macro('{{ declared | nosuch }}') }],
  ])('reports an unknown filter in %s', (_place, user, macros) => {
    expect(check({ t: template(user) }, macros)).toEqual([
      { kind: 'unknown-filter', templateId: 't', half: 'user', name: 'nosuch' },
    ])
  })

  it('reports each unknown filter once a half, in code-unit order, an inherited name too', () => {
    expect(
      check({ t: template('{{ declared | toString | nosuch }}{{ rows | constructor | nosuch }}') }),
    ).toEqual([
      { kind: 'unknown-filter', templateId: 't', half: 'user', name: 'constructor' },
      { kind: 'unknown-filter', templateId: 't', half: 'user', name: 'nosuch' },
      { kind: 'unknown-filter', templateId: 't', half: 'user', name: 'toString' },
    ])
  })

  it.each([
    ["one of the module's own", '{{ declared | one_line }}'],
    ['one LiquidJS ships', "{{ rows | where: 'id', declared }}"],
  ])('reports nothing for %s', (_case, user) => {
    expect(check({ t: template(user) })).toEqual([])
  })
})

// architecture.md → Variable registry: what LiquidJS's analysis doesn't see. Each is pinned, so an
// update that starts to see one turns this red and canon is rewritten with it.
describe('validatePackVariables: blind spots', () => {
  it("misses an argument left out at a macro's second include site", () => {
    expect(
      check(
        { t: template("{% include 'm', x: declared %}{% include 'm' %}") },
        { m: macro('{{ x }}') },
      ),
    ).toEqual([])
  })

  it("misses a name a loop binds around a macro's first site and nothing binds at the next", () => {
    const macros = { m: macro('{{ x }}') }
    const inLoop = "{% for x in rows %}{% include 'm' %}{% endfor %}"
    const bare = "{% include 'm' %}"
    expect(check({ t: template(inLoop + bare) }, macros)).toEqual([])
    // Positive control: the same two sites the other way round.
    expect(check({ t: template(bare + inLoop) }, macros)).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'x' },
    ])
  })

  it("misses a name only an _exp filter's expression string reads, for all six", () => {
    const names = Object.keys(createEngine({ templates: {}, macros: {} }).filters)
      .filter((name) => name.endsWith('_exp'))
      .sort()
    expect(names).toEqual([
      'find_exp',
      'find_index_exp',
      'group_by_exp',
      'has_exp',
      'reject_exp',
      'where_exp',
    ])
    for (const name of names) {
      const user = `{% assign found = rows | ${name}: 'r', 'r.id == stray' %}{{ found }}`
      expect(check({ t: template(user) }), name).toEqual([])
    }
  })

  it('misses what a macro included by variable reads', () => {
    const macros = { m: macro('{{ stray | nosuch }}') }
    const assign = "{% assign picked = 'm' %}"
    expect(check({ t: template(`${assign}{% include picked %}`) }, macros)).toEqual([])
    // Positive control: the same macro named as a literal.
    expect(check({ t: template(`${assign}{% include 'm' %}`) }, macros)).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'stray' },
      { kind: 'unknown-filter', templateId: 't', half: 'user', name: 'nosuch' },
    ])
  })

  it('misses a name only a branch assigns, read after the branch', () => {
    const branch = '{% if declared %}{% assign who = declared %}{% endif %}'
    expect(check({ t: template(`${branch}{{ who }}`) })).toEqual([])
    // Positive control: the read before the branch.
    expect(check({ t: template(`{{ who }}${branch}`) })).toEqual([
      { kind: 'undeclared-variable', templateId: 't', half: 'user', name: 'who' },
    ])
  })
})
