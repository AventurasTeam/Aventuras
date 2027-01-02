import type { Liquid } from 'liquidjs'

import { createEngine, halfKey, packSources, TEMPLATE_HALVES } from './engine'
import { walkSource } from './template-walk'
import type { ContextGroup, IncludeSource, IncludeViolation, Pack } from './types'

/** The ids each source includes itself, by its engine key. */
export type IncludeEdges = ReadonlyMap<string, readonly string[]>

// loadPack asks this of every source at the app's first render, so one without any of the tags that
// name another source isn't parsed.
const INCLUDING_TAG = /\b(?:include|render|layout)\b/

// Leaves out a name that isn't a literal, and every id of a source that doesn't parse: its render
// throws the real error.
function ownIncludes(engine: Liquid, key: string): string[] {
  try {
    const nodes = walkSource(engine, key, { followIncludes: false })
    return [...new Set(nodes.flatMap((node) => node.partialScope?.()?.name ?? []))]
  } catch {
    return []
  }
}

export function includeEdges(pack: Pack, engine: Liquid): IncludeEdges {
  return new Map(
    packSources(pack).map(([key, source]) => [
      key,
      INCLUDING_TAG.test(source) ? ownIncludes(engine, key) : [],
    ]),
  )
}

/** What either half of a template includes, each id once. */
export function templateIncludes(edges: IncludeEdges, templateId: string): ReadonlySet<string> {
  return new Set(TEMPLATE_HALVES.flatMap((half) => edges.get(halfKey(templateId, half)) ?? []))
}

function edgeViolations(
  pack: Pack,
  source: IncludeSource,
  group: ContextGroup,
  macroIds: Iterable<string>,
): IncludeViolation[] {
  const violations: IncludeViolation[] = []
  for (const macroId of macroIds) {
    // A plain lookup of an id like `constructor` would find Object.prototype's.
    const macro = Object.hasOwn(pack.macros, macroId) ? pack.macros[macroId] : undefined
    if (macro === undefined) {
      violations.push({ ...source, macroId, reason: 'missing-macro' })
    } else if (macro.group !== 'staticContent' && macro.group !== group) {
      violations.push({ ...source, macroId, reason: 'group-mismatch', macroGroup: macro.group })
    }
  }
  return violations
}

/** The edges turned round: each included id to the macros that include it. */
function includersOf(edges: IncludeEdges): IncludeEdges {
  const includers = new Map<string, string[]>()
  for (const [id, includes] of edges) {
    for (const included of includes) {
      const known = includers.get(included)
      if (known) known.push(id)
      else includers.set(included, [id])
    }
  }
  return includers
}

/** The macros with an id after `first`, none on `path`, that lead to `first` through such alone. */
function macrosLeadingTo(
  first: string,
  path: readonly string[],
  includers: IncludeEdges,
): ReadonlySet<string> {
  const leading = new Set<string>()
  const targets = [first]
  // The loop also visits the targets pushed during it.
  for (const target of targets) {
    for (const id of includers.get(target) ?? []) {
      if (id > first && !path.includes(id) && !leading.has(id)) {
        leading.add(id)
        targets.push(id)
      }
    }
  }
  return leading
}

/** Each elementary cycle once: it is found from its smallest id, never from another. */
function includeCycles(pack: Pack, sourceEdges: IncludeEdges): string[][] {
  const edges: IncludeEdges = new Map(
    Object.keys(pack.macros).map((id) => [id, sourceEdges.get(id) ?? []]),
  )
  const includers = includersOf(edges)
  const cycles: string[][] = []
  for (const first of [...edges.keys()].sort()) {
    const walk = (id: string, path: readonly string[]): void => {
      // Asked anew at each step: walking on from where no cycle can close takes exponential time.
      const leading = macrosLeadingTo(first, path, includers)
      for (const next of edges.get(id) ?? []) {
        if (next === first) cycles.push([...path])
        else if (leading.has(next)) walk(next, [...path, next])
      }
    }
    walk(first, [first])
  }
  return cycles
}

// Every include edge, a macro's as a template's, then the cycles. A macro both halves of a template
// include is one violation, and a bad macro edge is reported at the macro, not at its includers.
export function validatePackIncludes(
  pack: Pack,
  edges: IncludeEdges = includeEdges(pack, createEngine(pack)),
): IncludeViolation[] {
  const fromTemplates = Object.entries(pack.templates).flatMap(([templateId, template]) =>
    edgeViolations(
      pack,
      { templateId, templateGroup: template.group },
      template.group,
      templateIncludes(edges, templateId),
    ),
  )
  const fromMacros = Object.entries(pack.macros).flatMap(([sourceMacroId, macro]) =>
    edgeViolations(
      pack,
      { sourceMacroId, sourceMacroGroup: macro.group },
      macro.group,
      edges.get(sourceMacroId) ?? [],
    ),
  )
  const cycles = includeCycles(pack, edges).map(
    (cycle): IncludeViolation => ({ reason: 'include-cycle', cycle }),
  )
  return [...fromTemplates, ...fromMacros, ...cycles]
}
