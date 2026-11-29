<script lang="ts">
  import { story } from '#lib/stores/story.svelte.ts'
  import { ui } from '#lib/stores/ui.svelte.ts'
  import {
    RULES_MODULES,
    defaultStoryRules,
    dependentsOf,
    effectiveModuleIds,
    toggleModule,
    type ModuleId,
  } from '#lib/services/rules/index.ts'
  import { Switch } from '#lib/components/ui/switch/index.ts'
  import { Checkbox } from '#lib/components/ui/checkbox/index.ts'
  import { Label } from '#lib/components/ui/label/index.ts'
  import { errMessage } from '#lib/utils/error.ts'

  const stored = $derived(story.currentStory?.settings?.rules ?? null)
  const enabled = $derived(stored ? effectiveModuleIds(stored.modules) : [])
  let busy = $state(false)

  async function run(change: () => Promise<void>) {
    if (busy) return
    busy = true
    try {
      await change()
    } catch (error) {
      ui.showToast(errMessage(error), 'error')
    } finally {
      busy = false
    }
  }

  const setOn = (on: boolean) =>
    run(() => story.setStoryRules(on ? (stored ?? defaultStoryRules()) : null))

  const setModule = (id: ModuleId, on: boolean) =>
    run(() => story.setRulesModules(toggleModule(enabled, id, on)))

  const labelOf = (id: ModuleId) => RULES_MODULES.find((m) => m.id === id)?.label ?? id
</script>

<div class="space-y-3 border-t pt-4">
  <div class="flex items-start justify-between gap-4">
    <div>
      <Label class="text-sm font-medium">D&D-lite rules</Label>
      <p class="text-muted-foreground text-xs">
        Stats on your character, and dice rolls for risky actions. Switching off keeps every sheet,
        so switching back on carries on where you left off.
      </p>
    </div>
    <Switch checked={!!stored} disabled={busy} onCheckedChange={setOn} />
  </div>

  {#if stored}
    <div class="space-y-2">
      {#each RULES_MODULES as module (module.id)}
        {@const on = enabled.includes(module.id)}
        {@const dependents = on ? dependentsOf(module.id, enabled) : []}
        <div class="flex items-start gap-2">
          <Checkbox
            id="rules-module-{module.id}"
            checked={on}
            disabled={busy}
            onCheckedChange={(checked) => setModule(module.id, checked === true)}
          />
          <div class="grid gap-0.5">
            <Label for="rules-module-{module.id}" class="text-sm font-normal">{module.label}</Label>
            <p class="text-muted-foreground text-xs">{module.description}</p>
            {#if dependents.length > 0}
              <p class="text-muted-foreground text-xs">
                Switching it off also switches off {dependents.map(labelOf).join(', ')}.
              </p>
            {:else if !on && module.requires?.length}
              <p class="text-muted-foreground text-xs">
                Needs {module.requires.map(labelOf).join(', ')}.
              </p>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
