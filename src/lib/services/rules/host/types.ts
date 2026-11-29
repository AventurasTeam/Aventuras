// Modules extend the empty interfaces below by declaration merging, so the host never names a
// kind, effect, grant or event. See docs/architecture/dnd-mode.md.

/** Module id → that module's per-character state. A module with no state maps to `null`. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ModuleStates {}

/** Check kind → the parameters its resolver reads from the adjudication. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface CheckKinds {}

/** Effect type → its payload. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface EffectKinds {}

/** Grant type → its payload. Grants are what one module hands another at character creation. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface GrantKinds {}

/** Event type → its payload. Events are raised by one module and heard by all. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface EventKinds {}

/** Module id → what the player chose for it at creation. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface CreationChoiceKinds {}

export type ModuleId = keyof ModuleStates & string
export type CheckKind = keyof CheckKinds & string
export type EffectType = keyof EffectKinds & string
export type GrantType = keyof GrantKinds & string
export type EventType = keyof EventKinds & string

type Tagged<M> = { [K in keyof M & string]: { type: K } & M[K] }[keyof M & string]

export type Effect = Tagged<EffectKinds>
export type Grant = Tagged<GrantKinds>
export type RulesEvent = Tagged<EventKinds>
export type CreationChoices = {
  [K in ModuleId & keyof CreationChoiceKinds]?: CreationChoiceKinds[K]
}

/** Uniform random in [0, 1). Injected everywhere a die is rolled. */
export type Rng = () => number

/** How a d20 roll is bent. Interpreted by `rollD20` alone. */
export type RollMod =
  | { type: 'advantage'; source: string }
  | { type: 'disadvantage'; source: string }
  | { type: 'reroll-ones'; source: string }
  | { type: 'bonus'; amount: number; source: string }
  | { type: 'natural-crits'; source: string }

export type Outcome = 'success' | 'failure' | 'refused'

export interface D20Roll {
  /** Every die thrown, after any reroll. Two under advantage or disadvantage. */
  dice: number[]
  kept: number
  mode: 'normal' | 'advantage' | 'disadvantage'
  rerolled: boolean
  /** Sum of `bonus` modifiers. */
  bonus: number
  crit: 'success' | 'failure' | null
}

export type EffectRecipient = 'actor' | 'target'

/** An effect with its dice already rolled, bound to the character it lands on. */
export interface PlannedEffect {
  characterId: string
  effect: Effect
}

/** What the turn rolled. Stored on the action entry, so replays reuse it instead of rolling. */
export interface CheckRecord {
  v: 1
  kind: CheckKind
  /** "Stealth (DEX) check" — from the resolver, so the narrator and the log agree. */
  label: string
  reason: string
  params: unknown
  /** Enabled when rolled; a later change to the set does not rewrite history. */
  modules: ModuleId[]
  actorId: string
  actorName: string
  targetId?: string
  targetName?: string
  roll?: D20Roll
  modifier: number
  total: number
  dc?: number
  outcome: Outcome
  mods: RollMod[]
  notes: string[]
  effects: PlannedEffect[]
}

/** `character.metadata.dnd`. Slices of modules that are off or gone are carried through untouched. */
export interface RulesMetadata {
  v: 1
  kind: 'sheet' | 'npc'
  modules: Partial<ModuleStates>
}

/** A character as the rules see it. */
export interface RulesActor {
  characterId: string
  name: string
  rules: RulesMetadata
}
