import { useEffect, useRef, useState } from 'react'

/**
 * An overlay's open state that reports changes only: a Popover's `TriggerRef.close()` calls
 * `onOpenChange` on a closed popover too.
 */
export function useReportedOpen(
  onOpenChange: ((open: boolean) => void) | undefined,
): readonly [open: boolean, change: (next: boolean) => void] {
  const [open, setOpen] = useState(false)
  // Against the last change, not the last render: a handle's open() then close() in one task.
  const reported = useRef(false)
  const change = (next: boolean) => {
    if (next === reported.current) return
    reported.current = next
    setOpen(next)
    onOpenChange?.(next)
  }
  // A tier flip swaps the arms, and the open one unmounts without closing.
  const latestOnOpenChange = useRef(onOpenChange)
  useEffect(() => {
    latestOnOpenChange.current = onOpenChange
  })
  useEffect(
    () => () => {
      if (reported.current) latestOnOpenChange.current?.(false)
    },
    [],
  )
  return [open, change] as const
}
