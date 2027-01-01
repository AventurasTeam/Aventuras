import type { ContextGroup, IncludeSource, IncludeViolation, Pack } from './types'

// Matches `{% include 'id' %}` / `{% render "id" %}`, with optional whitespace
// trims (`{%-` / `-%}`). The bundled pack only uses the include form.
const INCLUDE_RE = /\{%-?\s*(?:include|render)\s+['"]([^'"]+)['"]/g

export function extractIncludes(source: string): string[] {
  const ids = new Set<string>()
  for (const match of source.matchAll(INCLUDE_RE)) ids.add(match[1])
  return [...ids]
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

type IncludeEdges = ReadonlyMap<string, readonly string[]>

/** The macros with an id after `first` that lead back to it through such macros alone. */
function macrosLeadingTo(first: string, edges: IncludeEdges): ReadonlySet<string> {
  const leading = new Set<string>()
  const targets = [first]
  // The loop also visits the targets pushed during it.
  for (const target of targets) {
    for (const [id, includes] of edges) {
      if (id > first && !leading.has(id) && includes.includes(target)) {
        leading.add(id)
        targets.push(id)
      }
    }
  }
  return leading
}

/** Each elementary cycle once: it is found from its smallest id, never from another. */
function includeCycles(pack: Pack): string[][] {
  const edges: IncludeEdges = new Map(
    Object.entries(pack.macros).map(([id, { source }]) => [
      id,
      extractIncludes(source).filter((target) => Object.hasOwn(pack.macros, target)),
    ]),
  )
  const cycles: string[][] = []
  for (const first of [...edges.keys()].sort()) {
    // Without this limit a wide pack with no cycle would have every include path walked.
    const leading = macrosLeadingTo(first, edges)
    const walk = (id: string, path: readonly string[]): void => {
      for (const next of edges.get(id) ?? []) {
        if (next === first) cycles.push([...path])
        else if (leading.has(next) && !path.includes(next)) walk(next, [...path, next])
      }
    }
    walk(first, [first])
  }
  return cycles
}

// Every include edge, a macro's as a template's, then the cycles. A macro both halves of a template
// include is one violation, and a bad macro edge is reported at the macro, not at its includers.
export function validatePackIncludes(pack: Pack): IncludeViolation[] {
  const fromTemplates = Object.entries(pack.templates).flatMap(([templateId, template]) =>
    edgeViolations(
      pack,
      { templateId, templateGroup: template.group },
      template.group,
      new Set([...extractIncludes(template.system), ...extractIncludes(template.user)]),
    ),
  )
  const fromMacros = Object.entries(pack.macros).flatMap(([sourceMacroId, macro]) =>
    edgeViolations(
      pack,
      { sourceMacroId, sourceMacroGroup: macro.group },
      macro.group,
      extractIncludes(macro.source),
    ),
  )
  const cycles = includeCycles(pack).map(
    (cycle): IncludeViolation => ({ reason: 'include-cycle', cycle }),
  )
  return [...fromTemplates, ...fromMacros, ...cycles]
}
