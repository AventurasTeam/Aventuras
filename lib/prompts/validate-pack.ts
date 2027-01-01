import type { Liquid } from 'liquidjs'

import { messageOf } from '@/lib/thrown'

import {
  createEngine,
  halfKey,
  packIdCollisions,
  TEMPLATE_HALVES,
  templateGlobals,
  type TemplateHalf,
} from './engine'
import { filtersOf, walkSource } from './template-walk'
import { PROMPT_REGISTRY, type PromptRegistry } from './templateContextMap'
import type { ContextGroup, IncludeViolation, Pack, TemplateEntry } from './types'
import { extractIncludes, validatePackIncludes } from './validate-includes'

export type PackVariableIssue =
  | { kind: 'id-collision'; id: string }
  | { kind: 'include-violation'; violation: IncludeViolation }
  | { kind: 'unmapped-template'; templateId: string }
  | {
      kind: 'template-group-mismatch'
      templateId: string
      group: ContextGroup
      registryGroup: ContextGroup
    }
  | { kind: 'parse-error'; templateId: string; half: TemplateHalf; message: string }
  | { kind: 'undeclared-variable'; templateId: string; half: TemplateHalf; name: string }
  | { kind: 'unknown-filter'; templateId: string; half: TemplateHalf; name: string }

/** The macros an analysis can't follow: it throws on a missing one and can overflow on a cycle. */
function blockedMacros(violations: readonly IncludeViolation[]): ReadonlySet<string> {
  return new Set(
    violations.flatMap((violation) => {
      if (violation.reason === 'include-cycle') return violation.cycle
      return violation.reason === 'missing-macro' ? [violation.macroId] : []
    }),
  )
}

/** Whether a template's includes reach a blocked macro. Every id the pack lacks is in `blocked`. */
function reaches(pack: Pack, template: TemplateEntry, blocked: ReadonlySet<string>): boolean {
  const reached = new Set([...extractIncludes(template.system), ...extractIncludes(template.user)])
  // The loop also visits the ids added during it.
  for (const id of reached) {
    if (blocked.has(id)) return true
    for (const next of extractIncludes(pack.macros[id].source)) reached.add(next)
  }
  return false
}

/** One half's issues; `declared` undefined checks its filters alone. */
function halfIssues(
  engine: Liquid,
  templateId: string,
  half: TemplateHalf,
  declared: ReadonlySet<string> | undefined,
): PackVariableIssue[] {
  let filters: ReadonlySet<string>
  let reads: ReadonlySet<string>
  try {
    const nodes = walkSource(engine, halfKey(templateId, half), { followIncludes: true })
    filters = new Set(nodes.flatMap(filtersOf).map((filter) => filter.name))
    reads = templateGlobals(engine, templateId, half)
  } catch (error) {
    return [{ kind: 'parse-error', templateId, half, message: messageOf(error) }]
  }
  const undeclared = [...reads].filter((name) => declared !== undefined && !declared.has(name))
  const unknown = [...filters].filter((name) => !Object.hasOwn(engine.filters, name))
  return [
    ...undeclared
      .sort()
      .map((name): PackVariableIssue => ({ kind: 'undeclared-variable', templateId, half, name })),
    ...unknown
      .sort()
      .map((name): PackVariableIssue => ({ kind: 'unknown-filter', templateId, half, name })),
  ]
}

/**
 * A pack's templates against the variables their renders supply and the filters the engine knows,
 * by static analysis; what that doesn't see is in architecture.md → Variable registry. Id
 * collisions are returned alone; then include violations, then templates in pack order, less those
 * whose includes reach a missing macro or a cycle: the violation is their only sign. Never throws.
 */
export function validatePackVariables(
  pack: Pack,
  registry: PromptRegistry = PROMPT_REGISTRY,
): PackVariableIssue[] {
  const collisions = packIdCollisions(pack)
  if (collisions.length > 0) return collisions.map((id) => ({ kind: 'id-collision', id }))

  const violations = validatePackIncludes(pack)
  const issues: PackVariableIssue[] = violations.map((violation) => ({
    kind: 'include-violation',
    violation,
  }))
  const blocked = blockedMacros(violations)
  const engine = createEngine(pack)
  for (const [templateId, template] of Object.entries(pack.templates)) {
    if (reaches(pack, template, blocked)) continue
    // A plain lookup of an id like `constructor` would find Object.prototype's.
    const mapped =
      Object.hasOwn(registry.templateGroups, templateId) &&
      Object.hasOwn(registry.templateVariables, templateId)
    const registryGroup = registry.templateGroups[templateId]
    if (!mapped) {
      issues.push({ kind: 'unmapped-template', templateId })
    } else if (template.group !== registryGroup) {
      issues.push({
        kind: 'template-group-mismatch',
        templateId,
        group: template.group,
        registryGroup,
      })
    }
    const declared = mapped ? new Set(registry.templateVariables[templateId]) : undefined
    for (const half of TEMPLATE_HALVES) {
      issues.push(...halfIssues(engine, templateId, half, declared))
    }
  }
  return issues
}
