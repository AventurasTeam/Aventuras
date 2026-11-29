<script lang="ts">
  import { ChevronUp, ChevronDown } from '@lucide/svelte'
  import {
    ABILITIES,
    ABILITY_NAMES,
    DEFAULT_SCORES,
    STANDARD_ARRAY,
    abilityMod,
    createRules,
    type Ability,
    type AbilityScores,
  } from '#lib/services/rules/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import type { CreationSectionProps } from '../../registry.ts'

  let { ruleset, choices, onChoicesChange }: CreationSectionProps = $props()

  const scores = $derived<AbilityScores>(choices.core?.scores ?? DEFAULT_SCORES)
  const preview = $derived(
    ruleset.read(
      { characterId: 'preview', name: '', rules: createRules(ruleset, 'sheet', choices) },
      'core',
    ),
  )
  const signed = (n: number) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`)

  /** Moves `ability` one step along the standard array, swapping with whoever held that value. */
  function shift(ability: Ability, step: -1 | 1) {
    const values: readonly number[] = STANDARD_ARRAY
    const index = values.indexOf(scores[ability])
    const target = values[index - step]
    if (index === -1 || target === undefined) return
    const holder = ABILITIES.find((a) => scores[a] === target)
    if (!holder) return
    onChoicesChange({
      ...choices,
      core: {
        ...choices.core,
        scores: { ...scores, [ability]: target, [holder]: scores[ability] },
      },
    })
  }
</script>

<div class="space-y-3">
  <div>
    <h4 class="text-sm font-medium">Ability scores</h4>
    <p class="text-muted-foreground text-xs">
      The standard array: raise or lower a score and it swaps with the ability that had that value.
    </p>
  </div>

  <div class="grid gap-2 sm:grid-cols-2">
    {#each ABILITIES as ability, i (i)}
      {@const final = preview?.abilities[ability] ?? scores[ability]}
      <div class="border-border flex items-center gap-2 rounded-md border px-2 py-1.5">
        <span class="flex-1 text-sm">{ABILITY_NAMES[ability]}</span>
        <span class="w-14 text-right text-sm font-medium tabular-nums">
          {final}
          <span class="text-muted-foreground text-xs">({signed(abilityMod(final))})</span>
        </span>
        <div class="flex flex-col">
          <Button
            variant="ghost"
            size="icon"
            class="h-4 w-6"
            aria-label="Raise {ABILITY_NAMES[ability]}"
            disabled={scores[ability] === STANDARD_ARRAY[0]}
            onclick={() => shift(ability, 1)}
          >
            <ChevronUp class="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            class="h-4 w-6"
            aria-label="Lower {ABILITY_NAMES[ability]}"
            disabled={scores[ability] === STANDARD_ARRAY.at(-1)}
            onclick={() => shift(ability, -1)}
          >
            <ChevronDown class="size-3" />
          </Button>
        </div>
      </div>
    {/each}
  </div>

  {#if preview}
    <p class="text-muted-foreground text-xs">
      Starts with <span class="text-foreground font-medium">{preview.maxHp} HP</span> and
      <span class="text-foreground font-medium">AC {preview.ac}</span>.
    </p>
  {/if}
</div>
