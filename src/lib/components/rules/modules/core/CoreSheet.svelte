<script lang="ts">
  import { Heart, Shield, ChevronDown, Minus, Plus, Pencil } from '@lucide/svelte'
  import {
    ABILITIES,
    abilityMod,
    withSlice,
    type AbilityScores,
    type CoreState,
  } from '#lib/services/rules/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import { cn } from '#lib/utils/cn.ts'
  import type { SheetSectionProps } from '../../registry.ts'

  let { actor, ruleset, onChange }: SheetSectionProps = $props()

  const core = $derived(ruleset.read(actor, 'core'))
  const isSheet = $derived(actor.rules.kind === 'sheet')
  let expanded = $state(false)
  let editing = $state(false)
  let draft = $state<{ hp: number; maxHp: number; ac: number; abilities: AbilityScores } | null>(
    null,
  )

  const signed = (n: number) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`)
  const clampInt = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : min)))

  function save(next: CoreState) {
    onChange(withSlice(actor.rules, 'core', next))
  }

  function adjustHp(delta: number) {
    if (!core) return
    save({ ...core, hp: clampInt(core.hp + delta, 0, core.maxHp) })
  }

  function startEdit() {
    if (!core) return
    draft = { hp: core.hp, maxHp: core.maxHp, ac: core.ac, abilities: { ...core.abilities } }
    editing = true
    expanded = true
  }

  function commitEdit() {
    if (!core || !draft) return
    const { abilities: a } = draft
    const score = (value: number) => clampInt(value, 1, 30)
    const maxHp = clampInt(draft.maxHp, 1, 999)
    save({
      ...core,
      maxHp,
      hp: clampInt(draft.hp, 0, maxHp),
      ac: clampInt(draft.ac, 0, 40),
      abilities: {
        str: score(a.str),
        dex: score(a.dex),
        con: score(a.con),
        int: score(a.int),
        wis: score(a.wis),
        cha: score(a.cha),
      },
    })
    editing = false
  }

  const hpShare = $derived(core ? core.hp / core.maxHp : 0)
</script>

{#if core}
  <div class="border-border bg-muted/20 rounded-md border p-2 text-xs">
    <div class="flex items-center gap-2">
      <Heart class="text-muted-foreground size-3.5 shrink-0" />
      <div class="bg-muted h-1.5 min-w-8 flex-1 overflow-hidden rounded-full">
        <div
          class={cn(
            'h-full rounded-full transition-[width]',
            hpShare > 0.5 ? 'bg-primary' : hpShare > 0.25 ? 'bg-amber-500' : 'bg-destructive',
          )}
          style:width="{Math.round(hpShare * 100)}%"
        ></div>
      </div>
      <span class="text-foreground shrink-0 font-medium tabular-nums">{core.hp}/{core.maxHp}</span>
      <Button
        variant="ghost"
        size="icon"
        class="size-6"
        aria-label="Lose 1 HP"
        onclick={() => adjustHp(-1)}
        disabled={core.hp === 0}
      >
        <Minus class="size-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        class="size-6"
        aria-label="Gain 1 HP"
        onclick={() => adjustHp(1)}
        disabled={core.hp === core.maxHp}
      >
        <Plus class="size-3" />
      </Button>
      <span class="text-muted-foreground flex shrink-0 items-center gap-1">
        <Shield class="size-3.5" />
        <span class="text-foreground font-medium tabular-nums">{core.ac}</span>
      </span>
      {#if isSheet}
        <Button
          variant="ghost"
          size="icon"
          class="size-6"
          aria-label={expanded ? 'Hide abilities' : 'Show abilities'}
          aria-expanded={expanded}
          onclick={() => (expanded = !expanded)}
        >
          <ChevronDown class={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
        </Button>
      {/if}
    </div>

    {#if isSheet && expanded}
      {#if editing && draft}
        <div class="mt-2 grid grid-cols-3 gap-2">
          {#each ABILITIES as ability, i (i)}
            <label class="flex flex-col gap-0.5">
              <span class="text-muted-foreground text-[10px] uppercase">{ability}</span>
              <Input
                type="number"
                min={1}
                max={30}
                class="h-7 text-xs"
                bind:value={draft.abilities[ability]}
              />
            </label>
          {/each}
          <label class="flex flex-col gap-0.5">
            <span class="text-muted-foreground text-[10px] uppercase">HP</span>
            <Input type="number" min={0} class="h-7 text-xs" bind:value={draft.hp} />
          </label>
          <label class="flex flex-col gap-0.5">
            <span class="text-muted-foreground text-[10px] uppercase">Max HP</span>
            <Input type="number" min={1} class="h-7 text-xs" bind:value={draft.maxHp} />
          </label>
          <label class="flex flex-col gap-0.5">
            <span class="text-muted-foreground text-[10px] uppercase">AC</span>
            <Input type="number" min={0} class="h-7 text-xs" bind:value={draft.ac} />
          </label>
        </div>
        <div class="mt-2 flex justify-end gap-2">
          <Button variant="text" size="sm" class="h-7 text-xs" onclick={() => (editing = false)}>
            Cancel
          </Button>
          <Button size="sm" class="h-7 px-3 text-xs" onclick={commitEdit}>Save</Button>
        </div>
      {:else}
        <div class="mt-2 grid grid-cols-6 gap-1 text-center">
          {#each ABILITIES as ability, i (i)}
            <div class="bg-background/60 rounded-sm py-1">
              <div class="text-muted-foreground text-[10px] uppercase">{ability}</div>
              <div class="text-foreground font-medium tabular-nums">{core.abilities[ability]}</div>
              <div class="text-muted-foreground text-[10px] tabular-nums">
                {signed(abilityMod(core.abilities[ability]))}
              </div>
            </div>
          {/each}
        </div>
        <div class="mt-1.5 flex items-center justify-between">
          <span class="text-muted-foreground">Level {core.level}</span>
          <Button variant="ghost" size="sm" class="h-6 gap-1 px-2 text-xs" onclick={startEdit}>
            <Pencil class="size-3" />
            Edit
          </Button>
        </div>
      {/if}
    {/if}
  </div>
{/if}
