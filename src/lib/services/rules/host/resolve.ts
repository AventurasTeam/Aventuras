import { adjudicationSchema } from './adjudication'
import { rollD20 } from './dice'
import type { ResolvedEffect, RollContext } from './module'
import type { Ruleset } from './registry'
import type { CheckRecord, Effect, PlannedEffect, Rng, RulesActor } from './types'

export type ResolveOutcome =
  | { type: 'no-check'; reason: string }
  | { type: 'check'; record: CheckRecord }
  | { type: 'invalid'; error: string }

export interface ResolveInput {
  actor: RulesActor
  /** Characters in the scene with rules data, the actor included or not. */
  present: readonly RulesActor[]
  rng: Rng
}

export function findActor(
  present: readonly RulesActor[],
  name: string | undefined,
): RulesActor | undefined {
  const wanted = name?.trim().toLowerCase()
  if (!wanted) return undefined
  return present.find((a) => a.name.trim().toLowerCase() === wanted)
}

/** Turns the adjudicator's answer into a rolled record. Rolls; writes nothing. */
export function resolveAdjudication(
  ruleset: Ruleset,
  raw: unknown,
  { actor, present, rng }: ResolveInput,
): ResolveOutcome {
  const parsed = adjudicationSchema(ruleset).safeParse(raw)
  if (!parsed.success) return { type: 'invalid', error: parsed.error.message }
  const adjudication = parsed.data
  const reason = typeof adjudication.reason === 'string' ? adjudication.reason : ''
  if (!adjudication.needsCheck) return { type: 'no-check', reason }

  const kind = typeof adjudication.kind === 'string' ? adjudication.kind : undefined
  const resolver = kind ? ruleset.resolver(kind) : undefined
  if (!kind || !resolver) return { type: 'invalid', error: `No resolver for check kind "${kind}"` }

  const params = resolver.spec.params.safeParse(adjudication)
  if (!params.success) return { type: 'invalid', error: params.error.message }

  const targetName = typeof adjudication.target === 'string' ? adjudication.target : undefined
  let target = findActor(present, targetName)
  const rollContext: RollContext = {
    kind: kind as RollContext['kind'],
    params: params.data,
    adjudication,
    actor,
    target,
    read: ruleset.read,
  }

  const prepared: ResolvedEffect[] = []
  for (const module of ruleset.modules) {
    const result = module.prepare?.(rollContext)
    if (result?.target && target) target = { ...target, rules: result.target }
    prepared.push(...(result?.effects ?? []))
  }
  rollContext.target = target

  const mods = ruleset.modules.flatMap((module) => module.rollModifiers?.(rollContext) ?? [])
  const resolution = resolver.spec.resolve(params.data, {
    ...rollContext,
    mods,
    rng,
    rollD20: () => rollD20(mods, rng),
  })

  const notes = [...(resolution.notes ?? [])]
  const attached: ResolvedEffect[] =
    resolution.outcome === 'refused'
      ? []
      : (Array.isArray(adjudication.effects) ? adjudication.effects : [])
          .filter((e) => e.on === resolution.outcome)
          .map(({ on: _on, to, ...effect }) => ({ to, effect: effect as Effect }))

  const effects: PlannedEffect[] = []
  for (const { to, effect } of [...prepared, ...(resolution.effects ?? []), ...attached]) {
    const recipient = to === 'actor' ? actor : target
    if (!recipient) {
      notes.push(`A ${effect.type} effect had no target in the scene and was dropped.`)
      continue
    }
    const planned = planEffect(ruleset, effect, rng)
    if (planned) effects.push({ characterId: recipient.characterId, effect: planned })
  }

  return {
    type: 'check',
    record: {
      v: 1,
      kind: kind as CheckRecord['kind'],
      label: resolver.spec.label(params.data),
      reason,
      params: params.data,
      modules: [...ruleset.ids],
      actorId: actor.characterId,
      actorName: actor.name,
      targetId: target?.characterId,
      targetName: target?.name ?? targetName,
      roll: resolution.roll,
      modifier: resolution.modifier,
      total: resolution.total,
      dc: resolution.dc,
      outcome: resolution.outcome,
      mods,
      notes,
      effects,
    },
  }
}

function planEffect(ruleset: Ruleset, effect: Effect, rng: Rng): Effect | null {
  const claimed = ruleset.effect(effect.type)
  if (!claimed) return null
  const payload = claimed.spec.schema.safeParse(effect)
  if (!payload.success) return null
  const planned = claimed.spec.plan ? claimed.spec.plan(payload.data, rng) : payload.data
  return { ...(planned as object), type: effect.type } as Effect
}
