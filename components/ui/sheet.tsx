import {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  type BottomSheetBackgroundProps,
  BottomSheetHandle,
  type BottomSheetHandleProps,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetTextInput,
  BottomSheetView,
} from '@gorhom/bottom-sheet'
import * as DialogPrimitive from '@rn-primitives/dialog'
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type FC,
} from 'react'
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native'
import { FadeIn, FadeOut, SlideInRight, SlideOutRight } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FullWindowOverlay as RNFullWindowOverlay } from 'react-native-screens'

import { FocusOrigin, OVERLAY_CLOSING } from '@/components/ui/focus-return'
import { isComposing } from '@/components/ui/ime'
import { InputComponentContext, type InputComponent } from '@/components/ui/input'
import { LayerExitContext } from '@/components/ui/layer-exit'
import { NativeOnlyAnimatedView } from '@/components/ui/native-only-animated-view'
import { SCRIM_OPACITY, useScrimClass } from '@/components/ui/scrim'
import { ScrollComponentContext, type ScrollComponent } from '@/components/ui/scroll-component'
import { useExitProofGestures } from '@/components/ui/sheet-exit-gestures'
import { TextClassContext } from '@/components/ui/text'
import { POINTER_EVENTS_BOX_NONE, POINTER_EVENTS_NONE } from '@/constants/styles'
import { dismissKeyboard } from '@/lib/keyboard'
import { useRegisteredOverlay } from '@/lib/stores'
import { useTheme } from '@/lib/themes'
import { cn } from '@/lib/utils'

type AutoFocusHandler = (event: Event) => void

type SheetA11yValue = {
  ariaLabel?: string
  ariaLabelledBy?: string
  /** Right-anchor only — forwarded to the dialog as aria-describedby on web. */
  ariaDescribedBy?: string
  /** Right-anchor only — forwarded to the Radix dialog's focus-on-open hook. */
  onOpenAutoFocus?: AutoFocusHandler
  /** Right-anchor only, web only — forwarded to the Radix dialog's focus-on-close hook. */
  onCloseAutoFocus?: AutoFocusHandler
}

const SheetA11yContext = createContext<SheetA11yValue | null>(null)

// Web Escape for bottom sheets, newest first, as Android's back stack runs. Heard on the way down,
// as RN-Web's text field stops the keydown, and answered a tick later: a field or a Radix layer (a
// Select, a Popover) marks an Escape it handled with preventDefault, so it closes alone.
const escapeHandlers: (() => void)[] = []
function handleEscape(event: KeyboardEvent) {
  const top = escapeHandlers.at(-1)
  if (event.key !== 'Escape' || top == null || isComposing({ nativeEvent: event })) return
  setTimeout(() => {
    if (!event.defaultPrevented && escapeHandlers.includes(top)) top()
  }, 0)
}
function pushEscapeHandler(handler: () => void): () => void {
  if (escapeHandlers.length === 0) document.addEventListener('keydown', handleEscape, true)
  escapeHandlers.push(handler)
  return () => {
    escapeHandlers.splice(escapeHandlers.indexOf(handler), 1)
    if (escapeHandlers.length === 0) document.removeEventListener('keydown', handleEscape, true)
  }
}

function useSheetA11y(): SheetA11yValue {
  const value = useContext(SheetA11yContext)
  if (!value) {
    throw new Error('Sheet subcomponents must be rendered inside <Sheet>.')
  }
  return value
}

const FullWindowOverlay = Platform.OS === 'ios' ? RNFullWindowOverlay : Fragment

// The radius is the one gorhom's default background carries; `backgroundStyle` sets none.
const QUIET_BACKGROUND: ViewStyle = { borderRadius: 15 }

// gorhom's default background and handle are also `adjustable` views with hard-coded English
// labels. Both are decoration here, so these keep them out of the accessibility tree.
// gorhom's container passes 'none'; carried as the style key, like every first-party site.
export function QuietSheetBackground({ style, pointerEvents }: BottomSheetBackgroundProps) {
  return <View style={[QUIET_BACKGROUND, style, pointerEvents === 'none' && POINTER_EVENTS_NONE]} />
}

export function QuietSheetHandle(props: BottomSheetHandleProps) {
  return (
    <BottomSheetHandle
      {...props}
      accessible={false}
      accessibilityRole={null}
      accessibilityLabel={null}
      accessibilityHint={null}
    />
  )
}

// Native-only swap: gorhom's BottomSheetTextInput feeds the sheet's
// keyboard-translate system, which is inert on web — and its blur handler
// calls TextInput.State.currentlyFocusedInput(), which react-native-web never
// implemented, so every blur of a sheet-hosted field on web throws.
// Cast: gorhom types its forwarded ref `TextInput | undefined` (it maps null
// to undefined); the instance is RN's TextInput, only the ref's empty channel
// differs.
const SheetInputComponent = (
  Platform.OS === 'web' ? TextInput : BottomSheetTextInput
) as InputComponent

type SheetBackdropProps = BottomSheetBackdropProps & {
  dismissible: boolean
  opacity: number
  onRefusedPress?: () => void
}

// Out of the a11y tree (assistive tech uses back); null role/label drop gorhom's English button.
function SheetBackdrop({ dismissible, opacity, onRefusedPress, ...props }: SheetBackdropProps) {
  return (
    <BottomSheetBackdrop
      {...props}
      appearsOnIndex={0}
      disappearsOnIndex={-1}
      opacity={opacity}
      pressBehavior={dismissible ? 'close' : 'none'}
      accessible={false}
      accessibilityRole={null}
      accessibilityLabel={null}
    >
      {/* gorhom drops its tap gesture under 'none', so a held sheet hears the tap here. */}
      {!dismissible && onRefusedPress != null ? (
        <Pressable
          accessible={false}
          focusable={false}
          style={StyleSheet.absoluteFill}
          onPress={onRefusedPress}
        />
      ) : null}
    </BottomSheetBackdrop>
  )
}

type SheetDismissal = {
  enablePanDownToClose: boolean
  enableContentPanningGesture: boolean
  backdropComponent: FC<BottomSheetBackdropProps>
}

/**
 * Spread onto a gorhom sheet: while `dismissible`, drag-down and a scrim press (the scrim spans
 * the window) both close it; otherwise neither does, and the press goes to `onRefusedPress`. On web
 * only the handle drags. A flip while open takes effect at once. `onRefusedPress` must be stable: a new identity remounts
 * the scrim.
 */
export function useSheetDismissal(
  dismissible: boolean,
  onRefusedPress?: () => void,
): SheetDismissal {
  const { theme } = useTheme()
  const opacity = SCRIM_OPACITY[theme.mode]
  const backdropComponent = useCallback(
    (props: BottomSheetBackdropProps) => (
      <SheetBackdrop
        {...props}
        dismissible={dismissible}
        opacity={opacity}
        onRefusedPress={onRefusedPress}
      />
    ),
    [dismissible, opacity, onRefusedPress],
  )
  return {
    enablePanDownToClose: dismissible,
    // A mouse selects text and presses buttons in the content; a drag of it would do both at once.
    enableContentPanningGesture: Platform.OS !== 'web',
    backdropComponent,
  }
}

// Native-only swap, as for the input: gorhom's scroll view hands the gesture to the sheet's
// drag-down at list top. Cast: its ref type covers `ScrollComponentHandle`.
const SheetScrollComponent = (
  Platform.OS === 'web' ? ScrollView : BottomSheetScrollView
) as ScrollComponent

// gorhom takes its handler hook as a prop; at module scope it stays out of the compiler's way.
const EXIT_PROOF_DRAG = { gestureEventsHandlersHook: useExitProofGestures }

type SheetAnchor = 'bottom' | 'right'
type SheetSize = 'short' | 'medium' | 'tall' | 'auto'
type SheetKeyboardBehavior = 'interactive' | 'extend'

/**
 * An rn-primitives Portal host mounted after gorhom's, for a modal that must stack over an open
 * bottom Sheet (layout.md → Stacking). Web ignores it: Radix portals to the body.
 */
export const ABOVE_SHEETS_PORTAL_HOST = 'above-sheets'

const RIGHT_WIDTH_PX = 440
const SAFE_AREA_GAP_PX = 8

// p-6 already pads the content; the inset is added on top of it so the padding
// reads the same above the nav bar as it does on a device without one.
const SHEET_PADDING_PX = 24

function safeBottomStyle(bottomInset: number): ViewStyle | undefined {
  return bottomInset > 0 ? { paddingBottom: SHEET_PADDING_PX + bottomInset } : undefined
}

const BOTTOM_SNAP_PCT: Record<Exclude<SheetSize, 'auto'>, `${number}%`> = {
  short: '33%',
  medium: '60%',
  tall: '95%',
}

type SheetContentShared = ComponentProps<typeof DialogPrimitive.Content> & {
  /**
   * Opt out of claiming the surface. Only for an overlay that must not gate the
   * Actions menu against itself — the menu's own sheet is not a foreign overlay.
   */
  suppressOverlayRegistration?: boolean
}

type BottomSheetContentProps = SheetContentShared & {
  anchor?: 'bottom'
  size?: SheetSize
  /**
   * `false` holds the sheet open against drag-down, a scrim tap, Android back (which it then
   * swallows) and Escape on web, for a pending action or an unsaved edit.
   */
  dismissable?: boolean
  /**
   * Called when a held sheet refuses a scrim tap, Android back or Escape, to raise the editor's
   * unsaved-changes guard. Drag-down has no refusal to report: the sheet snaps back.
   */
  onDismissRefused?: () => void
  /**
   * Runs once after a presented sheet's exit animation, whatever closed it, while this content is
   * still mounted. A host that unmounts the sheet mid-exit on a tier change holds its run with
   * `useHeldUntilDismissed` instead.
   */
  onDismissed?: () => void
  /**
   * Replaces the keyboard behavior `size` picks. Pin it when size crosses 'tall' while open: the
   * flip kills gorhom's content scroll on native.
   */
  keyboardBehavior?: SheetKeyboardBehavior
}

type RightSheetContentProps = SheetContentShared & {
  anchor: 'right'
  /** Names the rn-primitives Portal host to render into. */
  portalHost?: string
}

/** Keyed on `anchor`, so a prop only the other anchor reads is a type error, not a silent no-op. */
type SheetContentProps = BottomSheetContentProps | RightSheetContentProps

function SheetContent(props: SheetContentProps) {
  if (props.anchor === 'right') {
    const { anchor: _anchor, ...rest } = props
    return <RightSheetContent {...rest} />
  }
  const { anchor: _anchor, ...rest } = props
  return <BottomSheetContent {...rest} />
}

function BottomSheetContent({
  className,
  size = 'medium',
  children,
  // Pulled out of the rest bag so it can be merged with the safe-area padding
  // below rather than spread over it — a caller's `style` would otherwise drop
  // the bottom inset and put the sheet's last controls under the nav bar.
  style,
  dismissable = true,
  onDismissRefused,
  onDismissed,
  keyboardBehavior,
  suppressOverlayRegistration = false,
  ...contentProps
}: Omit<BottomSheetContentProps, 'anchor'>) {
  const { open, onOpenChange } = DialogPrimitive.useRootContext()
  useRegisteredOverlay(open && !suppressOverlayRegistration)
  const { ariaLabel, ariaLabelledBy } = useSheetA11y()
  const { theme } = useTheme()
  const insets = useSafeAreaInsets()

  // Latest-ref: the back listener must not re-subscribe on a render. Android calls the newest
  // listener first, so a re-subscribe would put it above a guard dialog opened from it.
  const latest = useRef({ open, dismissable, onOpenChange, onDismissRefused, onDismissed })
  useLayoutEffect(() => {
    latest.current = { open, dismissable, onOpenChange, onDismissRefused, onDismissed }
  })
  const reportRefused = useCallback(() => latest.current.onDismissRefused?.(), [])
  const dismissal = useSheetDismissal(dismissable, reportRefused)

  const sheetRef = useRef<BottomSheetModal>(null)
  // gorhom's dismiss() on an already-dismissed modal corrupts internal state
  // and subsequent present() becomes a silent no-op. Track actual modal state
  // so dismiss() is only called when the modal is presented.
  const isPresentedRef = useRef(false)
  // gorhom ignores a dismiss sent before its opening animation starts, and one sent before the
  // modal mounts also blocks the next present. A close requested while opening is held until
  // the sheet reports a detent, then sent from the settled state.
  const isSettledRef = useRef(false)
  const isDismissHeldRef = useRef(false)
  // gorhom drops a present() sent while its dismiss animates, then unmounts the modal through
  // the onDismiss captured when the close began. A reopen waits for that exit, then presents.
  // The fields read it too, as `LayerExitContext`: from then on gorhom hands them nothing new.
  const isDismissingRef = useRef(false)
  const [reopenCount, setReopenCount] = useState(0)
  const dismissSheet = useCallback(() => {
    isPresentedRef.current = false
    isSettledRef.current = false
    isDismissingRef.current = true
    sheetRef.current?.dismiss()
  }, [])
  const handleChange = useCallback(
    (index: number) => {
      if (index < 0) return
      isSettledRef.current = true
      if (!isDismissHeldRef.current) return
      isDismissHeldRef.current = false
      dismissSheet()
    },
    [dismissSheet],
  )
  // gorhom keeps a modal unmounted-while-presented alive until its dismiss
  // animation completes, then still fires onDismiss; that late callback must
  // not write the dead open state back through onOpenChange.
  const isMountedRef = useRef(true)
  useEffect(() => {
    isMountedRef.current = true
    isDismissingRef.current = false
    return () => {
      isMountedRef.current = false
      isDismissingRef.current = true
    }
  }, [])

  // Bottom-anchored sheets render a bare BottomSheetModal, and neither dialog (Content-only)
  // nor gorhom registers a back handler — back would hit the screen's router.back() and pop
  // the route out from under the sheet. Android-only: react-native-web's stub console.errors.
  // Held open, the sheet still claims back, so it doesn't fall through and pop the route.
  useEffect(() => {
    if (!open || Platform.OS !== 'android') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const current = latest.current
      if (current.dismissable) current.onOpenChange(false)
      else current.onDismissRefused?.()
      return true
    })
    return () => sub.remove()
  }, [open])

  useEffect(() => {
    if (!open || Platform.OS !== 'web') return
    return pushEscapeHandler(() => {
      const current = latest.current
      if (current.dismissable) current.onOpenChange(false)
      else current.onDismissRefused?.()
    })
  }, [open])

  useEffect(() => {
    let cancelled = false

    const present = () => {
      // Only claim presented at the moment we actually present, so an `open`
      // that flips back while we wait below can't leave dismiss() firing
      // against a modal that never opened.
      isPresentedRef.current = true
      isSettledRef.current = false
      sheetRef.current?.present()
    }

    // gorhom's BottomSheetModal must register with the provider's stack before
    // present() succeeds; that registration happens in the modal's own mount
    // effects, which run after this one. Defer to the next tick.
    const handle = setTimeout(() => {
      if (open) isDismissHeldRef.current = false
      if (open && !isPresentedRef.current && !isDismissingRef.current) {
        // gorhom's keyboard state is built purely from show/hide events
        // (useAnimatedKeyboard subscribes; it never reads Keyboard.metrics), so
        // it starts at height 0 and a sheet opened while the keyboard is
        // already up is never told about it — it lands underneath. Close the
        // keyboard first; focusing a field inside the sheet then fires a show
        // event it can see, which is the path that already works.
        if (Platform.OS !== 'web') {
          void dismissKeyboard().then(() => {
            if (!cancelled) present()
          })
          return
        }
        present()
      } else if (!open && isPresentedRef.current) {
        if (isSettledRef.current) dismissSheet()
        else isDismissHeldRef.current = true
      }
    }, 0)

    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [open, dismissSheet, reopenCount])

  const snapPoints = useMemo(() => {
    if (size === 'auto') return undefined
    return [BOTTOM_SNAP_PCT[size]]
  }, [size])

  // gorhom v5 defaults enableDynamicSizing=true and silently ignores snapPoints
  // when dynamic sizing is on. Derive from snapPoints presence.
  const enableDynamicSizing = snapPoints == null

  const backgroundStyle = useMemo<ViewStyle>(
    () => ({
      backgroundColor: theme.colors['--bg-overlay'],
      borderColor: theme.colors['--border-strong'],
      borderWidth: StyleSheet.hairlineWidth,
    }),
    [theme],
  )

  const handleIndicatorStyle = useMemo<ViewStyle>(
    () => ({ backgroundColor: theme.colors['--fg-muted'], opacity: 0.4 }),
    [theme],
  )

  // gorhom forwards no aria-labelledby to its container, so on web the dialog is our content
  // View, where both names reach the DOM.
  // A closing sheet's rows stay mounted through its exit; the closing mark keeps a dialog from
  // handing focus back into them (overlays.md → Close focus).
  const webDialog =
    Platform.OS === 'web'
      ? ({
          role: 'dialog',
          'aria-label': ariaLabel,
          'aria-labelledby': ariaLabelledBy,
          dataSet: open ? undefined : { [OVERLAY_CLOSING]: 'true' },
        } as object)
      : null

  // gorhom keeps the rows mounted and touchable through the exit, so a second tap on a row that
  // closes the sheet would run its handler again.
  const closingStyle = open ? undefined : POINTER_EVENTS_NONE

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={snapPoints}
      enableDynamicSizing={enableDynamicSizing}
      {...dismissal}
      {...EXIT_PROOF_DRAG}
      // 'extend' resolves to the sheet's own tallest detent. Every size here has
      // exactly one ('auto' has none), so it never grows anything — it earns its
      // keep only on 'tall', which at 95% already clears the keyboard and just
      // reflows content inside height it was going to occupy. Shorter sheets need
      // 'interactive', which lifts by the keyboard height and keeps their resting size.
      keyboardBehavior={keyboardBehavior ?? (size === 'tall' ? 'extend' : 'interactive')}
      keyboardBlurBehavior="restore"
      // Explicitly 'adjustPan', which is also gorhom's default: 'adjustResize'
      // makes it zero out `heightWithinContainer` and wait for a container shrink
      // that never arrives under edge-to-edge, putting every sheet under the
      // keyboard. Verified on-device both ways; gorhom keeps translating itself.
      android_keyboardInputMode="adjustPan"
      // 'interactive' lifts a sheet by the keyboard height, up to this inset: without it a tall
      // keyboard could put the sheet's head under the status bar.
      topInset={insets.top}
      backgroundComponent={QuietSheetBackground}
      backgroundStyle={backgroundStyle}
      handleComponent={QuietSheetHandle}
      handleIndicatorStyle={handleIndicatorStyle}
      // gorhom defaults its container to `adjustable` (RN-Web: `slider`), and native has no
      // dialog role. null, not undefined: undefined falls through to gorhom's English label.
      accessibilityRole="none"
      accessibilityLabel={Platform.OS === 'web' ? null : (ariaLabel ?? null)}
      onChange={handleChange}
      onDismiss={() => {
        if (!isMountedRef.current) return
        const hostClosed = isDismissingRef.current
        isDismissingRef.current = false
        isPresentedRef.current = false
        isSettledRef.current = false
        isDismissHeldRef.current = false
        // gorhom calls the closure of the render its close began in. The newest setter says nothing
        // when the host has closed since, and reports the close when the host has reopened.
        if (!hostClosed) latest.current.onOpenChange(false)
        else if (latest.current.open) setReopenCount((n) => n + 1)
        latest.current.onDismissed?.()
      }}
    >
      <TextClassContext.Provider value="text-fg-primary">
        <FocusOrigin />
        <LayerExitContext.Provider value={isDismissingRef}>
          {/* Swap Input's underlying TextInput with gorhom's keyboard-aware variant
              so focusing an Input inside a sheet triggers gorhom's translate-up
              behavior. Plain TextInput isn't tracked by the sheet's keyboard system. */}
          <InputComponentContext.Provider value={SheetInputComponent}>
            {/* size='auto' needs BottomSheetView for gorhom's intrinsic measurement
                (dynamic sizing measures BottomSheetView's content height). Fixed-detent
                sizes skip BottomSheetView because it captures vertical pan gestures and
                blocks nested scrollables (e.g. BottomSheetSectionList in
                SearchableOverlayList) from claiming them. */}
            {/* Edge-to-edge draws the sheet under the system navigation bar, so
                without this the last rows of a tall sheet sit behind it —
                unreachable, and a scrollable reports itself fully scrolled. */}
            {size === 'auto' ? (
              <BottomSheetView>
                <View
                  className={cn('p-6', className)}
                  {...webDialog}
                  {...(contentProps as ComponentProps<typeof View>)}
                  style={[safeBottomStyle(insets.bottom), style, closingStyle]}
                >
                  {children}
                </View>
              </BottomSheetView>
            ) : (
              // Fixed detents only: a flex-1 scroll view can't size inside auto's BottomSheetView.
              <ScrollComponentContext.Provider value={SheetScrollComponent}>
                <View
                  className={cn('flex-1 p-6', className)}
                  {...webDialog}
                  {...(contentProps as ComponentProps<typeof View>)}
                  style={[safeBottomStyle(insets.bottom), style, closingStyle]}
                >
                  {children}
                </View>
              </ScrollComponentContext.Provider>
            )}
          </InputComponentContext.Provider>
        </LayerExitContext.Provider>
      </TextClassContext.Provider>
    </BottomSheetModal>
  )
}

// Radix wraps our View in a second role="dialog" element, labelled by this Title, and
// rn-primitives forwards it none of our a11y props. Stripping its dialog semantics leaves
// our View, which carries the Sheet's name, as the one dialog. The Title stays, empty,
// because Radix warns when it is missing.
function demoteRadixDialog(title: DialogPrimitive.TitleRef | null) {
  const node = title as unknown as HTMLElement | null
  if (!node?.id) return
  const radix = node.closest(`[aria-labelledby="${node.id}"]`)
  if (radix?.getAttribute('role') !== 'dialog') return
  radix.removeAttribute('role')
  radix.removeAttribute('aria-labelledby')
  radix.removeAttribute('aria-describedby')
}

function RightSheetContent({
  className,
  portalHost,
  children,
  suppressOverlayRegistration = false,
  ...contentProps
}: Omit<RightSheetContentProps, 'anchor'>) {
  const { open } = DialogPrimitive.useRootContext()
  useRegisteredOverlay(open && !suppressOverlayRegistration)
  const scrimClass = useScrimClass()
  const insets = useSafeAreaInsets()
  const { height: screenHeight } = useWindowDimensions()
  const maxHeight = Math.max(screenHeight - insets.top - SAFE_AREA_GAP_PX, 0)
  const nativePanelStyle: ViewStyle = {
    position: 'absolute',
    top: insets.top + SAFE_AREA_GAP_PX,
    bottom: 0,
    right: 0,
    width: RIGHT_WIDTH_PX,
    maxHeight,
  }
  const { ariaLabel, ariaLabelledBy, ariaDescribedBy, onOpenAutoFocus, onCloseAutoFocus } =
    useSheetA11y()

  // aria-describedby and onCloseAutoFocus are web-only — absent from the native API surface.
  const webExtras =
    Platform.OS === 'web'
      ? ({ 'aria-describedby': ariaDescribedBy, onCloseAutoFocus } as object)
      : null

  return (
    <DialogPrimitive.Portal hostName={portalHost}>
      <FullWindowOverlay>
        <View
          className={Platform.OS === 'web' ? 'fixed inset-0' : ''}
          style={[Platform.select({ native: StyleSheet.absoluteFill }), POINTER_EVENTS_BOX_NONE]}
        >
          <NativeOnlyAnimatedView
            entering={FadeIn.duration(200)}
            exiting={FadeOut}
            style={Platform.select({ native: StyleSheet.absoluteFill })}
          >
            <DialogPrimitive.Overlay
              className={cn(
                'absolute inset-0',
                scrimClass,
                Platform.select({ web: 'animate-fade-in' }),
              )}
              style={Platform.select({ native: StyleSheet.absoluteFill })}
            />
          </NativeOnlyAnimatedView>
          <NativeOnlyAnimatedView
            entering={SlideInRight.duration(250)}
            exiting={SlideOutRight}
            style={Platform.select({ native: nativePanelStyle })}
          >
            <TextClassContext.Provider value="text-fg-primary">
              <DialogPrimitive.Content
                role="dialog"
                aria-label={ariaLabel}
                aria-labelledby={ariaLabelledBy}
                onOpenAutoFocus={onOpenAutoFocus}
                {...webExtras}
                className={cn(
                  'border border-border-strong bg-bg-overlay p-6 outline-none',
                  Platform.select({
                    web: 'absolute bottom-0 right-0 top-0 z-50 w-[440px] animate-slide-in-from-right rounded-l-lg border-r-0',
                    default: 'flex-1 rounded-l-lg border-r-0',
                  }),
                  className,
                )}
                {...contentProps}
              >
                {Platform.OS === 'web' ? (
                  <DialogPrimitive.Title ref={demoteRadixDialog} className="sr-only" />
                ) : null}
                {children}
              </DialogPrimitive.Content>
            </TextClassContext.Provider>
          </NativeOnlyAnimatedView>
        </View>
      </FullWindowOverlay>
    </DialogPrimitive.Portal>
  )
}

type SheetProps = ComponentProps<typeof DialogPrimitive.Root> & SheetA11yValue

function Sheet({
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  onOpenAutoFocus,
  onCloseAutoFocus,
  children,
  ...rootProps
}: SheetProps) {
  useEffect(() => {
    if (__DEV__ && ariaLabel === undefined && ariaLabelledBy === undefined) {
      // eslint-disable-next-line no-console -- __DEV__ a11y warning; must fire regardless of the diagnostics master gate, so the logger is the wrong channel.
      console.warn(
        'Sheet: pass `ariaLabel` or `ariaLabelledBy` for an accessible name, or `ariaLabel=""` to opt out.',
      )
    }
  }, [ariaLabel, ariaLabelledBy])

  const value = useMemo<SheetA11yValue>(
    () => ({ ariaLabel, ariaLabelledBy, ariaDescribedBy, onOpenAutoFocus, onCloseAutoFocus }),
    [ariaLabel, ariaLabelledBy, ariaDescribedBy, onOpenAutoFocus, onCloseAutoFocus],
  )

  return (
    <SheetA11yContext.Provider value={value}>
      <DialogPrimitive.Root {...rootProps}>{children}</DialogPrimitive.Root>
    </SheetA11yContext.Provider>
  )
}

function SheetTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  const { open } = DialogPrimitive.useRootContext()
  // aria-haspopup is a web-only DOM attribute; RN's prop types don't model it.
  const webProps =
    Platform.OS === 'web'
      ? ({ 'aria-haspopup': 'dialog' as const, 'aria-expanded': open } as object)
      : null
  return <DialogPrimitive.Trigger {...webProps} {...props} />
}

export { Sheet, SheetContent, SheetTrigger }
export type { AutoFocusHandler, SheetAnchor, SheetSize }
