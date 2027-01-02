import type { Liquid } from 'liquidjs'

import { createEngine } from './engine'
import type { IncludeViolation, Pack } from './types'
import { includeEdges, validatePackIncludes } from './validate-includes'

function described(violation: IncludeViolation): string {
  if (violation.reason === 'include-cycle') {
    return `include cycle: ${[...violation.cycle, violation.cycle[0]].join(' > ')}`
  }
  const [source, group] =
    violation.templateId !== undefined
      ? [violation.templateId, violation.templateGroup]
      : [violation.sourceMacroId, violation.sourceMacroGroup]
  return violation.reason === 'missing-macro'
    ? `${source} includes ${violation.macroId}, which the pack lacks`
    : `${source} (${group}) may not include ${violation.macroId} (${violation.macroGroup})`
}

export class PackLoadError extends Error {
  readonly violations: IncludeViolation[]
  constructor(violations: IncludeViolation[]) {
    super(`pack failed include validation: ${violations.map(described).join('; ')}`)
    this.name = 'PackLoadError'
    this.violations = violations
  }
}

export type LoadedPack = {
  pack: Pack
  engine: Liquid
}

export function loadPack(pack: Pack): LoadedPack {
  const engine = createEngine(pack)
  const violations = validatePackIncludes(pack, includeEdges(pack, engine))
  if (violations.length > 0) throw new PackLoadError(violations)
  return { pack, engine }
}
