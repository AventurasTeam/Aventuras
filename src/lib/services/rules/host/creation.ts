import type { InitContext } from './module'
import type { Ruleset } from './registry'
import { withSlice } from './state'
import type { CreationChoices, ModuleStates, RulesMetadata } from './types'

/**
 * Builds a character's rules data. Grants are collected from every module before any state is
 * initialised, so a module can hand another something regardless of their order.
 */
export function createRules(
  ruleset: Ruleset,
  kind: RulesMetadata['kind'],
  choices: CreationChoices = {},
): RulesMetadata {
  const grants = ruleset.modules.flatMap((module) => module.grants?.(choices) ?? [])
  const ctx: InitContext = { kind, choices, grants }

  let rules: RulesMetadata = { v: 1, kind, modules: {} }
  for (const module of ruleset.modules) {
    const state = module.state?.init?.(ctx)
    if (state !== undefined) {
      rules = withSlice(rules, module.id, state as ModuleStates[typeof module.id])
    }
  }
  return rules
}
