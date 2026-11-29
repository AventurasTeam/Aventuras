export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
export type Ability = (typeof ABILITIES)[number]
export type AbilityScores = Record<Ability, number>

export const ABILITY_NAMES = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
} as const satisfies Record<Ability, string>

export const SKILLS = [
  'acrobatics',
  'animal-handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight-of-hand',
  'stealth',
  'survival',
] as const
export type Skill = (typeof SKILLS)[number]

export const SKILL_ABILITY = {
  acrobatics: 'dex',
  'animal-handling': 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  'sleight-of-hand': 'dex',
  stealth: 'dex',
  survival: 'wis',
} as const satisfies Record<Skill, Ability>

export function skillName(skill: Skill): string {
  return skill
    .split('-')
    .map((word) => (word === 'of' ? word : word[0].toUpperCase() + word.slice(1)))
    .join(' ')
}

/** The 5e standard array, highest first. */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const

export const DEFAULT_SCORES: AbilityScores = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }
export const NPC_SCORES: AbilityScores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2)
}

export function proficiencyBonus(level: number): number {
  return 2 + Math.floor((Math.max(1, level) - 1) / 4)
}

export function signed(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : `+${value}`
}

/** Whether `scores` is the standard array assigned one-to-one. */
export function isStandardArray(scores: AbilityScores): boolean {
  const sorted = ABILITIES.map((a) => scores[a]).toSorted((a, b) => b - a)
  return sorted.every((score, i) => score === STANDARD_ARRAY[i])
}
