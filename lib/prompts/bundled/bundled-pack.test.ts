import { describe, expect, it } from 'vitest'

import { macroGlobals, renderWith, templateGlobals } from '../engine'
import {
  bundledPack,
  MACRO_IDS,
  renderTemplate,
  TEMPLATE_GROUPS,
  TEMPLATE_IDS,
  templateReads,
  type ContextGroup,
  type MacroEntry,
  type Pack,
} from '../index'
import { loadPack } from '../load-pack'
import { PROMPT_REGISTRY, type PromptRegistry } from '../templateContextMap'
import { validatePackIncludes } from '../validate-includes'
import { validatePackVariables } from '../validate-pack'
import {
  droppedMarkup,
  includesByVariable,
  renderTags,
  staticMacroContextReads,
  strayExpressionReads,
  unboundMacroReads,
  unevenIncludeArguments,
  unreadTagText,
} from './__tests__/pack-checks'
import { CLOSE_TASK_SYSTEM } from './close-instructions'

describe('bundled pack', () => {
  it('passes include-compatibility validation', () => {
    expect(validatePackIncludes(bundledPack)).toEqual([])
  })

  it('reads only what its callers supply, through filters the engine knows', () => {
    expect(validatePackVariables(bundledPack)).toEqual([])
  })

  // Stated, not derived: the pack reads its groups from the registry, so only these pin them.
  const EXPECTED_GROUPS: Record<keyof typeof TEMPLATE_IDS, string> = {
    perTurnNarrative: 'generationContext',
    piggybackFallbackClassifier: 'generationContext',
    periodicClassifier: 'classifierContext',
    suggestionRefresh: 'generationContext',
    chapterBoundary: 'chapter',
    chapterMetadata: 'chapter',
    chapterMetadataPart: 'chapter',
    chapterMetadataMerge: 'chapter',
    closeHappenings: 'chapter',
    closeAwareness: 'chapter',
    closeLore: 'chapter',
    closeIdentity: 'chapter',
    closeThreads: 'chapter',
    closeUpkeep: 'chapter',
    closeLifecycle: 'chapter',
    wizardOpening: 'wizard',
    wizardOpeningRefine: 'wizard',
    wizardTitleChips: 'wizard',
    wizardDescription: 'wizard',
    wizardDescriptionRefine: 'wizard',
    wizardLore: 'wizard',
    wizardGenre: 'wizard',
    wizardGenreRefine: 'wizard',
    wizardTone: 'wizard',
    wizardToneRefine: 'wizard',
    wizardSetting: 'wizard',
    wizardSettingRefine: 'wizard',
    wizardCast: 'wizard',
  }
  it.each(Object.entries(EXPECTED_GROUPS))('groups %s as %s', (key, group) => {
    expect(TEMPLATE_GROUPS[TEMPLATE_IDS[key as keyof typeof TEMPLATE_IDS]]).toBe(group)
  })

  // architecture.md → Macros: a macro that reads the group's variables carries the group.
  const EXPECTED_MACRO_GROUPS: Record<keyof typeof MACRO_IDS, ContextGroup> = {
    entityState: 'generationContext',
    classifierModeRule: 'staticContent',
    itemLine: 'generationContext',
    memoryBlocks: 'generationContext',
    narratorInstructions: 'staticContent',
    outputFormatNarrative: 'staticContent',
    stateEmission: 'generationContext',
    storyEntry: 'staticContent',
    suggestionEmission: 'generationContext',
    suggestionEmissionJson: 'generationContext',
    suggestionVoice: 'staticContent',
    wizardOpeningContext: 'wizard',
    wizardDescriptionContext: 'wizard',
    wizardGenreContext: 'wizard',
    wizardToneContext: 'wizard',
    wizardSettingContext: 'wizard',
    wizardStory: 'wizard',
    closeInstructions: 'chapter',
    closeProse: 'chapter',
  }
  it.each(Object.entries(EXPECTED_MACRO_GROUPS))('groups the macro %s as %s', (key, group) => {
    expect(bundledPack.macros[MACRO_IDS[key as keyof typeof MACRO_IDS]]?.group).toBe(group)
  })

  it('holds the macros MACRO_IDS names and no other', () => {
    expect(Object.keys(bundledPack.macros).sort()).toEqual(Object.values(MACRO_IDS).sort())
  })

  it('holds the templates TEMPLATE_IDS names and no other', () => {
    expect(Object.keys(bundledPack.templates).sort()).toEqual(Object.values(TEMPLATE_IDS).sort())
  })

  // The include validator reads the pack's group, the editor the registry's: they must agree.
  it.each(Object.values(TEMPLATE_IDS))("files %s under the registry's group", (templateId) => {
    expect(bundledPack.templates[templateId]?.group).toBe(TEMPLATE_GROUPS[templateId])
  })

  it('loads without throwing (engine builds)', () => {
    expect(() => loadPack(bundledPack)).not.toThrow()
  })

  // architecture.md → System and user halves: a wizard template's system half is empty.
  it('leaves every wizard template system half empty', () => {
    const wizard = Object.entries(bundledPack.templates).filter(([, t]) => t.group === 'wizard')
    expect(wizard).toHaveLength(13)
    expect(wizard.filter(([, t]) => t.system !== '').map(([id]) => id)).toEqual([])
  })

  // The context builder skips the query behind an unread variable, so a system-half-only read
  // left out of templateReads would render empty.
  it('reports the variables a template reads in its system half', () => {
    const { engine } = loadPack(bundledPack)
    const id = TEMPLATE_IDS.perTurnNarrative
    expect(templateGlobals(engine, id, 'user')).not.toContain('calendarVocabulary')
    expect(templateReads(id)).toContain('calendarVocabulary')
  })

  it('renders the wizard opening from definition + lead', () => {
    const out = renderTemplate(TEMPLATE_IDS.wizardOpening, {
      definition: {
        mode: 'adventure',
        setting: 'A frozen coast.',
        genre: { promptBody: '' },
        tone: { promptBody: '' },
      },
      leadEntityId: 'c1',
      lead: { id: 'c1', name: 'Aria' },
      cast: [{ id: 'c1', kind: 'character', name: 'Aria', description: '', status: 'active' }],
    }).user
    expect(out).toContain('adventure')
    expect(out).toContain('A frozen coast.')
    expect(out).toContain('Aria')
    expect(out).toContain('cast id: c1')
    expect(out).toMatchSnapshot()
  })

  // Both structured surfaces include macro_suggestion_emission_json; editing the
  // chip contract inline in one template instead of the macro diverges them here.
  it('renders one identical JSON chip instruction on both structured surfaces', () => {
    const context = {
      definition: { mode: 'adventure', genre: { promptBody: '' }, tone: { promptBody: '' } },
      entities: [],
      entries: [{ content: 'The gate groaned open.' }],
      suggestionsFire: true,
      suggestionSlots: [{ ref: 'cat1', label: 'Action', promptHint: 'act' }],
      suggestionCount: 2,
    }
    const instruction = (prompt: string) => {
      const start = prompt.indexOf('Populate the "suggestions" field')
      const end = prompt.indexOf('one or two sentences.')
      expect(start).toBeGreaterThan(-1)
      expect(end).toBeGreaterThan(start)
      return prompt.slice(start, end)
    }

    const classifier = renderTemplate(TEMPLATE_IDS.piggybackFallbackClassifier, context).user
    // suggestionsFire: false is what the refresh phase actually produces — it
    // never sets the flag, so buildGenerationContext defaults it. Rendering
    // this half with `true` would let a suggestionsFire guard be added to the
    // refresh template and still pass, while shipping a prompt with no chip
    // section at all.
    const refresh = renderTemplate(TEMPLATE_IDS.suggestionRefresh, {
      ...context,
      suggestionsFire: false,
    }).user

    expect(instruction(classifier)).toBe(instruction(refresh))
    expect(instruction(refresh)).toContain('exactly 2 distinct entries')
    expect(instruction(refresh)).toContain('id "cat1" = Action — use it for: act')
    // The tagged-block macro is the OTHER contract; it must not leak in here.
    expect(classifier + refresh).not.toContain('<suggestions>')
  })

  it('asks the fallback classifier for the one-sentence summary Q3 retrieval needs', () => {
    const context = {
      entities: [],
      lastTurns: [{ content: 'The gate groaned open.' }],
    }
    const classifier = renderTemplate(TEMPLATE_IDS.piggybackFallbackClassifier, context).user

    expect(classifier).toMatch(/one[- ]sentence summary/i)
  })

  it('asks the fallback classifier for the retrieval queries Q4 needs', () => {
    const context = { entities: [], lastTurns: [{ content: 'The gate groaned open.' }] }
    const classifier = renderTemplate(TEMPLATE_IDS.piggybackFallbackClassifier, context).user

    expect(classifier).toMatch(/up to three/i)
    expect(classifier).toMatch(/next turn/i)
  })
})

// The validators miss all of these (architecture.md → Variable registry), so the pack CI ships is
// held to them here.
describe('what the analysis does not see', () => {
  const macro = (source: string): MacroEntry => ({ group: 'staticContent', source })
  const fixturePack = (user: string, macros: Pack['macros'] = {}): Pack => ({
    templates: { tmpl_probe: { group: 'generationContext', system: 'Fixed.', user } },
    macros,
  })
  const supplying = (...names: string[]): PromptRegistry => ({
    ...PROMPT_REGISTRY,
    templateVariables: { tmpl_probe: names },
  })

  it('holds a system half to the same checks', () => {
    const pack: Pack = {
      templates: {
        tmpl_probe: {
          group: 'generationContext',
          system: "{% include 'macro_x' %}{% include picked %}",
          user: 'Go.',
        },
      },
      macros: { macro_x: macro('{{ x }}') },
    }
    expect(unboundMacroReads(pack, supplying('picked'))).toEqual([
      "tmpl_probe#system: macro_x reads 'x'",
    ])
    expect(includesByVariable(pack)).toEqual(['tmpl_probe#system: {% include picked %}'])
  })

  describe('a macro read again at a later include site', () => {
    it('leaves no name a macro reads unbound at any site in the pack', () => {
      expect(unboundMacroReads(bundledPack)).toEqual([])
    })

    it('reports a name only a loop around another site binds', () => {
      const pack = fixturePack(
        "{% for x in xs %}{% include 'macro_x' %}{% endfor %}{% include 'macro_x' %}",
        { macro_x: macro('{{ x }}') },
      )
      expect(unboundMacroReads(pack, supplying('xs'))).toEqual([
        "tmpl_probe#user: macro_x reads 'x'",
      ])
      expect(unboundMacroReads(pack, supplying('xs', 'x'))).toEqual([])
    })

    it('accepts a name the site passes as a key', () => {
      const pack = fixturePack("{% include 'macro_x', x: 1 %}", { macro_x: macro('{{ x }}') })
      expect(unboundMacroReads(pack, supplying())).toEqual([])
    })

    it('reports a site inside another macro, whatever that macro assigns', () => {
      const pack = fixturePack("{% include 'macro_outer' %}", {
        macro_outer: macro("{% assign x = 1 %}{% include 'macro_x' %}"),
        macro_x: macro('{{ x }}'),
      })
      expect(unboundMacroReads(pack, supplying())).toEqual(["tmpl_probe#user: macro_x reads 'x'"])
    })

    it("counts what the template's own caller supplies, not another's", () => {
      const pack = fixturePack("{% include 'macro_x' %}", { macro_x: macro('{{ x }}') })
      const registry: PromptRegistry = {
        ...PROMPT_REGISTRY,
        templateVariables: { tmpl_probe: [], tmpl_other: ['x'] },
      }
      expect(
        unboundMacroReads(
          { ...pack, templates: { ...pack.templates, tmpl_other: pack.templates.tmpl_probe } },
          registry,
        ),
      ).toEqual(["tmpl_probe#user: macro_x reads 'x'"])
    })

    it('does not count a supplied variable at a render tag, which hides it from the macro', () => {
      const pack = fixturePack("{% render 'macro_x' %}", { macro_x: macro('{{ x }}') })
      expect(unboundMacroReads(pack, supplying('x'))).toEqual([
        "tmpl_probe#user: macro_x reads 'x'",
      ])
    })

    it('passes one key set at every site of a macro in the pack', () => {
      expect(unevenIncludeArguments(bundledPack)).toEqual([])
    })

    it('reports the site that leaves out an argument another passes, in a macro too', () => {
      const pack = fixturePack("{% include 'macro_x', x: 1, y: 2 %}", {
        macro_outer: macro("{% include 'macro_x', x: 1 %}"),
        macro_x: macro('{{ x }}{{ y }}'),
      })
      expect(unevenIncludeArguments(pack)).toEqual([
        "macro_outer: macro_x without 'y', which tmpl_probe#user passes",
      ])
    })

    it('reports a site that leaves out an argument only a later one passes', () => {
      const pack = fixturePack("{% include 'macro_x', x: 1 %}", {
        macro_outer: macro("{% include 'macro_x', x: 1, y: 2 %}"),
        macro_x: macro('{{ x }}{{ y }}'),
      })
      expect(unevenIncludeArguments(pack)).toEqual([
        "tmpl_probe#user: macro_x without 'y', which macro_outer passes",
      ])
    })
  })

  describe('a `staticContent` macro that reads a context variable', () => {
    it('finds none in the pack', () => {
      expect(staticMacroContextReads(bundledPack)).toEqual([])
    })

    it('reports a read no include passes, though every caller supplies it', () => {
      const pack = fixturePack("{% include 'macro_x', x: 1 %}{% include 'macro_outer' %}", {
        macro_outer: macro("{% include 'macro_x', x: 2 %}"),
        macro_x: macro('{{ x }}{{ mode }}'),
      })
      expect(unboundMacroReads(pack, supplying('mode'))).toEqual([])
      const offence =
        "reads 'mode': pass it as an argument, or move the macro to the variable's group"
      expect(staticMacroContextReads(pack)).toEqual([
        `tmpl_probe#user: macro_x ${offence}`,
        `tmpl_probe#user: macro_outer ${offence}`,
        `macro_outer: macro_x ${offence}`,
      ])
    })

    it("accepts a read in the variable's own group, and one the include passes", () => {
      const pack = fixturePack("{% include 'macro_x' %}{% include 'macro_y', mode: mode %}", {
        macro_x: { group: 'generationContext', source: '{{ mode }}' },
        macro_y: macro('{{ mode }}'),
      })
      expect(staticMacroContextReads(pack)).toEqual([])
    })
  })

  describe('the rest of a tag LiquidJS stops reading partway', () => {
    it('finds none in the pack', () => {
      expect(unreadTagText(bundledPack)).toEqual([])
    })

    it.each([
      ['{% for x in xs | nosuch %}{% endfor %}', '| nosuch'],
      ['{% for x in xs limit: n | plus: 1 offset: 2 %}{% endfor %}', '| plus: 1 offset: 2'],
      ['{% for x in xs limit = 3 %}{% endfor %}', '= 3'],
      ["{% include 'macro_x', x: y | upcase, z: 1 %}", '| upcase, z: 1'],
      ["{% include 'macro_x', x: y == 1 %}", '== 1'],
    ])('reports %s', (source, rest) => {
      const tag = source.replace('{% endfor %}', '')
      const pack = fixturePack(source, { macro_x: macro('X') })
      expect(unreadTagText(pack)).toEqual([
        `tmpl_probe#user: LiquidJS reads ${tag} only up to '${rest}'`,
      ])
    })

    it('reports one in a macro, inside a liquid tag', () => {
      const pack = fixturePack('Go.', {
        macro_x: macro('{% liquid\nfor x in xs | reverse\nendfor\n%}'),
      })
      expect(unreadTagText(pack)).toEqual([
        "macro_x: LiquidJS reads for x in xs | reverse only up to '| reverse'",
      ])
    })

    it('accepts modifiers, arguments, filters where LiquidJS runs them, and an inline comment', () => {
      const pack = fixturePack(
        "{% # a | b %}{% for x in xs reversed limit: 2 %}{% endfor %}{% assign y = xs | size %}{% if y %}{% endif %}{%- include 'macro_x', x: y, z: 1 -%}",
        { macro_x: macro('X') },
      )
      expect(unreadTagText(pack)).toEqual([])
    })
  })

  describe('a filter or a word LiquidJS drops though it reads the tag to its end', () => {
    const dropped = (user: string): string[] =>
      droppedMarkup(fixturePack(user, { macro_x: macro('X') }))

    it('finds none in the pack', () => {
      expect(droppedMarkup(bundledPack)).toEqual([])
    })

    it('names the source and the text at fault', () => {
      const pack: Pack = {
        templates: {
          tmpl_probe: {
            group: 'generationContext',
            system: '{{ name upcase }}',
            user: "{% case a %}{% when b | upcase, 'c' %}{% endcase %}",
          },
          tmpl_tags: {
            group: 'generationContext',
            system: '{% unless a %}{% elsif b  c %}{% endunless %}',
            user: '{% for x in xs reverse %}{% endfor %}',
          },
        },
        macros: { macro_x: macro('{% liquid\necho a\necho xs[i | plus: 1]\n%}') },
      }
      expect(droppedMarkup(pack)).toEqual([
        "tmpl_probe#system: LiquidJS drops a word of 'name upcase'",
        "tmpl_tags#system: LiquidJS drops a word of 'b  c'",
        'tmpl_tags#user: LiquidJS takes a word of {% for x in xs reverse %} for a flag',
        "tmpl_probe#user: LiquidJS skips '| upcase, 'c'' in {% when b | upcase, 'c' %}",
        'macro_x: LiquidJS reads only the first value in a bracket of echo xs[i | plus: 1]',
      ])
    })

    it.each([
      // A second value where a tag or an output reads one.
      '{{ a b }}',
      "{{ name 'x' }}",
      '{{ 1 -1 }}',
      "{{ a b | append: '!' }}",
      '{% assign x = a b %}',
      '{% echo a b %}',
      '{% if a b %}{% endif %}',
      '{% if not a b %}{% endif %}',
      '{% if a == %}{% endif %}',
      '{% if a and %}{% endif %}',
      '{% if a %}{% elsif a b %}{% endif %}',
      '{% unless a b %}{% endunless %}',
      '{% case a b %}{% when 1 %}{% endcase %}',
      "{% for x in xs %}{% if x %}{% section 'lore' %}{{ a b }}{% endsection %}{% endif %}{% endfor %}",
      // What a tag skips on its way to the next separator.
      "{% case a %}{% when 'q' stray or b %}{% endcase %}",
      "{% case a %}{% when 'q', b order %}{% endcase %}",
      '{% liquid\ncase a\nwhen b | upcase\nendcase\n%}',
      "{% cycle 'a' | upcase, 'b' %}",
      "{% comment %}{{ x }}{% endcomment %}{% cycle 'a', 'b' | upcase %}",
      "{% cycle g: 'a' | upcase, 'b' %}",
      "{% cycle 'a' 'b' %}",
      "{% cycle 'a', 'b': 'c' %}",
      '{% unless a %}{% else if b %}{% endunless %}',
      '{% case a %}{% when 1 %}{% else if b %}{% endcase %}',
      // A word a loop or an include takes for a flag.
      '{% for x in xs limit 3 %}{% endfor %}',
      '{% for x in xs limit reversed %}{% endfor %}',
      '{% for x in xs limits: 1 %}{% endfor %}',
      '{% for x in xs reverse %}{% endfor %}',
      '{% for x in xs limit: 2 b %}{% endfor %}',
      '{% tablerow x in xs cols 2 %}{% endtablerow %}',
      '{% tablerow x in xs reversed %}{% endtablerow %}',
      "{% include 'macro_x' b %}",
      "{% include 'macro_x', x: a b %}",
      "{% include 'macro_x' with a b %}",
      "{% render 'macro_x', x: a b %}",
      "{% layout 'macro_x' b %}",
      // The rest of a bracket.
      '{{ xs[i stray] }}',
      '{{ xs[i|plus: 1].name }}',
      '{{ xs[o.k[0] stray] }}',
      '{{ xs[a==1] }}',
      '{{ xs[a[0]b] }}',
      '{{ xs[a[0] .b] }}',
      "{{ xs[a['k']['l']b] }}",
      '{% for x in xs[i | plus: 1] %}{% endfor %}',
      "{% include 'macro_x', x: xs[i b] %}",
      '{% if a %}{% elsif xs[i | plus: 1] %}{% endif %}',
      '{% case a %}{% when xs[i b] %}{% endcase %}',
    ])('reports %s once', (user) => {
      expect(dropped(user)).toEqual([expect.stringMatching(/^tmpl_probe#user: LiquidJS /)])
    })

    it.each([
      "{{ a | default: 'x y', allow_false: true }}{{- a -}}{{ -1 }}",
      "{{ a or b and c }}{{ not a }}{{ a == 'A' and not b }}{{ (1..3) | join: '-' }}",
      '{{ xs[größe] }}{{ größe }}{% case a %}{% when größe %}{% endcase %}',
      "{{ xs[0].name }}{{ xs[ i ] }}{{ xs[o.k[0]].z }}{{ o['a b | c'] }}{{ 'a [b | c' }}",
      "{{ 'it\\'s [a b' }}",
      '{% if a contains b or c != 1 and not d %}{% elsif b %}{% else %}{% endif %}',
      '{% unless a %}{% else %}{% endunless %}',
      "{% case a | upcase %}{% when 'q', 'r' or b %}{% when 'a or b', \"c, d\" %}{% else %}{% endcase %}",
      '{% case a %}{% when order %}{% when or or b %}{% when (1..3) %}{% when xs[0].b -%}{%- else -%}{% endcase %}',
      "{% case a %}{% when\n 'q',\n 'r'\n%}{% endcase %}",
      "{% liquid\ncase a\nwhen b or 'c'\n  echo a\nelse\n  cycle 'a', 'b'\nendcase\n%}",
      "{% cycle 'a', 'b' %}{% cycle g: 'a', 'b' %}{% cycle 'a, b', 'c:d' %}",
      '{% for x in xs reversed limit: 2 offset: 1 %}{% endfor %}',
      '{% tablerow x in xs cols: 2 limit: 3 offset: 1 %}{% endtablerow %}',
      "{{ xs[a[0].b] }}{{ xs[a[0][1]] }}{{ xs[a['k'].b[0].c] }}{{ xs[a[b[0]]] }}",
      '{% for x in (1..n) limit:2, offset:continue %}{% endfor %}',
      "{% include 'macro_x' %}{% include 'macro_x', x: 1, y: a.b %}{% include 'macro_x' x: 1 %}",
      "{% include 'macro_x' with a, x: 1 %}{% render 'macro_x' for xs as x %}{% render 'macro_x' with a as x, y: 1 %}",
      "{% assign n = xs | where: 'k', true | first %}{% capture c %}x{% endcapture %}{% increment q %}",
      '{% comment %}{{ a b }}{% when x | y %}{{ xs[a b] }}{% endcomment %}',
      '{% raw %}{{ a b }}{% when x | y %}{{ xs[a b] }}{% endraw %}',
      '{% liquid\ncomment\necho xs[a b]\nendcomment\n%}{% # xs[a b] | c %}',
      'text with [a b] and | c{{ a }}[b c]',
    ])('accepts %s', (user) => {
      expect(dropped(user)).toEqual([])
    })
  })

  describe('an include the include validator cannot read', () => {
    it('names every included macro in the pack as a literal', () => {
      expect(includesByVariable(bundledPack)).toEqual([])
    })

    it('reports an include whose name is a variable', () => {
      const pack = fixturePack("{% assign picked = 'macro_x' %}{% include picked %}", {
        macro_x: macro('X'),
      })
      expect(includesByVariable(pack)).toEqual(['tmpl_probe#user: {% include picked %}'])
      expect(includesByVariable(fixturePack('{% layout picked %}'))).toEqual([
        'tmpl_probe#user: {% layout picked %}',
      ])
      expect(includesByVariable(fixturePack('{% include "{{ picked }}" %}'))).toEqual([
        'tmpl_probe#user: {% include "{{ picked }}" %}',
      ])
    })
  })

  describe("a filter's expression string", () => {
    it('names only the loop variable and supplied variables in the pack', () => {
      expect(strayExpressionReads(bundledPack)).toEqual([])
    })

    it('reports a name nothing supplies, and accepts one the caller does', () => {
      const pack = fixturePack(
        `{% assign kept = rows | reject_exp: 'r', "r.status == wanted" %}{{ kept.size }}`,
      )
      expect(strayExpressionReads(pack, supplying('rows'))).toEqual([
        "tmpl_probe#user: reject_exp reads 'wanted'",
      ])
      expect(strayExpressionReads(pack, supplying('rows', 'wanted'))).toEqual([])
    })

    it('reports a filter the engine lacks, and accepts one it knows', () => {
      const pack = fixturePack(
        `{% assign kept = rows | where_exp: 'r', "r.kept | nosuch" %}{{ kept.size }}`,
      )
      expect(strayExpressionReads(pack, supplying('rows'))).toEqual([
        "tmpl_probe#user: where_exp uses the unknown filter 'nosuch'",
      ])
      const known = fixturePack(
        `{% assign kept = rows | group_by_exp: 'r', "r.name | upcase" %}{{ kept.size }}`,
      )
      expect(strayExpressionReads(known, supplying('rows'))).toEqual([])
    })

    it("reports a filter named like one of Object's own members", () => {
      const pack = fixturePack(
        `{% assign kept = rows | where_exp: 'r', "r.kept | constructor" %}{{ kept.size }}`,
      )
      expect(strayExpressionReads(pack, supplying('rows'))).toEqual([
        "tmpl_probe#user: where_exp uses the unknown filter 'constructor'",
      ])
    })

    it('reports `forloop`, which only a loop around the filter would bind', () => {
      const pack = fixturePack(
        `{% assign kept = rows | where_exp: 'r', "r.at == forloop.index" %}{{ kept.size }}`,
      )
      expect(strayExpressionReads(pack, supplying('rows'))).toEqual([
        "tmpl_probe#user: where_exp reads 'forloop'",
      ])
    })

    it('reads an expression inside an expression, where the outer loop variable still binds', () => {
      const nesting = (inner: string): Pack =>
        fixturePack(
          `{% assign kept = rows | where_exp: 'r', "r.kids | has_exp: ${inner}" %}{{ kept.size }}`,
        )
      const stray = nesting("'k', 'k.owner == r.id and k.mark == wanted'")
      expect(strayExpressionReads(stray, supplying('rows'))).toEqual([
        "tmpl_probe#user: has_exp reads 'wanted'",
      ])
      expect(strayExpressionReads(stray, supplying('rows', 'wanted'))).toEqual([])
      expect(strayExpressionReads(nesting("'k', 'k.owner | nosuch'"), supplying('rows'))).toEqual([
        "tmpl_probe#user: has_exp uses the unknown filter 'nosuch'",
      ])
      expect(strayExpressionReads(nesting("'k', rule"), supplying('rows', 'rule'))).toEqual([
        'tmpl_probe#user: has_exp takes an unquoted argument',
      ])
    })

    it('reports an expression that does not parse, by its template', () => {
      const pack = fixturePack(
        `{% assign kept = rows | where_exp: 'r', "r.kept | size > 2" %}{{ kept.size }}`,
      )
      expect(strayExpressionReads(pack, supplying('rows'))).toEqual([
        expect.stringMatching(/^tmpl_probe#user: where_exp can't parse 'r\.kept \| size > 2': ./),
      ])
    })

    it('reports an expression that is not a quoted literal', () => {
      const pack = fixturePack(`{% assign kept = rows | where_exp: 'r', rule %}{{ kept.size }}`)
      expect(strayExpressionReads(pack, supplying('rows', 'rule'))).toEqual([
        'tmpl_probe#user: where_exp takes an unquoted argument',
      ])
    })

    it('meets no `render` tag in the pack, which the check does not follow', () => {
      expect(renderTags(bundledPack)).toEqual([])
    })

    it('reports a `render` tag wherever a source holds one, and no `include`', () => {
      const pack: Pack = {
        templates: {
          tmpl_probe: {
            group: 'generationContext',
            system: "{% render 'macro_x' %}",
            user: "{% include 'macro_x' %}{% liquid\nrender 'macro_x'\nassign a = 1\n%}{% render picked %}",
          },
        },
        macros: { macro_x: macro('X'), macro_outer: macro("{% render 'macro_x', a: 1 %}") },
      }
      expect(renderTags(pack)).toEqual([
        "tmpl_probe#system: {% render 'macro_x' %} (extend strayExpressionReads before using render)",
        "tmpl_probe#user: render 'macro_x' (extend strayExpressionReads before using render)",
        'tmpl_probe#user: {% render picked %} (extend strayExpressionReads before using render)',
        "macro_outer: {% render 'macro_x', a: 1 %} (extend strayExpressionReads before using render)",
      ])
    })
  })
})

describe("the close's system-half macros", () => {
  const PROBE = 'tmpl_close_macros_probe'
  const probePack = (group: ContextGroup): Pack => ({
    ...bundledPack,
    templates: {
      ...bundledPack.templates,
      [PROBE]: {
        group,
        system: CLOSE_TASK_SYSTEM,
        user: 'Begin.',
      },
    },
  })
  const render = (context: Record<string, unknown>): string =>
    renderWith(loadPack(probePack('chapter')).engine, PROBE, context).system
  const TURNS = [
    { handle: 't1', kind: 'opening', content: 'The marsh road ended at a wall of black water.' },
    { handle: 't2', kind: 'user_action', content: 'I wade in.' },
    { handle: 't3', kind: 'ai_reply', content: 'The cold takes your breath.' },
  ]

  it('files both in the chapter group, so only a close template may include them', () => {
    expect(bundledPack.macros[MACRO_IDS.closeInstructions]?.group).toBe('chapter')
    expect(bundledPack.macros[MACRO_IDS.closeProse]?.group).toBe('chapter')
    expect(validatePackIncludes(probePack('chapter'))).toEqual([])
    expect(
      validatePackIncludes(probePack('generationContext')).map((v) =>
        v.reason === 'include-cycle' ? v.cycle : [v.macroId, v.reason],
      ),
    ).toEqual([
      [MACRO_IDS.closeInstructions, 'group-mismatch'],
      [MACRO_IDS.closeProse, 'group-mismatch'],
    ])
  })

  it('reads only the mode in the instructions, and only the turns in the prose', () => {
    const { engine } = loadPack(bundledPack)
    expect([...macroGlobals(engine, MACRO_IDS.closeInstructions)]).toEqual(['mode'])
    expect([...macroGlobals(engine, MACRO_IDS.closeProse)]).toEqual(['closeTurns'])
  })

  it('tells every task no one answers it, to act by tool calls, and how a write answers', () => {
    const system = render({ mode: 'adventure', closeTurns: TURNS })
    expect(system).toContain(
      'This is an automated system. No one reads your replies or answers your questions, so act only through tool calls.',
    )
    expect(system).toContain('Every write gives "turns"')
    expect(system).toContain(
      '- ok: it landed. A value already stored is ok too, with nothing written.',
    )
    expect(system).toContain(
      "- rejected: it didn't land, and the reason or its note says what to do.",
    )
    expect(system).toContain('- skipped: the field stands as it is')
    expect(system).toContain('When the task is done, reply without a tool call.')
  })

  // The instructions hold the model to the rules the gates enforce, line by line.
  it.each([
    'Use the ids you are shown, exactly as written; never invent one.',
    'Cite turns only in "turns": never write a turn\'s id (t3) into any other text you send, "why" included.',
    'and "why", one sentence on what in the cited turns makes the write true.',
    'Write only to a row you have read in this task',
    'one read_row returned, or one you created in this task.',
    'Creating a row names a new one, so it needs no read.',
    "A create's answer gives the new row's id.",
    "Don't write it again.",
    'A reply may hold several tool calls; they run in the order you send them, and each gets its own answer.',
    'A reply without a tool call ends the task, so until it is done, every reply calls a tool.',
  ])('states: %s', (line) => {
    expect(render({ mode: 'adventure', closeTurns: TURNS })).toContain(line)
  })

  it("reads a user's turn by the story's mode", () => {
    const adventure = render({ mode: 'adventure', closeTurns: TURNS })
    const creative = render({ mode: 'creative', closeTurns: TURNS })
    expect(adventure).toContain('Each is what the lead does, says or attempts')
    expect(adventure).not.toContain('Each is a direction or prose')
    expect(creative).toContain('Each is a direction or prose')
    expect(creative).not.toContain('Each is what the lead does, says or attempts')
  })

  it('shows each turn under its handle, the user turn marked as every history marks it', () => {
    const system = render({ mode: 'adventure', closeTurns: TURNS })
    expect(system).toContain('## t1 (the opening)\nThe marsh road ended at a wall of black water.')
    expect(system).toContain("## t2 (the user's turn)\n<user_turn>\nI wade in.\n</user_turn>")
    expect(system).toContain('## t3 (narration)\nThe cold takes your breath.')
  })
})

describe('the close task templates', () => {
  const TURNS = [{ handle: 't1', kind: 'ai_reply', content: 'The boat rocks as you settle.' }]
  const identity = (over: Record<string, unknown> = {}) =>
    renderTemplate(TEMPLATE_IDS.closeIdentity, {
      mode: 'adventure',
      closeTurns: TURNS,
      closeCharacters: [
        {
          id: 'c1',
          name: 'Tobin',
          status: 'active',
          description: 'The Harrow ferryman.',
          traits: ['gruff', 'thirsty'],
          drives: [],
          voice: '',
        },
        {
          id: 'c2',
          name: 'Pew\nthe blind',
          status: 'retired',
          description: '',
          traits: [],
          drives: ['revenge'],
          voice: 'A "thin" whine.',
        },
      ],
      closeFactions: [
        {
          id: 'f1',
          name: 'The Syndicate',
          status: 'active',
          description: '',
          standing: 'Holds the road.',
          agenda: ['tax the ferry'],
        },
        {
          id: 'f2',
          name: 'The Old Guild',
          status: 'retired',
          description: 'Broken up.',
          standing: '',
          agenda: [],
        },
      ],
      closeWritesSoFar: '',
      // Not the shipped caps: the template must read the numbers it's given.
      closeSoftCaps: { traits: 5, drives: 3, agenda: 2 },
      ...over,
    })
  const threads = (over: Record<string, unknown> = {}) =>
    renderTemplate(TEMPLATE_IDS.closeThreads, {
      mode: 'adventure',
      closeTurns: TURNS,
      closeThreads: [
        {
          id: 'th1',
          title: 'Find the heir',
          description: 'Still open.',
          status: 'active',
          injectionMode: 'auto',
        },
        {
          id: 'th2',
          title: 'The debt\nto the guild',
          description: '',
          status: 'pending',
          injectionMode: 'always',
        },
        {
          id: 'th3',
          title: 'The quiet road',
          description: 'Hidden.',
          status: 'pending',
          injectionMode: 'disabled',
        },
      ],
      closeWritesSoFar: '',
      ...over,
    })

  it('shows each starting row under its id, its name on one line, its writable fields as JSON', () => {
    const { user } = identity()
    expect(user).toContain(
      '## c1: Tobin\n- description: "The Harrow ferryman."\n- traits: ["gruff","thirsty"]\n- drives: []\n- voice: ""',
    )
    expect(user).toContain(
      '## c2: Pew the blind (retired)\n- description: ""\n- traits: []\n- drives: ["revenge"]\n- voice: "A \\"thin\\" whine."',
    )
    expect(user).toContain(
      '## f1: The Syndicate\n- description: ""\n- standing: "Holds the road."\n- agenda: ["tax the ferry"]',
    )
    expect(user).toContain(
      '## f2: The Old Guild (retired)\n- description: "Broken up."\n- standing: ""\n- agenda: []',
    )
  })

  it('reads the caps it states from closeSoftCaps', () => {
    expect(identity().user).toContain('The caps are 5 traits, 3 drives and 2 agenda items.')
  })

  it('says so when the start holds no character, or no faction', () => {
    expect(identity({ closeCharacters: [] }).user).toContain('# Characters\n\nNone.\n\n# Factions')
    expect(identity({ closeFactions: [] }).user).toContain('# Factions\n\nNone.')
  })

  // memory/chapter-close.md → 3b.
  it.each([
    "with update_character and update_faction: a character's traits, drives, voice and description",
    'Send a list whole, as it should stand after the chapter: it replaces the stored one.',
    "A list can't be emptied: an empty list reads as left out, so a list's last entry stays.",
    'Add an entry when the turns show a new trait, drive or agenda item.',
    'Replace, don\'t append: at a cap, drop the entry the new one supersedes, or the one the chapter shows least, to make room, and say which in "why".',
    'A list over its cap is rejected unless it is no longer than the stored one.',
    'Merge two entries that mean the same ("brave" and "courageous") into one, keeping the more general or the better evidenced spelling.',
    'Remove an entry only when the chapter plainly contradicts it.',
    "Don't churn stable identity.",
    "Rewrite a character's voice or a faction's standing whole when the chapter shows it changed.",
    'Rewrite a description only when the chapter materially changes who or what the row is',
    'never for detail its other fields already carry.',
    'A blank description, voice or standing may be filled when the cited turns show it.',
    'find it with search_world and read it with read_row before writing to it.',
  ])('the Identity task states: %s', (line) => {
    expect(identity().user).toContain(line)
  })

  it('shows each open thread under its id, its title on one line, with its status and description', () => {
    const { user } = threads()
    expect(user).toContain('## th1: Find the heir (active)\n- description: "Still open."')
    expect(user).toContain('## th2: The debt to the guild (pending, always)\n- description: ""')
  })

  it('shows an injection mode the user set after the status, and leaves auto unsaid', () => {
    const { user } = threads()
    expect(user).toContain('## th2: The debt to the guild (pending, always)\n')
    expect(user).toContain('## th3: The quiet road (pending, disabled)\n')
    expect(user).toContain('## th1: Find the heir (active)\n')
    expect(user).not.toContain(', auto')
  })

  // memory/chapter-close.md → 3f's Threads bullet.
  it.each([
    "An active thread is carried in the narrator's prompt every turn until it closes",
    'set "resolved" when the chapter achieves a thread, or "failed" when it makes the thread impossible or plainly abandons it',
    "Bring a thread's description up to date when the chapter moves it on.",
    'Merge before you update: a thread this close already wrote can be kept, never absorbed.',
    'When one is active, keep an active one: an active thread can be absorbed only into another active one.',
    'A thread whose injection mode is always or disabled can be absorbed only into one with the same mode: keep it instead, or leave the threads apart.',
    'A thread the user set to always (the narrator shows it every turn) or disabled (never shown) carries that injection mode after its status.',
    'a duplicate the kept thread already covers merges with neither.',
    "A thread's title changes only in a merge.",
  ])('the Threads task states: %s', (line) => {
    expect(threads().user).toContain(line)
  })

  // merge_threads can't absorb a thread this close already wrote, so merges come before updates.
  it('lists the duplicates before the status updates it would be refused after', () => {
    const { user } = threads()
    expect(user.indexOf('- Duplicates.')).toBeGreaterThan(-1)
    expect(user.indexOf('- Duplicates.')).toBeLessThan(user.indexOf('- Status.'))
  })

  it('ends the user half with the writes so far, and leaves the heading out when there are none', () => {
    const writes = '- update_character Tobin (c1): state.traits'
    for (const render of [identity, threads]) {
      expect(render().user).not.toContain('# Writes so far')
      const { user } = render({ closeWritesSoFar: writes })
      expect(
        user.endsWith(`# Writes so far\nWhat this close has written, in earlier tasks:\n${writes}`),
      ).toBe(true)
    }
  })

  it('keeps every starting row out of the system half', () => {
    for (const { system } of [identity(), threads()]) {
      expect(system).toContain('## t1 (narration)\nThe boat rocks as you settle.')
      expect(system).not.toContain('Tobin')
      expect(system).not.toContain('Find the heir')
      expect(system).not.toContain('# Writes so far')
    }
  })
})
