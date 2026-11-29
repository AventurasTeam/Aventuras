import type { HookContext } from './module'
import type { Ruleset } from './registry'
import type { CheckRecord, ModuleId, RulesActor } from './types'

type ErasedStatsHook = (ctx: HookContext<ModuleId>) => string | null

/** "HP 9/12 AC 16 · poisoned" — every enabled module's part of the character's stats line. */
export function formatStats(ruleset: Ruleset, actor: RulesActor): string {
  return ruleset.modules
    .map((module) => {
      const stats = module.narrator?.stats as unknown as ErasedStatsHook | undefined
      return stats?.({ actor, own: ruleset.read(actor, module.id), read: ruleset.read }) ?? null
    })
    .filter((part): part is string => !!part)
    .join(' · ')
}

export function formatRoll(record: CheckRecord): string {
  const { roll, modifier, total } = record
  if (!roll) return `${total}`
  const dice =
    roll.mode === 'normal'
      ? `d20 ${roll.kept}`
      : `d20 ${roll.mode} [${roll.dice.join(', ')}] → ${roll.kept}`
  const bonus = modifier === 0 ? '' : ` ${modifier > 0 ? '+' : '−'} ${Math.abs(modifier)}`
  return `${dice}${bonus} = ${total}`
}

/** The `[CHECK]` block the narrator reads for this turn. Modules add their own lines. */
export function formatCheck(ruleset: Ruleset, record: CheckRecord): string {
  const names = new Map([[record.actorId, record.actorName]])
  if (record.targetId && record.targetName) names.set(record.targetId, record.targetName)

  const lines: string[] = []
  if (record.outcome === 'refused') {
    lines.push(`${record.label}: cannot be attempted.`)
  } else {
    const against = record.dc === undefined ? '' : ` vs DC ${record.dc}`
    lines.push(
      `${record.label}: ${formatRoll(record)}${against} — ${record.outcome.toUpperCase()}.`,
    )
  }

  const consequences = record.effects
    .map(({ characterId, effect }) => {
      const describe = ruleset.effect(effect.type)?.spec.describe
      return describe ? `${names.get(characterId) ?? 'Someone'} ${describe(effect)}` : null
    })
    .filter((line): line is string => !!line)
  if (consequences.length > 0) lines.push(`Consequences: ${consequences.join('; ')}.`)

  for (const module of ruleset.modules) {
    const line = module.narrator?.check?.(record)
    if (line) lines.push(line)
  }
  lines.push(...record.notes)

  lines.push(
    record.outcome === 'refused'
      ? 'Narrate why the attempt cannot be made; do not let it happen.'
      : record.outcome === 'success'
        ? 'Narrate the attempt succeeding.'
        : 'Narrate the attempt failing. Do not soften or reverse the failure.',
  )
  return lines.join('\n')
}
