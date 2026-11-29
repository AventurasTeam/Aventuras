import type { HookContext, TimeContext } from './module'
import type { Ruleset } from './registry'
import { sameSlice, withSlice } from './state'
import type { CheckRecord, ModuleId, ModuleStates, RulesActor, RulesEvent } from './types'

// Hooks are called across every module, so they are typed here without their module's id.
type ErasedTimeHook = (
  ctx: TimeContext<ModuleId>,
) => { state?: unknown; events?: readonly RulesEvent[] } | undefined
type ErasedEventHook = (payload: RulesEvent, ctx: HookContext<ModuleId>) => unknown

export interface TurnInput {
  record?: CheckRecord | null
  /** Every character with rules data. Effects land only on characters listed here. */
  actors: readonly RulesActor[]
  /** In-story minutes the turn covered; 0 when time did not move. */
  minutes: number
  turns: number
}

export interface TurnResult {
  /** Only the characters whose rules data changed, with their new data. */
  changed: RulesActor[]
  /** Why a planned effect was not applied, e.g. its module has since been switched off. */
  skipped: string[]
}

/** Applies what a turn did to the rules state. Pure: the caller writes `changed`. */
export function applyTurn(ruleset: Ruleset, input: TurnInput): TurnResult {
  const working = new Map(input.actors.map((a) => [a.characterId, a]))
  const touched = new Set<string>()
  const skipped: string[] = []

  const setSlice = (characterId: string, id: ModuleId, state: unknown) => {
    const actor = working.get(characterId)
    if (!actor || state === undefined) return
    if (sameSlice(actor.rules.modules[id], state)) return
    working.set(characterId, {
      ...actor,
      rules: withSlice(actor.rules, id, state as ModuleStates[typeof id]),
    })
    touched.add(characterId)
  }

  const context = (actor: RulesActor, id: ModuleId): HookContext<ModuleId> => ({
    actor,
    own: ruleset.read(actor, id),
    read: ruleset.read,
  })

  for (const { characterId, effect } of input.record?.effects ?? []) {
    const claimed = ruleset.effect(effect.type)
    const actor = working.get(characterId)
    if (!claimed) {
      skipped.push(`No enabled module applies "${effect.type}" effects.`)
      continue
    }
    if (!actor) {
      skipped.push(`The ${effect.type} effect's character is not in the story's rules data.`)
      continue
    }
    const payload = claimed.spec.schema.safeParse(effect)
    if (!payload.success) {
      skipped.push(`A ${effect.type} effect could not be read.`)
      continue
    }
    setSlice(
      characterId,
      claimed.moduleId,
      claimed.spec.apply(payload.data, context(actor, claimed.moduleId)),
    )
  }

  for (const characterId of working.keys()) {
    const events: RulesEvent[] = []
    for (const module of ruleset.modules) {
      if (!module.onTimePassed) continue
      const actor = working.get(characterId)!
      const ctx: TimeContext<ModuleId> = {
        ...context(actor, module.id),
        minutes: input.minutes,
        turns: input.turns,
      }
      const result = (module.onTimePassed as unknown as ErasedTimeHook)(ctx)
      setSlice(characterId, module.id, result?.state)
      events.push(...(result?.events ?? []))
    }
    for (const event of events) {
      const next = raiseEvent(ruleset, working.get(characterId)!, event)
      if (next !== working.get(characterId)) {
        working.set(characterId, next)
        touched.add(characterId)
      }
    }
  }

  return { changed: [...touched].map((id) => working.get(id)!), skipped }
}

/** Lets every module hear `event` for one character, e.g. a rest chosen from the sheet. */
export function raiseEvent(ruleset: Ruleset, actor: RulesActor, event: RulesEvent): RulesActor {
  let current = actor
  for (const module of ruleset.modules) {
    const hooks = module.on as Partial<Record<string, ErasedEventHook>> | undefined
    const handler = hooks?.[(event as { type: string }).type]
    if (!handler) continue
    const next = handler(event, {
      actor: current,
      own: ruleset.read(current, module.id),
      read: ruleset.read,
    })
    if (next !== undefined && !sameSlice(next, current.rules.modules[module.id])) {
      current = {
        ...current,
        rules: withSlice(current.rules, module.id, next as ModuleStates[typeof module.id]),
      }
    }
  }
  return current
}
