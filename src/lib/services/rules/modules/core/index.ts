import * as z from 'zod'
import { parseDice, rollDice } from '../../host/dice'
import { defineModule, type ResolveContext, type Resolution } from '../../host/module'
import {
  ABILITIES,
  ABILITY_NAMES,
  DEFAULT_SCORES,
  NPC_SCORES,
  SKILLS,
  SKILL_ABILITY,
  abilityMod,
  proficiencyBonus,
  signed,
  skillName,
  type Ability,
  type AbilityScores,
  type Skill,
} from './abilities'

const scoresSchema = z.object({
  str: z.number().int().min(1).max(30),
  dex: z.number().int().min(1).max(30),
  con: z.number().int().min(1).max(30),
  int: z.number().int().min(1).max(30),
  wis: z.number().int().min(1).max(30),
  cha: z.number().int().min(1).max(30),
}) satisfies z.ZodType<AbilityScores>

const coreStateSchema = z.object({
  abilities: scoresSchema,
  proficiencies: z.array(z.enum(SKILLS)),
  saveProficiencies: z.array(z.enum(ABILITIES)),
  level: z.number().int().min(1).max(20),
  hp: z.number().int().min(0),
  maxHp: z.number().int().min(1),
  ac: z.number().int().min(0),
})
export type CoreState = z.infer<typeof coreStateSchema>

// Shared by every kind that uses them, so the registry sees one field, not two that clash.
export const abilityField = z.enum(ABILITIES).optional().describe('The ability being tested')
export const skillField = z
  .enum(SKILLS)
  .optional()
  .describe('The skill being tested, when one fits; its ability is implied')
export const dcField = z
  .number()
  .int()
  .min(1)
  .max(40)
  .optional()
  .describe(
    'Difficulty class: 5 very easy, 10 easy, 15 medium, 20 hard, 25 very hard, 30 nearly impossible',
  )
export const diceField = z.string().optional().describe('Dice to roll for the amount, e.g. "1d6+2"')
export const amountField = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe('A fixed amount instead of dice')

const checkParamsSchema = z
  .object({ ability: abilityField, skill: skillField, dc: dcField })
  .refine((p) => p.dc !== undefined && (p.ability !== undefined || p.skill !== undefined), {
    message: 'A check needs a DC and a skill or an ability',
  })
const saveParamsSchema = z
  .object({ ability: abilityField, dc: dcField })
  .refine((p) => p.dc !== undefined && p.ability !== undefined, {
    message: 'A saving throw needs an ability and a DC',
  })

export interface CheckParams {
  ability?: Ability
  skill?: Skill
  dc?: number
}
export interface SaveParams {
  ability?: Ability
  dc?: number
}
export interface AmountEffect {
  dice?: string
  amount?: number
}

const amountEffectSchema = z
  .object({ dice: diceField, amount: amountField })
  .refine((e) => e.amount !== undefined || (e.dice !== undefined && parseDice(e.dice) !== null), {
    message: 'An amount needs dice that parse or a fixed number',
  })

declare module '../../host/types' {
  interface ModuleStates {
    core: CoreState
  }
  interface CheckKinds {
    check: CheckParams
    save: SaveParams
  }
  interface EffectKinds {
    damage: AmountEffect
    heal: AmountEffect
  }
  interface GrantKinds {
    'ability-bonus': { ability: Ability; amount: number; source: string }
    proficiency: { skill: Skill; source: string }
    'save-proficiency': { ability: Ability; source: string }
    'hit-die': { sides: number; source: string }
    armor: { base: number; addDex: boolean; maxDex?: number; source: string }
  }
  interface CreationChoiceKinds {
    core: { scores?: AbilityScores; hp?: number; ac?: number }
  }
}

const MAX_SCORE = 20
const DEFAULT_HIT_DIE = 8

function planAmount(effect: AmountEffect, rng: () => number): AmountEffect {
  if (effect.amount !== undefined) return effect
  const expression = effect.dice ? parseDice(effect.dice) : null
  return { ...effect, amount: expression ? Math.max(0, rollDice(expression, rng).total) : 0 }
}

function d20Resolution(ctx: ResolveContext, modifier: number, dc: number): Resolution {
  const roll = ctx.rollD20()
  const total = roll.kept + modifier + roll.bonus
  const outcome =
    roll.crit === 'success'
      ? 'success'
      : roll.crit === 'failure'
        ? 'failure'
        : total >= dc
          ? 'success'
          : 'failure'
  return { outcome, roll, modifier: modifier + roll.bonus, total, dc }
}

export const coreModule = defineModule({
  id: 'core',
  label: 'Core rules',
  description: 'Six abilities, skills, hit points, armour class, and d20 checks and saves.',

  state: {
    schema: coreStateSchema,
    init: ({ kind, choices, grants }) => {
      const chosen = choices.core
      const abilities = { ...(chosen?.scores ?? (kind === 'npc' ? NPC_SCORES : DEFAULT_SCORES)) }
      for (const grant of grants) {
        if (grant.type === 'ability-bonus') {
          abilities[grant.ability] = Math.min(MAX_SCORE, abilities[grant.ability] + grant.amount)
        }
      }

      const hitDie = grants.findLast((g) => g.type === 'hit-die')?.sides ?? DEFAULT_HIT_DIE
      const maxHp = chosen?.hp ?? Math.max(1, hitDie + abilityMod(abilities.con))
      const armor = grants.findLast((g) => g.type === 'armor')
      const dexMod = abilityMod(abilities.dex)
      const ac =
        chosen?.ac ??
        (armor
          ? armor.base + (armor.addDex ? Math.min(dexMod, armor.maxDex ?? dexMod) : 0)
          : 10 + dexMod)

      return {
        abilities,
        proficiencies: [
          ...new Set(grants.flatMap((g) => (g.type === 'proficiency' ? [g.skill] : []))),
        ],
        saveProficiencies: [
          ...new Set(grants.flatMap((g) => (g.type === 'save-proficiency' ? [g.ability] : []))),
        ],
        level: 1,
        hp: maxHp,
        maxHp,
        ac,
      }
    },
  },

  adjudication: {
    prompt: () =>
      [
        'Call for a roll only when the outcome is uncertain and both success and failure would be interesting. Routine actions, and anything the character is clearly able to do, need no roll.',
        `- kind "check": an ability check. Prefer a skill (${SKILLS.join(', ')}); give an ability only when no skill fits.`,
        '- kind "save": a saving throw, when the character resists something done to them. Give the ability.',
        '- effects "damage" and "heal": harm or healing that follows from the outcome, as dice.',
      ].join('\n'),
  },

  resolvers: {
    check: {
      params: checkParamsSchema,
      label: (p) => {
        if (p.skill) return `${skillName(p.skill)} (${SKILL_ABILITY[p.skill].toUpperCase()}) check`
        return `${ABILITY_NAMES[p.ability ?? 'str']} check`
      },
      resolve: (p, ctx) => {
        const core = ctx.read(ctx.actor, 'core')
        const ability = p.ability ?? (p.skill ? SKILL_ABILITY[p.skill] : 'str')
        const proficient = !!p.skill && !!core?.proficiencies.includes(p.skill)
        const modifier =
          (core ? abilityMod(core.abilities[ability]) : 0) +
          (proficient && core ? proficiencyBonus(core.level) : 0)
        return d20Resolution(ctx, modifier, p.dc ?? 10)
      },
    },
    save: {
      params: saveParamsSchema,
      label: (p) => `${ABILITY_NAMES[p.ability ?? 'con']} saving throw`,
      resolve: (p, ctx) => {
        const core = ctx.read(ctx.actor, 'core')
        const ability = p.ability ?? 'con'
        const proficient = !!core?.saveProficiencies.includes(ability)
        const modifier =
          (core ? abilityMod(core.abilities[ability]) : 0) +
          (proficient && core ? proficiencyBonus(core.level) : 0)
        return d20Resolution(ctx, modifier, p.dc ?? 10)
      },
    },
  },

  effects: {
    damage: {
      schema: amountEffectSchema,
      plan: planAmount,
      apply: (e, { own }) =>
        own ? { ...own, hp: Math.max(0, own.hp - (e.amount ?? 0)) } : undefined,
      describe: (e) => `takes ${e.amount ?? 0} damage`,
    },
    heal: {
      schema: amountEffectSchema,
      plan: planAmount,
      apply: (e, { own }) =>
        own ? { ...own, hp: Math.min(own.maxHp, own.hp + (e.amount ?? 0)) } : undefined,
      describe: (e) => `regains ${e.amount ?? 0} HP`,
    },
  },

  narrator: {
    stats: ({ actor, own }) => {
      if (!own) return null
      const vitals = `HP ${own.hp}/${own.maxHp} · AC ${own.ac}`
      if (actor.rules.kind === 'npc') return vitals
      const scores = ABILITIES.map(
        (a) => `${a.toUpperCase()} ${own.abilities[a]} (${signed(abilityMod(own.abilities[a]))})`,
      ).join(' ')
      return `${scores} · ${vitals}`
    },
  },
})
