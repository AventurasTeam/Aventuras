<script lang="ts">
  import type { CreationChoices, Ruleset } from '#lib/services/rules/index.ts'
  import { creationSections } from './registry.ts'

  interface Props {
    ruleset: Ruleset
    choices: CreationChoices
    onChoicesChange: (choices: CreationChoices) => void
  }

  let { ruleset, choices, onChoicesChange }: Props = $props()

  const sections = $derived(creationSections(ruleset))
</script>

{#if sections.length > 0}
  <div class="border-border space-y-4 rounded-lg border p-4">
    <div>
      <h3 class="font-medium">Character sheet</h3>
      <p class="text-muted-foreground text-xs">
        This story plays by D&D-lite rules. Your character starts with these stats.
      </p>
    </div>
    {#each sections as { id, component: Section } (id)}
      <Section {ruleset} {choices} {onChoicesChange} />
    {/each}
  </div>
{/if}
