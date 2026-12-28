<script lang="ts">
  import { RadioGroup as RadioGroupPrimitive } from 'bits-ui'
  import { cn } from '#lib/utils/cn.ts'

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: RadioGroupPrimitive.ItemProps = $props()
</script>

<!-- ADR(selectable-boxes-are-the-radio): the box itself takes focus, so no radio is hidden inside. -->
<RadioGroupPrimitive.Item
  bind:ref
  class={cn(
    'border-muted bg-popover enabled:data-[state=unchecked]:hover:bg-accent enabled:data-[state=unchecked]:hover:text-accent-foreground data-[state=checked]:border-primary data-[state=checked]:bg-primary/5 focus-visible:ring-ring flex cursor-pointer flex-col items-center justify-center rounded-md border-2 p-3 text-center text-sm leading-none font-medium focus:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50',
    className,
  )}
  {...restProps}
/>
