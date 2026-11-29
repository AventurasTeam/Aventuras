import type * as z from 'zod'
import type {
  CheckKind,
  CheckKinds,
  CheckRecord,
  CreationChoices,
  D20Roll,
  Effect,
  EffectKinds,
  EffectRecipient,
  EffectType,
  EventKinds,
  EventType,
  Grant,
  ModuleId,
  ModuleStates,
  Outcome,
  RollMod,
  Rng,
  RulesActor,
  RulesEvent,
} from './types'

/** A zod object schema whose output is `T`; its shape is what the host composes. */
export type ObjectSchema<T> = z.ZodType<T> & { shape: z.ZodRawShape }

/** Reads any enabled module's slice of a character. Writes go through the hook's return value. */
export type ReadState = <K extends ModuleId>(
  actor: RulesActor,
  id: K,
) => ModuleStates[K] | undefined

/** What a hook sees of the character it is about, with its own slice already read. */
export interface HookContext<Id extends ModuleId> {
  actor: RulesActor
  own: ModuleStates[Id] | undefined
  read: ReadState
}

export interface InitContext {
  kind: 'sheet' | 'npc'
  choices: CreationChoices
  /** Every grant every enabled module handed out, in module order. */
  grants: readonly Grant[]
}

export interface PromptContext {
  actor: RulesActor
  present: readonly RulesActor[]
  read: ReadState
}

export interface RollContext {
  kind: CheckKind
  params: unknown
  adjudication: Readonly<Record<string, unknown>>
  actor: RulesActor
  target?: RulesActor
  read: ReadState
}

export interface ResolveContext extends RollContext {
  mods: readonly RollMod[]
  rng: Rng
  /** Rolls a d20 under `mods`; resolvers use this rather than `rollD20` so mods cannot be lost. */
  rollD20: () => D20Roll
}

/** A resolver's own effects, beyond those the adjudicator attached to the outcome. */
export interface ResolvedEffect {
  to: EffectRecipient
  effect: Effect
}

export interface Resolution {
  outcome: Outcome
  roll?: D20Roll
  modifier: number
  total: number
  dc?: number
  notes?: string[]
  effects?: ResolvedEffect[]
}

export interface ResolverSpec<K extends CheckKind> {
  params: ObjectSchema<CheckKinds[K]>
  label: (params: CheckKinds[K]) => string
  resolve: (params: CheckKinds[K], ctx: ResolveContext) => Resolution
}

export interface EffectSpec<T extends EffectType, Id extends ModuleId> {
  /** The payload without its `type`. */
  schema: ObjectSchema<EffectKinds[T]>
  /** Rolls whatever the payload leaves to dice, so the record holds the result. */
  plan?: (payload: EffectKinds[T], rng: Rng) => EffectKinds[T]
  apply: (payload: EffectKinds[T], ctx: HookContext<Id>) => ModuleStates[Id] | undefined
  /** "takes 4 damage" — joined into the narrator's check line. */
  describe: (payload: EffectKinds[T]) => string
}

export interface TimeContext<Id extends ModuleId> extends HookContext<Id> {
  minutes: number
  turns: number
}

export interface TimeResult<Id extends ModuleId> {
  state?: ModuleStates[Id]
  events?: RulesEvent[]
}

export interface PrepareResult {
  /** Stands in for the target's stored rules for this roll, e.g. a fresh NPC block. */
  target?: RulesActor['rules']
  effects?: ResolvedEffect[]
}

export interface RulesModule<Id extends ModuleId> {
  id: Id
  label: string
  description: string
  requires?: readonly ModuleId[]
  state?: {
    schema: z.ZodType<ModuleStates[Id]>
    init?: (ctx: InitContext) => ModuleStates[Id] | undefined
  }
  grants?: (choices: CreationChoices) => Grant[]
  adjudication?: {
    /** Extra fields the adjudicator may fill; all become optional. */
    fields?: z.ZodRawShape
    prompt?: (ctx: PromptContext) => string | null
  }
  prepare?: (ctx: RollContext) => PrepareResult | undefined
  rollModifiers?: (ctx: RollContext) => RollMod[]
  resolvers?: { [K in CheckKind]?: ResolverSpec<K> }
  effects?: { [T in EffectType]?: EffectSpec<T, Id> }
  onTimePassed?: (ctx: TimeContext<Id>) => TimeResult<Id> | undefined
  on?: {
    [E in EventType]?: (event: EventKinds[E], ctx: HookContext<Id>) => ModuleStates[Id] | undefined
  }
  narrator?: {
    stats?: (ctx: HookContext<Id>) => string | null
    check?: (record: CheckRecord) => string | null
  }
}

export type AnyRulesModule = { [Id in ModuleId]: RulesModule<Id> }[ModuleId]

export function defineModule<Id extends ModuleId>(module: RulesModule<Id>): RulesModule<Id> {
  return module
}
