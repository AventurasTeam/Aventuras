import type { TriggerRef } from '@rn-primitives/popover'
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { View, type ViewStyle } from 'react-native'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useHeldUntilDismissed } from '@/hooks/use-held-until-dismissed'
import { useReportedOpen } from '@/hooks/use-reported-open'
import { useTier } from '@/hooks/use-tier'

export type RowEditorHandle = {
  open: () => void
  /** Closes the editor; resolves as `whenGone` does. */
  close: () => Promise<void>
  /**
   * Resolves once nothing of the editor is on screen or on its way, closing nothing: at once for
   * the Popover or no Sheet; else when the phone Sheet's exit ends, it unmounts, or a tier change
   * cuts it short.
   */
  whenGone: () => Promise<void>
}

export type RowEditorProps = {
  title: string
  /** A pressable; rendered `asChild` under the Popover trigger. */
  trigger: ReactElement
  children: ReactNode
  actions: ReactNode
  onOpenChange?: (open: boolean) => void
  /**
   * While true, an outside or scrim press, a Sheet drag, Android back, and on web Escape or focus
   * moving out leave it open, as a pending write needs (overlays.md). The handle's `close`, a
   * Popover trigger press on web, and a tier change, which swaps the arm, still close it.
   */
  holdOpen?: boolean
  ref?: Ref<RowEditorHandle>
}

// Both primitives wrap the trigger in a View, and Android clips a hitSlop to its parent's bounds:
// stretched to the row's height, the wrapper leaves the trigger its phone slop.
const ROOT_STYLE: ViewStyle = {
  alignSelf: 'stretch',
  alignItems: 'flex-start',
  justifyContent: 'center',
}

/**
 * A model row's editor, opened by its trigger or the handle: a Popover on the trigger at desktop
 * and tablet, an auto-height bottom Sheet on phone. The caller's body and actions do the writing.
 */
export function RowEditor(props: RowEditorProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const headingId = useId()
  // Above the arm swap: a tier change unmounts the Sheet mid-exit, which skips its `onDismissed`.
  const afterDismiss = useHeldUntilDismissed(isPhone)
  const exits = useRef<(() => void)[]>([])
  const settleExits = () => {
    for (const resolve of exits.current.splice(0)) resolve()
  }
  // An unmounted Sheet reports no exit, so a close still waiting would never settle.
  useEffect(() => {
    const waiting = exits.current
    return () => {
      for (const resolve of waiting.splice(0)) resolve()
    }
  }, [])
  const awaitExit = () =>
    new Promise<void>((resolve) => {
      exits.current.push(resolve)
      afterDismiss.hold(settleExits)
    })
  return isPhone ? (
    <SheetArm
      {...props}
      headingId={headingId}
      awaitExit={awaitExit}
      onDismissed={afterDismiss.runHeld}
    />
  ) : (
    <PopoverArm {...props} headingId={headingId} />
  )
}

type HeadingProps = { headingId: string }

function EditorBody({
  title,
  actions,
  children,
  headingId,
}: Pick<RowEditorProps, 'title' | 'actions' | 'children'> & HeadingProps) {
  return (
    <View className="gap-3">
      <Text nativeID={headingId} size="sm" className="font-medium">
        {title}
      </Text>
      {children}
      <View className="flex-row flex-wrap items-center justify-end gap-2">{actions}</View>
    </View>
  )
}

// An editor closed because another opened would pull focus back to its trigger, out of the new
// editor, which then dismisses itself.
function keepFocusInAnotherDialog(event: Event): void {
  if (document.activeElement?.closest('[role="dialog"]') != null) event.preventDefault()
}

function PopoverArm({
  title,
  trigger,
  children,
  actions,
  onOpenChange,
  holdOpen = false,
  ref,
  headingId,
}: RowEditorProps & HeadingProps) {
  const triggerRef = useRef<TriggerRef>(null)
  const [, changeOpen] = useReportedOpen(onOpenChange)
  // The Root has no controlled `open`: the trigger's handle measures the anchor, then opens.
  useImperativeHandle(ref, () => ({
    open: () => triggerRef.current?.open(),
    close: () => {
      triggerRef.current?.close()
      return Promise.resolve()
    },
    whenGone: () => Promise.resolve(),
  }))
  return (
    <Popover
      ariaLabelledBy={headingId}
      onOpenChange={changeOpen}
      onCloseAutoFocus={keepFocusInAnotherDialog}
      style={ROOT_STYLE}
    >
      <PopoverTrigger ref={triggerRef} asChild>
        {trigger}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72" dismissable={!holdOpen}>
        <EditorBody title={title} actions={actions} headingId={headingId}>
          {children}
        </EditorBody>
      </PopoverContent>
    </Popover>
  )
}

type SheetArmProps = RowEditorProps & {
  headingId: string
  /** Resolves once the Sheet's exit ends, or the editor goes without one. */
  awaitExit: () => Promise<void>
  onDismissed: () => void
}

function SheetArm({
  title,
  trigger,
  children,
  actions,
  onOpenChange,
  holdOpen = false,
  ref,
  headingId,
  awaitExit,
  onDismissed,
}: SheetArmProps) {
  const [open, changeOpen] = useReportedOpen(onOpenChange)
  // gorhom renders the content only while its modal is presented.
  const presented = useRef(false)
  // A close while opening may follow sheet.tsx's present (the Sheet still rises and leaves) or
  // precede it (nothing shows); no telling which, so it waits for the content.
  const closeOnPresent = useRef(false)
  const latestChange = useRef(changeOpen)
  useLayoutEffect(() => {
    latestChange.current = changeOpen
  })
  const change = (next: boolean) => {
    closeOnPresent.current = !next && open && !presented.current
    if (!closeOnPresent.current) changeOpen(next)
  }
  const whenGone = () =>
    presented.current || closeOnPresent.current ? awaitExit() : Promise.resolve()
  useImperativeHandle(ref, () => ({
    open: () => change(true),
    close: () => {
      change(false)
      return whenGone()
    },
    whenGone,
  }))
  const presenceChanged = useCallback((mounted: boolean) => {
    presented.current = mounted
    if (!mounted || !closeOnPresent.current) return
    closeOnPresent.current = false
    latestChange.current(false)
  }, [])
  const dismissed = () => {
    presented.current = false
    onDismissed()
  }
  return (
    <Sheet open={open} onOpenChange={change} ariaLabelledBy={headingId} style={ROOT_STYLE}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent size="auto" dismissable={!holdOpen} onDismissed={dismissed}>
        <PresenceMark onChange={presenceChanged} />
        <EditorBody title={title} actions={actions} headingId={headingId}>
          {children}
        </EditorBody>
      </SheetContent>
    </Sheet>
  )
}

/** Reports its own mount; inside a Sheet's content, that is the modal being presented. */
function PresenceMark({ onChange }: { onChange: (mounted: boolean) => void }) {
  useEffect(() => {
    onChange(true)
    return () => onChange(false)
  }, [onChange])
  return null
}
