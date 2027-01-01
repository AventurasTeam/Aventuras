import { Tag, TypeGuards, Value, type Filter, type Liquid, type Template } from 'liquidjs'

import { messageOf } from '@/lib/thrown'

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
 * with no scope at all, so a name only an enclosing `for`, `assign` or `capture` binds is reported
 * too: pass it as an argument.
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
  return sites.flatMap(({ key, macroId, keys }) => {
    const missing = new Map<string, string>()
    for (const other of sites) {
      if (other.macroId !== macroId) continue
      for (const name of other.keys) {
        if (!keys.has(name) && !missing.has(name)) missing.set(name, other.key)
      }
    }
    return Array.from(
      missing,
      ([name, passer]) => `${key}: ${macroId} without '${name}', which ${passer} passes`,
    )
  })
}

/** Names a `staticContent` macro reads that a site doesn't pass: it may read no context variable. */
export function staticMacroContextReads(pack: Pack): string[] {
  const engine = createEngine(pack)
  return sourcesOf(pack).flatMap(({ key }) =>
    ownIncludeSites(engine, key)
      .filter(({ macroId }) => pack.macros[macroId].group === 'staticContent')
      .flatMap(({ macroId, keys }) =>
        [...macroGlobals(engine, macroId)]
          .filter((name) => !keys.has(name))
          .map(
            (name) =>
              `${key}: ${macroId} reads '${name}': pass it as an argument, or move the macro to the variable's group`,
          ),
      ),
  )
}

/** Tags LiquidJS stops reading partway, as at a filter on a `for`: it drops the rest silently. */
export function unreadTagText(pack: Pack): string[] {
  const engine = createEngine(pack)
  return sourcesOf(pack).flatMap(({ key }) =>
    walkSource(engine, key, { followIncludes: false })
      .filter((node) => node instanceof Tag)
      // An inline comment's text is never read.
      .filter((tag) => tag.name !== '#')
      .flatMap(({ token }) => {
        const { input, p, N } = token.tokenizer
        const rest = input.slice(p, N).trim()
        return rest === ''
          ? []
          : [`${key}: LiquidJS reads ${token.getText().trim()} only up to '${rest}'`]
      }),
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
  try {
    return namesOutside(engine, filter.name, expression.content, inScope)
  } catch (error) {
    return [`${filter.name} can't parse '${expression.content}': ${messageOf(error)}`]
  }
}

function namesOutside(
  engine: Liquid,
  filterName: string,
  expression: string,
  inScope: ReadonlySet<string>,
): string[] {
  const reads = engine
    .globalVariablesSync(`{% if ${expression} %}{% endif %}`)
    .filter((name) => !inScope.has(name))
    .map((name) => `${filterName} reads '${name}'`)
  // The string is parsed only as the filter runs, so no walk of the template meets these.
  const { filters } = new Value(expression, engine)
  const unknown = filters
    .filter(({ name }) => !Object.hasOwn(engine.filters, name))
    .map(({ name }) => `${filterName} uses the unknown filter '${name}'`)
  const nested = filters
    .filter(isExpressionFilter)
    .flatMap((inner) => strayNames(engine, inner, inScope))
  return [...reads, ...unknown, ...nested]
}

/**
 * Names an `_exp` filter's string reads that are neither its loop variable nor supplied, and filters
 * in it the engine lacks. A name the template itself binds is reported too.
 */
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
