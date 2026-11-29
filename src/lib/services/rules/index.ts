export { RULES_MODULES } from './modules'
export {
  buildRuleset,
  validateModules,
  isValidModuleSet,
  describeProblem,
  RulesetError,
  type Ruleset,
  type RulesetProblem,
} from './host/registry'
export { adjudicationSchema, adjudicationGuidance, type Adjudication } from './host/adjudication'
export {
  resolveAdjudication,
  findActor,
  type ResolveOutcome,
  type ResolveInput,
} from './host/resolve'
export { applyTurn, raiseEvent, type TurnInput, type TurnResult } from './host/apply'
export { createRules, completeRules } from './host/creation'
export { formatCheck, formatRoll, formatStats } from './host/narrator'
export {
  sameSlice,
  readRulesMetadata,
  writeRulesMetadata,
  withSlice,
  RULES_METADATA_KEY,
} from './host/state'
export { parseDice, rollDice, rollD20, cryptoRng, seededRng } from './host/dice'
export { defineModule, type AnyRulesModule, type RulesModule } from './host/module'
export type * from './host/types'
export {
  ABILITIES,
  ABILITY_NAMES,
  DEFAULT_SCORES,
  SKILLS,
  SKILL_ABILITY,
  STANDARD_ARRAY,
  abilityMod,
  proficiencyBonus,
  isStandardArray,
  type Ability,
  type AbilityScores,
  type Skill,
} from './modules/core/abilities'
export type { CoreState } from './modules/core'
export {
  defaultStoryRules,
  effectiveModuleIds,
  storyRuleset,
  toggleModule,
  dependentsOf,
  rulesActors,
  rulesActor,
  checkForNarration,
  actionForNarration,
  characterStatsLookup,
  type StoryRules,
} from './story'
export { coreModule } from './modules/core'
