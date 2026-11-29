import type * as z from 'zod'
import type {
  AnyRulesModule,
  HookContext,
  ObjectSchema,
  ReadState,
  Resolution,
  ResolveContext,
} from './module'
import type { CheckKind, EffectType, ModuleId, ModuleStates, Rng } from './types'

export type RulesetProblem =
  | { type: 'unknown-module'; id: string }
  | { type: 'duplicate-module'; id: string }
  | { type: 'missing-requirement'; id: string; requires: string }
  | { type: 'cycle'; ids: string[] }
  | {
      type: 'duplicate-claim'
      claim: 'kind' | 'effect' | 'field' | 'effect-field'
      name: string
      modules: string[]
    }
  | { type: 'reserved-field'; name: string; module: string }

export class RulesetError extends Error {
  constructor(readonly problems: RulesetProblem[]) {
    super(problems.map(describeProblem).join('; '))
    this.name = 'RulesetError'
  }
}

export function describeProblem(problem: RulesetProblem): string {
  switch (problem.type) {
    case 'unknown-module':
      return `Unknown rules module "${problem.id}"`
    case 'duplicate-module':
      return `Rules module "${problem.id}" is listed twice`
    case 'missing-requirement':
      return `"${problem.id}" needs "${problem.requires}", which is not enabled`
    case 'cycle':
      return `Rules modules depend on each other in a loop: ${problem.ids.join(' → ')}`
    case 'duplicate-claim':
      return `${problem.claim} "${problem.name}" is claimed by ${problem.modules.join(' and ')}`
    case 'reserved-field':
      return `"${problem.module}" declares "${problem.name}", which the host reserves`
    default: {
      const unreachable: never = problem
      return unreachable
    }
  }
}

// Dispatch is by runtime string, so specs are stored erased. Every call validates its input with
// the spec's own schema first, which is what makes the erasure safe.
interface ErasedResolver {
  params: ObjectSchema<unknown>
  label: (params: unknown) => string
  resolve: (params: unknown, ctx: ResolveContext) => Resolution
}

interface ErasedEffect {
  schema: ObjectSchema<unknown>
  plan?: (payload: unknown, rng: Rng) => unknown
  apply: (payload: unknown, ctx: HookContext<ModuleId>) => unknown
  describe: (payload: unknown) => string
}

export interface Claimed<S> {
  moduleId: ModuleId
  spec: S
}

export interface Ruleset {
  /** Enabled modules, each after everything it requires. */
  readonly modules: readonly AnyRulesModule[]
  readonly ids: readonly ModuleId[]
  readonly kinds: readonly CheckKind[]
  readonly effectTypes: readonly EffectType[]
  has(id: ModuleId): boolean
  module(id: ModuleId): AnyRulesModule | undefined
  resolver(kind: string): Claimed<ErasedResolver> | undefined
  effect(type: string): Claimed<ErasedEffect> | undefined
  /** Adjudicator fields from resolvers' params and modules' extra fields, keyed by name. */
  readonly fields: ReadonlyMap<string, z.core.$ZodType>
  /** Fields of every enabled effect's payload, keyed by name. */
  readonly effectFields: ReadonlyMap<string, z.core.$ZodType>
  read: ReadState
}

export function validateModules(
  available: readonly AnyRulesModule[],
  enabled: readonly string[],
): RulesetProblem[] {
  const problems: RulesetProblem[] = []
  const byId = new Map(available.map((m) => [m.id as string, m]))
  const seen = new Set<string>()
  for (const id of enabled) {
    if (seen.has(id)) problems.push({ type: 'duplicate-module', id })
    seen.add(id)
    if (!byId.has(id)) problems.push({ type: 'unknown-module', id })
  }
  for (const id of seen) {
    for (const requires of byId.get(id)?.requires ?? []) {
      if (!seen.has(requires)) problems.push({ type: 'missing-requirement', id, requires })
    }
  }
  const ordered = topologicalOrder(
    available.filter((m) => seen.has(m.id)),
    (cycle) => problems.push({ type: 'cycle', ids: cycle }),
  )
  problems.push(...claimProblems(ordered))
  return problems
}

export function buildRuleset(
  available: readonly AnyRulesModule[],
  enabled: readonly string[],
): Ruleset {
  const problems = validateModules(available, enabled)
  if (problems.length > 0) throw new RulesetError(problems)

  const modules = topologicalOrder(
    available.filter((m) => enabled.includes(m.id)),
    () => {},
  )
  const byId = new Map<ModuleId, AnyRulesModule>(modules.map((m) => [m.id, m]))
  const resolvers = new Map<string, Claimed<ErasedResolver>>()
  const effects = new Map<string, Claimed<ErasedEffect>>()
  const fields = new Map<string, z.core.$ZodType>()
  const effectFields = new Map<string, z.core.$ZodType>()

  for (const module of modules) {
    for (const [kind, spec] of Object.entries(module.resolvers ?? {})) {
      if (!spec) continue
      const erased = spec as unknown as ErasedResolver
      resolvers.set(kind, { moduleId: module.id, spec: erased })
      for (const [name, schema] of Object.entries(erased.params.shape)) fields.set(name, schema)
    }
    for (const [type, spec] of Object.entries(module.effects ?? {})) {
      if (!spec) continue
      const erased = spec as unknown as ErasedEffect
      effects.set(type, { moduleId: module.id, spec: erased })
      for (const [name, schema] of Object.entries(erased.schema.shape))
        effectFields.set(name, schema)
    }
    for (const [name, schema] of Object.entries(module.adjudication?.fields ?? {})) {
      fields.set(name, schema)
    }
  }

  const read: ReadState = (actor, id) => {
    const schema = byId.get(id)?.state?.schema
    if (!schema) return undefined
    const parsed = schema.safeParse(actor.rules.modules[id])
    return parsed.success ? (parsed.data as ModuleStates[typeof id]) : undefined
  }

  return {
    modules,
    ids: modules.map((m) => m.id),
    kinds: [...resolvers.keys()] as CheckKind[],
    effectTypes: [...effects.keys()] as EffectType[],
    has: (id) => byId.has(id),
    module: (id) => byId.get(id),
    resolver: (kind) => resolvers.get(kind),
    effect: (type) => effects.get(type),
    fields,
    effectFields,
    read,
  }
}

/** Whether `enabled` is a set the host would accept. */
export function isValidModuleSet(
  available: readonly AnyRulesModule[],
  enabled: readonly string[],
): boolean {
  return validateModules(available, enabled).length === 0
}

function topologicalOrder(
  modules: readonly AnyRulesModule[],
  onCycle: (ids: string[]) => void,
): AnyRulesModule[] {
  const byId = new Map(modules.map((m) => [m.id as string, m]))
  const done = new Set<string>()
  const visiting: string[] = []
  const ordered: AnyRulesModule[] = []

  const visit = (module: AnyRulesModule) => {
    if (done.has(module.id)) return
    const loopStart = visiting.indexOf(module.id)
    if (loopStart !== -1) {
      onCycle([...visiting.slice(loopStart), module.id])
      return
    }
    visiting.push(module.id)
    for (const requires of module.requires ?? []) {
      const dependency = byId.get(requires)
      if (dependency) visit(dependency)
    }
    visiting.pop()
    if (!done.has(module.id)) {
      done.add(module.id)
      ordered.push(module)
    }
  }

  for (const module of modules) visit(module)
  return ordered
}

/** The adjudication's own fields, which no module may declare. */
export const RESERVED_FIELDS = ['needsCheck', 'reason', 'kind', 'target', 'effects'] as const
export const RESERVED_EFFECT_FIELDS = ['type', 'on', 'to'] as const

function claimProblems(modules: readonly AnyRulesModule[]): RulesetProblem[] {
  const problems: RulesetProblem[] = []
  const claim = (
    owners: Map<string, { moduleId: string; schema?: unknown }>,
    claimType: 'kind' | 'effect' | 'field' | 'effect-field',
    name: string,
    moduleId: string,
    schema?: unknown,
  ) => {
    const owner = owners.get(name)
    // Two modules may share a field only by sharing the schema itself.
    const reserved: readonly string[] =
      claimType === 'field'
        ? RESERVED_FIELDS
        : claimType === 'effect-field'
          ? RESERVED_EFFECT_FIELDS
          : []
    if (reserved.includes(name)) {
      problems.push({ type: 'reserved-field', name, module: moduleId })
      return
    }
    const shareable = claimType === 'field' || claimType === 'effect-field'
    if (owner && (!shareable || owner.schema !== schema)) {
      problems.push({
        type: 'duplicate-claim',
        claim: claimType,
        name,
        modules: [owner.moduleId, moduleId],
      })
    } else if (!owner) {
      owners.set(name, { moduleId, schema })
    }
  }

  const kinds = new Map<string, { moduleId: string }>()
  const effectTypes = new Map<string, { moduleId: string }>()
  const fields = new Map<string, { moduleId: string; schema?: unknown }>()
  const effectFields = new Map<string, { moduleId: string; schema?: unknown }>()
  for (const module of modules) {
    for (const [kind, spec] of Object.entries(module.resolvers ?? {})) {
      if (!spec) continue
      claim(kinds, 'kind', kind, module.id)
      for (const [name, schema] of Object.entries(
        (spec as unknown as ErasedResolver).params.shape,
      )) {
        claim(fields, 'field', name, module.id, schema)
      }
    }
    for (const [type, spec] of Object.entries(module.effects ?? {})) {
      if (!spec) continue
      claim(effectTypes, 'effect', type, module.id)
      for (const [name, schema] of Object.entries((spec as unknown as ErasedEffect).schema.shape)) {
        claim(effectFields, 'effect-field', name, module.id, schema)
      }
    }
    for (const [name, schema] of Object.entries(module.adjudication?.fields ?? {})) {
      claim(fields, 'field', name, module.id, schema)
    }
  }
  return problems
}
