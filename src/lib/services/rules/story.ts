import type { Character, StoryEntry } from '#lib/types/index.ts'
import { formatStats } from './host/narrator'
import { buildRuleset, type Ruleset } from './host/registry'
import { readRulesMetadata } from './host/state'
import type { AnyRulesModule } from './host/module'
import type { CheckRecord, ModuleId, RulesActor } from './host/types'
import { RULES_MODULES } from './modules'

/** `StorySettings.rules`: which rules a story plays by. Absent means none. */
export interface StoryRules {
  system: 'dnd-lite'
  modules: ModuleId[]
}

export function defaultStoryRules(
  available: readonly AnyRulesModule[] = RULES_MODULES,
): StoryRules {
  return { system: 'dnd-lite', modules: available.map((m) => m.id) }
}

/**
 * The stored ids the app can still honour: unknown ids (a module since removed) are dropped,
 * then any module whose requirement is no longer there, until the set is consistent.
 */
export function effectiveModuleIds(
  stored: readonly string[],
  available: readonly AnyRulesModule[] = RULES_MODULES,
): ModuleId[] {
  const byId = new Map(available.map((m) => [m.id as string, m]))
  let kept = [...new Set(stored)].filter((id) => byId.has(id))
  for (;;) {
    const next = kept.filter((id) => (byId.get(id)?.requires ?? []).every((r) => kept.includes(r)))
    if (next.length === kept.length) return next as ModuleId[]
    kept = next
  }
}

/** The ruleset a story plays by, or null when it has no rules. */
export function storyRuleset(
  rules: StoryRules | null | undefined,
  available: readonly AnyRulesModule[] = RULES_MODULES,
): Ruleset | null {
  if (rules?.system !== 'dnd-lite') return null
  return buildRuleset(available, effectiveModuleIds(rules.modules, available))
}

/**
 * Switches one module, keeping the set consistent: switching on also switches on what it
 * requires, and switching off also switches off what requires it.
 */
export function toggleModule(
  current: readonly ModuleId[],
  id: ModuleId,
  on: boolean,
  available: readonly AnyRulesModule[] = RULES_MODULES,
): ModuleId[] {
  const byId = new Map(available.map((m) => [m.id, m]))
  const set = new Set(current)
  if (on) {
    const add = (target: ModuleId) => {
      if (set.has(target)) return
      set.add(target)
      for (const requirement of byId.get(target)?.requires ?? []) add(requirement)
    }
    add(id)
  } else {
    const remove = (target: ModuleId) => {
      if (!set.delete(target)) return
      for (const module of available) if (module.requires?.includes(target)) remove(module.id)
    }
    remove(id)
  }
  return available.map((m) => m.id).filter((m) => set.has(m))
}

/** Modules that would be switched off with `id`, for the checklist to warn about. */
export function dependentsOf(
  id: ModuleId,
  enabled: readonly ModuleId[],
  available: readonly AnyRulesModule[] = RULES_MODULES,
): ModuleId[] {
  const remaining = toggleModule(enabled, id, false, available)
  return enabled.filter((m) => m !== id && !remaining.includes(m))
}

type RulesCharacter = Pick<Character, 'id' | 'name' | 'metadata'>

/** Characters with rules data, as the host sees them. */
export function rulesActors(characters: readonly RulesCharacter[]): RulesActor[] {
  return characters.flatMap((c) => {
    const rules = readRulesMetadata(c.metadata)
    return rules ? [{ characterId: c.id, name: c.name, rules }] : []
  })
}

export function rulesActor(character: RulesCharacter): RulesActor | null {
  return rulesActors([character])[0] ?? null
}

/** The player action a narration answers, if it answers one. */
export function actionForNarration(
  entries: readonly StoryEntry[],
  narrationId: string,
): StoryEntry | null {
  const index = entries.findIndex((e) => e.id === narrationId)
  for (let i = index - 1; i >= 0; i--) {
    const entry = entries[i]
    if (entry.type === 'narration') return null
    if (entry.type === 'user_action') return entry
  }
  return null
}

/** The check rolled for the action a narration answers, if one was. */
export function checkForNarration(
  entries: readonly StoryEntry[],
  narrationId: string,
): CheckRecord | null {
  const check = actionForNarration(entries, narrationId)?.metadata?.check
  return check?.v === 1 ? check : null
}

/** The narrator's stats line for each character, for `WorldStateInjector`. */
export function characterStatsLookup(
  ruleset: Ruleset | null,
  characters: readonly RulesCharacter[],
): (characterId: string) => string | null {
  if (!ruleset) return () => null
  const actors = new Map(rulesActors(characters).map((a) => [a.characterId, a]))
  return (id) => {
    const actor = actors.get(id)
    return actor ? formatStats(ruleset, actor) || null : null
  }
}
