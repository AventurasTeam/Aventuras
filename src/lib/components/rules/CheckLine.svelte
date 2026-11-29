<script lang="ts">
  import { Dices } from '@lucide/svelte'
  import { formatRoll, type CheckRecord } from '#lib/services/rules/index.ts'
  import { cn } from '#lib/utils/cn.ts'

  interface Props {
    record: CheckRecord
  }

  let { record }: Props = $props()

  const outcomeLabel = $derived(
    record.outcome === 'refused'
      ? 'Not possible'
      : record.roll?.crit === 'success'
        ? 'Critical success'
        : record.roll?.crit === 'failure'
          ? 'Critical failure'
          : record.outcome === 'success'
            ? 'Success'
            : 'Failure',
  )
</script>

<div
  class="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
  title={record.reason}
>
  <Dices class="size-3.5 shrink-0" />
  <span class="text-foreground font-medium">{record.label}</span>
  {#if record.outcome !== 'refused'}
    <span class="tabular-nums">
      {formatRoll(record)}{record.dc === undefined ? '' : ` vs DC ${record.dc}`}
    </span>
  {/if}
  <span
    class={cn(
      'rounded-sm px-1.5 py-0.5 font-medium',
      record.outcome === 'success'
        ? 'bg-primary/15 text-primary'
        : record.outcome === 'failure'
          ? 'bg-destructive/15 text-destructive'
          : 'bg-muted text-muted-foreground',
    )}
  >
    {outcomeLabel}
  </span>
</div>
