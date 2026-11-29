<script lang="ts">
  import { story } from '#lib/stores/story.svelte.ts'
  import { ui } from '#lib/stores/ui.svelte.ts'
  import type { Character } from '#lib/types/index.ts'
  import { rulesActor, type RulesMetadata } from '#lib/services/rules/index.ts'
  import { errMessage } from '#lib/utils/error.ts'
  import { sheetSections } from './registry.ts'

  interface Props {
    character: Character
  }

  let { character }: Props = $props()

  const ruleset = $derived(story.ruleset)
  const actor = $derived(ruleset ? rulesActor(character) : null)
  const sections = $derived(ruleset ? sheetSections(ruleset) : [])

  async function save(rules: RulesMetadata) {
    try {
      await story.updateCharacterRules(character.id, rules)
    } catch (error) {
      ui.showToast(errMessage(error), 'error')
    }
  }
</script>

{#if ruleset && actor && sections.length > 0}
  <div class="mt-2 flex flex-col gap-2">
    {#each sections as { id, component: Section } (id)}
      <Section {actor} {ruleset} onChange={save} />
    {/each}
  </div>
{/if}
