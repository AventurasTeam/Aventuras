import { Tag, TypeGuards, Value, type Filter, type Liquid, type Template } from 'liquidjs'

import { createEngine, halfKey, macroGlobals, TEMPLATE_HALVES } from '../../engine'
import { filtersOf, walkSource } from '../../template-walk'
import { PROMPT_REGISTRY, type PromptRegistry } from '../../templateContextMap'
import type { Pack } from '../../types'
import { extractIncludes } from '../../validate-includes'

type Source = { key: string; text: string }

function sourcesOf(pack: Pack): Source[] {
  return [
    ...Object.entries(pack.templates).flatMap(([id, template]) =>
      TEMPLATE_HALVES.map((half) => ({ key: halfKey(id, half), text: template[half] })),
    ),
    ...Object.entries(pack.macros).map(([id, macro]) => ({ key: id, text: macro.source })),
  ]
}

type IncludeSite = { macroId: string; keys: ReadonlySet<string>; isolated: boolean }

// Only the include, render and layout tags have a partialScope; it is undefined when the name isn't
// a literal, which includesByVariable reports.
function includeSite(node: Template): IncludeSite | null {
  const partial = node.partialScope?.()
  if (partial === undefined) return null
  const keys = Array.from(partial.scope, (key) => (typeof key === 'string' ? key : key[0]))
  return { macroId: partial.name, keys: new Set(keys), isolated: partial.isolated }
}

/** The sites one source holds itself, not those of the macros it includes. */
function ownIncludeSites(engine: Liquid, key: string): IncludeSite[] {
  return walkSource(engine, key, { followIncludes: false }).flatMap(
    (node) => includeSite(node) ?? [],
  )
}

type NodeCheck = (node: Template, engine: Liquid, supplied: ReadonlySet<string>) => string[]

/** Runs `check` over every node each half reaches, through its includes; a half says a thing once. */
function linesPerHalf(pack: Pack, registry: PromptRegistry, check: NodeCheck): string[] {
  const engine = createEngine(pack)
  const lines = new Set<string>()
  for (const id of Object.keys(pack.templates)) {
    const supplied = new Set(registry.templateVariables[id])
    for (const half of TEMPLATE_HALVES) {
      const key = halfKey(id, half)
      for (const node of walkSource(engine, key, { followIncludes: true })) {
        for (const offence of check(node, engine, supplied)) lines.add(`${key}: ${offence}`)
      }
    }
  }
  return [...lines]
}

/**
 * Names an included macro reads that its site neither passes nor finds supplied. Every site is read
 * with no scope at all, so a name an enclosing `for`, `assign` or `capture` binds doesn't count.
 */
export function unboundMacroReads(
  pack: Pack,
  registry: PromptRegistry = PROMPT_REGISTRY,
): string[] {
  return linesPerHalf(pack, registry, (node, engine, supplied) => {
    const site = includeSite(node)
    if (site === null) return []
    // `render` gives its macro a scope of its own, without the caller's variables.
    const bound = (name: string): boolean =>
      site.keys.has(name) || (!site.isolated && supplied.has(name))
    return [...macroGlobals(engine, site.macroId)]
      .filter((name) => !bound(name))
      .map((name) => `${site.macroId} reads '${name}'`)
  })
}

/** Sites that leave out an argument another site of the same macro passes. */
export function unevenIncludeArguments(pack: Pack): string[] {
  const engine = createEngine(pack)
  const sites = sourcesOf(pack).flatMap(({ key }) =>
    ownIncludeSites(engine, key).map((site) => ({ ...site, key })),
  )
  const passed = new Map<string, Set<string>>()
  for (const { macroId, keys } of sites) {
    passed.set(macroId, new Set([...(passed.get(macroId) ?? []), ...keys]))
  }
  return sites.flatMap(({ key, macroId, keys }) =>
    [...(passed.get(macroId) ?? [])]
      .filter((name) => !keys.has(name))
      .map((name) => `${key}: ${macroId} without '${name}'`),
  )
}

/** Where extractIncludes, which validatePackIncludes trusts, and the parser disagree on a source. */
export function includesTheRegexMisses(pack: Pack): string[] {
  const engine = createEngine(pack)
  return sourcesOf(pack).flatMap(({ key, text }) => {
    const found = new Set(extractIncludes(text))
    const parsed = new Set(ownIncludeSites(engine, key).map(({ macroId }) => macroId))
    return [
      ...[...parsed]
        .filter((id) => !found.has(id))
        .map((id) => `${key}: the parser alone finds ${id}`),
      ...[...found]
        .filter((id) => !parsed.has(id))
        .map((id) => `${key}: the regex alone finds ${id}`),
    ]
  })
}

/** Include, render and layout tags whose name isn't a literal, which no other check can follow. */
export function includesByVariable(pack: Pack): string[] {
  const engine = createEngine(pack)
  return sourcesOf(pack).flatMap(({ key }) =>
    walkSource(engine, key, { followIncludes: false })
      .filter((node) => node.partialScope !== undefined && node.partialScope() === undefined)
      .map((node) => `${key}: ${node.token.getText()}`),
  )
}

const isExpressionFilter = ({ name }: Filter): boolean => name.endsWith('_exp')

/** `bound`: the supplied names, and the loop variables of the `_exp` filters around this one. */
function strayNames(engine: Liquid, filter: Filter, bound: ReadonlySet<string>): string[] {
  const [item, expression] = filter.args
  if (!TypeGuards.isQuotedToken(item) || !TypeGuards.isQuotedToken(expression)) {
    return [`${filter.name} takes an unquoted argument`]
  }
  const inScope = new Set([...bound, item.content])
  const reads = engine
    .globalVariablesSync(`{% if ${expression.content} %}{% endif %}`)
    .filter((name) => !inScope.has(name))
    .map((name) => `${filter.name} reads '${name}'`)
  // The string is parsed only as the filter runs, so no walk of the template meets these.
  const { filters } = new Value(expression.content, engine)
  const unknown = filters
    .filter(({ name }) => !Object.hasOwn(engine.filters, name))
    .map(({ name }) => `${filter.name} uses the unknown filter '${name}'`)
  const nested = filters
    .filter(isExpressionFilter)
    .flatMap((inner) => strayNames(engine, inner, inScope))
  return [...reads, ...unknown, ...nested]
}

/** What an `_exp` filter's expression string names that nothing supplies, or no engine filter is. */
export function strayExpressionReads(
  pack: Pack,
  registry: PromptRegistry = PROMPT_REGISTRY,
): string[] {
  return linesPerHalf(pack, registry, (node, engine, supplied) =>
    filtersOf(node)
      .filter(isExpressionFilter)
      .flatMap((filter) => strayNames(engine, filter, supplied)),
  )
}

/** `render` tags, which hide the caller's variables; strayExpressionReads counts them anyway. */
export function renderTags(pack: Pack): string[] {
  const engine = createEngine(pack)
  return sourcesOf(pack).flatMap(({ key }) =>
    walkSource(engine, key, { followIncludes: false })
      // By tag name: partialScope, which says `isolated`, is undefined for a variable's name.
      .filter((node) => node instanceof Tag && node.name === 'render')
      // A token inside a liquid tag keeps its line break.
      .map(
        (node) =>
          `${key}: ${node.token.getText().trim()} (extend strayExpressionReads before using render)`,
      ),
  )
}
