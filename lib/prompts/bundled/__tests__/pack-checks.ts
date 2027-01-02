import {
  ForTag,
  TablerowTag,
  Tag,
  Tokenizer,
  TypeGuards,
  Value,
  type Filter,
  type Hash,
  type Liquid,
  type TagToken,
  type Template,
  type TopLevelToken,
} from 'liquidjs'

import { messageOf } from '@/lib/thrown'

import { createEngine, halfKey, macroGlobals, packSources, TEMPLATE_HALVES } from '../../engine'
import { filtersOf, walkSource } from '../../template-walk'
import { PROMPT_REGISTRY, type PromptRegistry } from '../../templateContextMap'
import type { Pack } from '../../types'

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

/** Runs `check` over every node each source holds itself, not those of the macros it includes. */
function linesPerSource(pack: Pack, check: (node: Template, engine: Liquid) => string[]): string[] {
  const engine = createEngine(pack)
  return packSources(pack).flatMap(([key]) =>
    walkSource(engine, key, { followIncludes: false })
      .flatMap((node) => check(node, engine))
      .map((offence) => `${key}: ${offence}`),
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
  const sites = packSources(pack).flatMap(([key]) =>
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
  return linesPerSource(pack, (node, engine) => {
    const site = includeSite(node)
    if (site === null || pack.macros[site.macroId].group !== 'staticContent') return []
    return [...macroGlobals(engine, site.macroId)]
      .filter((name) => !site.keys.has(name))
      .map(
        (name) =>
          `${site.macroId} reads '${name}': pass it as an argument, or move the macro to the variable's group`,
      )
  })
}

/** Tags LiquidJS stops reading partway, as at a filter on a `for`: it drops the rest silently. */
export function unreadTagText(pack: Pack): string[] {
  return linesPerSource(pack, (node) => {
    // An inline comment's text is never read.
    if (!(node instanceof Tag) || node.name === '#') return []
    const { input, p, N } = node.token.tokenizer
    const rest = input.slice(p, N).trim()
    if (rest === '') return []
    return [`LiquidJS reads ${node.token.getText().trim()} only up to '${rest}'`]
  })
}

/** LiquidJS returns the first of several values in a row, as in `{{ name upcase }}`. */
function isOneValue({ initial }: Value): boolean {
  let values = 0
  for (const token of initial.postfix) {
    if (!TypeGuards.isOperatorToken(token)) values += 1
    else if (token.operator !== 'not') values -= 1
  }
  return values === 1
}

const FOR_WORDS: ReadonlySet<string> = new Set(['limit', 'offset', 'reversed'])
const TABLEROW_WORDS: ReadonlySet<string> = new Set(['cols', 'limit', 'offset'])

/** Whether a loop holds a word it doesn't read, or one without the value it needs. */
function holdsStrayLoopWord({ hash }: Hash, read: ReadonlySet<string>): boolean {
  return Object.entries(hash).some(
    ([word, value]) => !read.has(word) || (word !== 'reversed' && value === undefined),
  )
}

/** The value as its source writes it. */
function valueText({ initial }: Value): string {
  const [first] = initial.postfix
  const begin = Math.min(...initial.postfix.map((token) => token.begin))
  const end = Math.max(...initial.postfix.map((token) => token.end))
  return first.input.slice(begin, end)
}

// LiquidJS yields undefined for a value that isn't there.
const givenArguments = (node: Template) =>
  [...(node.arguments?.() ?? [])].filter((value) => value !== undefined)

/** A second word after a value, by the value: an `elsif`'s has only its opening tag for a node. */
function strayWords(node: Template): string[] {
  return givenArguments(node)
    .filter((value): value is Value => value instanceof Value && !isOneValue(value))
    .map((value) => `LiquidJS drops a word of '${valueText(value)}'`)
}

/** Whether a loop or an include takes a stray word for a flag of its own. */
function takesWordForFlag(node: Template): boolean {
  if (node instanceof ForTag) return holdsStrayLoopWord(node.hash, FOR_WORDS)
  if (node instanceof TablerowTag) return holdsStrayLoopWord(node.args, TABLEROW_WORDS)
  const partial = node.partialScope?.()
  return partial !== undefined && Array.from(partial.scope).length !== givenArguments(node).length
}

/**
 * A source's tags and outputs, a liquid tag's lines among them, less what a comment holds. By token,
 * since no parsed node holds an `elsif`, a `when` or an `else`.
 */
function markupTokens(engine: Liquid, source: string): TopLevelToken[] {
  const markup: TopLevelToken[] = []
  let inComment = false
  const take = (tokens: readonly TopLevelToken[]): void => {
    for (const token of tokens) {
      const tag = TypeGuards.isTagToken(token) ? token : undefined
      if (tag?.name === 'comment') inComment = true
      else if (tag?.name === 'endcomment') inComment = false
      else if (inComment || tag?.name === '#') continue
      else if (tag?.name === 'liquid') take(tag.tokenizer.readLiquidTagTokens(engine.options))
      else if (tag !== undefined || TypeGuards.isOutputToken(token)) markup.push(token)
    }
  }
  take(new Tokenizer(source, engine.options.operators).readTopLevelTokens(engine.options))
  return markup
}

/** What an `else` ignores, and what a `when` or a `cycle` skips from a value to the next separator. */
function skippedText({ name, tokenizer }: TagToken): string {
  if (name === 'else') return tokenizer.remaining().trim()
  if (name !== 'when' && name !== 'cycle') return ''
  // A cycle's first value may be its group's name, before a colon.
  let separator = name === 'when' ? /^(?:,|or\b)/ : /^[,:]/
  for (;;) {
    tokenizer.readValue()
    tokenizer.skipBlank()
    const found = separator.exec(tokenizer.remaining())
    if (found === null) return tokenizer.remaining().trim()
    tokenizer.advance(found[0].length)
    if (name === 'cycle') separator = /^,/
  }
}

const QUOTED = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/gs
// A name may hold any character from U+0080 up.
const NAME = String.raw`[\w.?\u0080-\uffff-]+`
/** Stands for a bracket found to hold one value, so what follows one can't join what precedes it. */
const READ = '\u007f'
const ONE_VALUE_BRACKET = new RegExp(
  String.raw`\[\s*(?:''|${NAME})(?:${READ}(?:\.${NAME})?)*\s*\]`,
  'g',
)

/** Whether a bracket holds more than one value: LiquidJS reads the first and skips to its end. */
function holdsBracketRest(text: string): boolean {
  let rest = text.replace(QUOTED, "''")
  for (let inner = ''; inner !== rest; rest = rest.replace(ONE_VALUE_BRACKET, READ)) inner = rest
  return rest.includes('[')
}

/** Filters and words LiquidJS drops or misreads in a tag or an output it reads to the end. */
export function droppedMarkup(pack: Pack): string[] {
  const engine = createEngine(pack)
  const stray = linesPerSource(pack, (node) => {
    const words = strayWords(node)
    if (words.length > 0 || !takesWordForFlag(node)) return words
    return [`LiquidJS takes a word of ${node.token.getText().trim()} for a flag`]
  })
  const skipped = packSources(pack).flatMap(([key, source]) =>
    markupTokens(engine, source).flatMap((token) => {
      const text = token.getText().trim()
      const rest = TypeGuards.isTagToken(token) ? skippedText(token) : ''
      return [
        ...(rest === '' ? [] : [`${key}: LiquidJS skips '${rest}' in ${text}`]),
        ...(holdsBracketRest(text)
          ? [`${key}: LiquidJS reads only the first value in a bracket of ${text}`]
          : []),
      ]
    }),
  )
  return [...stray, ...skipped]
}

/** Include, render and layout tags whose name isn't a literal, which no other check can follow. */
export function includesByVariable(pack: Pack): string[] {
  return linesPerSource(pack, (node) =>
    node.partialScope !== undefined && node.partialScope() === undefined
      ? [node.token.getText()]
      : [],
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
  return linesPerSource(pack, (node) => {
    // By tag name: partialScope, which says `isolated`, is undefined for a variable's name.
    if (!(node instanceof Tag) || node.name !== 'render') return []
    // A token inside a liquid tag keeps its line break.
    return [`${node.token.getText().trim()} (extend strayExpressionReads before using render)`]
  })
}
