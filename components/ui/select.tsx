import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet'
import * as RadioGroupBase from '@rn-primitives/radio-group'
import * as SelectBase from '@rn-primitives/select'
import { Check, ChevronDown, ChevronDownIcon, ChevronUpIcon } from 'lucide-react-native'
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from 'react'
import { Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native'
// rn-primitives Content stamps onStartShouldSetResponder={() => true},
// which competes with RN's JS-side ScrollView pan claim. Gesture-handler's
// ScrollView uses native gesture handling and bypasses the JS responder.
import { ScrollView } from 'react-native-gesture-handler'
import { FadeIn, FadeOut } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FullWindowOverlay as RNFullWindowOverlay } from 'react-native-screens'

import { Heading } from '@/components/ui/heading'
import { useChipHitSlop } from '@/components/ui/hit-slop'
import { Icon } from '@/components/ui/icon'
import { NativeOnlyAnimatedView } from '@/components/ui/native-only-animated-view'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { QuietSheetBackground, QuietSheetHandle, useSheetDismissal } from '@/components/ui/sheet'
import { Text, TextClassContext } from '@/components/ui/text'
import { POINTER_EVENTS_BOX_NONE, POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import { useDensity, type DensityValue } from '@/lib/density'
import { dismissKeyboard, isKeyboardVisible } from '@/lib/keyboard'
import { useRegisteredOverlay } from '@/lib/stores'
import { useTheme } from '@/lib/themes'
import { cn } from '@/lib/utils'

import { changesOnly } from './select-pick'

const FullWindowOverlay = Platform.OS === 'ios' ? RNFullWindowOverlay : Fragment

const Root = SelectBase.Root
const Group = SelectBase.Group

function Value({
  className,
  placeholder,
  children,
}: {
  className?: string
  placeholder?: string
  children?: ReactNode
}) {
  const { value } = SelectBase.useRootContext()
  const empty = !value?.value
  const display = empty ? (children ?? placeholder ?? '') : value.label
  return (
    <Text
      size="sm"
      variant={empty ? 'muted' : 'default'}
      className={cn('flex-auto', className)}
      numberOfLines={1}
    >
      {display}
    </Text>
  )
}

type TriggerSize = 'xs' | 'sm' | 'md'

const TRIGGER_SIZE_HEIGHT: Record<TriggerSize, string> = {
  xs: 'h-control-xs',
  sm: 'h-control-sm',
  md: 'h-control-md',
}

// touch.md → Touch-target floor.
const PHONE_FLOOR = 'min-h-touch'

// The floor as one height. Over a shorter height, Yoga leaves a min-height out of the parent's
// size: what follows overlaps the trigger, and a scroller cuts it.
function phoneTriggerHeight(size: TriggerSize, density: DensityValue): string {
  // `xs` stays level with the chips beside it and takes their hit slop instead.
  if (size === 'xs') return TRIGGER_SIZE_HEIGHT.xs
  // The one height that reaches the floor by itself, and passes it at comfortable.
  if (size === 'md' && density !== 'compact') return TRIGGER_SIZE_HEIGHT.md
  return 'h-touch'
}

function Trigger({
  className,
  children,
  size = 'md',
  ...props
}: ComponentProps<typeof SelectBase.Trigger> & {
  children?: ReactNode
  size?: TriggerSize
}) {
  const isPhone = useTier() === 'phone'
  const density = useDensity().resolved
  const chipSlop = useChipHitSlop()
  return (
    <SelectBase.Trigger
      hitSlop={size === 'xs' ? chipSlop : undefined}
      className={cn(
        'flex flex-row items-center justify-between gap-2 rounded-md border border-border bg-bg-base px-3 active:bg-tint-hover',
        isPhone ? phoneTriggerHeight(size, density) : TRIGGER_SIZE_HEIGHT[size],
        Platform.select({
          web: 'whitespace-nowrap outline-none transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-focus-ring [&_svg]:pointer-events-none [&_svg]:shrink-0',
        }),
        props.disabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      <>{children}</>
      <Icon as={ChevronDown} aria-hidden size="md" className="text-fg-muted" />
    </SelectBase.Trigger>
  )
}

// Matches the rows' pb-4 so the padding below the last row reads the same
// above a nav bar as it does on a device without one.
const SHEET_CONTENT_PADDING_PX = 16

function sheetSafeBottomStyle(bottomInset: number): ViewStyle | undefined {
  return bottomInset > 0 ? { paddingBottom: SHEET_CONTENT_PADDING_PX + bottomInset } : undefined
}

// forms.md → Phone-tier dropdown surface.
const SHEET_MAX_WINDOW_SHARE = 0.6

// Native layer sits between Dialog's overlay (z-50) and the Toaster (z-100) in the root portal
// host: a Select from a dialog opens over it; a toast shows over the Select (toast.md → Z-index).
const ABOVE_DIALOG: ViewStyle = { zIndex: 60 }

const SHEET_BORDER_PX = StyleSheet.hairlineWidth

// The heading stays while a list past the cap scrolls under it.
const STICKY_HEADING = [0]

// Its fill would cover the sheet's side border, which is drawn beneath the content.
const HEADING_INSET: ViewStyle = { marginHorizontal: SHEET_BORDER_PX }

function PhoneSheetContent({
  className,
  children,
  portalHost,
  label,
}: {
  className?: string
  children?: ReactNode
  portalHost?: string
  label?: string
}) {
  const { open, onOpenChange } = SelectBase.useRootContext()
  useRegisteredOverlay(open)
  const { theme } = useTheme()
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const dismissal = useSheetDismissal(true)
  const hasHeading = label != null && label.length > 0

  const sheetRef = useRef<BottomSheet>(null)

  // gorhom learns the keyboard only from show/hide events, so a sheet opened over a raised one
  // lands under it. Not awaited like sheet.tsx: the index must follow `open` (below).
  useEffect(() => {
    if (open && isKeyboardVisible()) void dismissKeyboard()
  }, [open])

  const backgroundStyle = useMemo<ViewStyle>(
    () => ({
      backgroundColor: theme.colors['--bg-overlay'],
      borderColor: theme.colors['--border-strong'],
      borderWidth: SHEET_BORDER_PX,
    }),
    [theme],
  )

  const handleIndicatorStyle = useMemo<ViewStyle>(
    () => ({ backgroundColor: theme.colors['--fg-muted'], opacity: 0.4 }),
    [theme],
  )

  return (
    // SelectBase.Portal re-wraps children with Select.Root context at its render
    // location. We use gorhom's inline BottomSheet (not BottomSheetModal) so the
    // sheet renders in-tree inside that re-wrap, keeping SelectBase.Content's
    // Root context lookup happy. BottomSheetModal would portal again and lose it.
    <SelectBase.Portal hostName={portalHost}>
      <FullWindowOverlay>
        <View
          style={[
            StyleSheet.absoluteFill,
            ABOVE_DIALOG,
            open ? POINTER_EVENTS_BOX_NONE : POINTER_EVENTS_NONE,
          ]}
        >
          <BottomSheet
            ref={sheetRef}
            // Derived inline, never via state. The portal mounts fresh on open,
            // and gorhom's index-change effect snaps through handleSnapToIndex,
            // which no-ops before the container has measured — so an index moved
            // to 0 by a mount effect is dropped and the sheet stays closed while
            // `open` says otherwise. Its own animate-on-mount path waits for
            // layout; this must be the initial index for that to run.
            index={open ? 0 : -1}
            enableDynamicSizing
            maxDynamicContentSize={Math.round(windowHeight * SHEET_MAX_WINDOW_SHARE)}
            {...dismissal}
            // One detent, so 'extend' resolves to the position the sheet
            // already holds and grows nothing. 'interactive' lifts it by the
            // keyboard height instead — same call sheet.tsx makes below 'tall'.
            keyboardBehavior="interactive"
            keyboardBlurBehavior="restore"
            // 'adjustPan' deliberately — see sheet.tsx for why 'adjustResize'
            // puts every sheet back under the keyboard.
            android_keyboardInputMode="adjustPan"
            // As in sheet.tsx: the keyboard lift stops below the status bar.
            topInset={insets.top}
            backgroundComponent={QuietSheetBackground}
            backgroundStyle={backgroundStyle}
            handleComponent={QuietSheetHandle}
            handleIndicatorStyle={handleIndicatorStyle}
            // Native-only sheet: replaces gorhom's `adjustable` role and English 'Bottom Sheet' label.
            accessibilityRole="none"
            accessibilityLabel={label || null}
            onClose={() => onOpenChange(false)}
          >
            <TextClassContext.Provider value="text-fg-primary">
              <SelectBase.Content
                disablePositioningStyle
                position="popper"
                className={cn('flex-1 outline-none', className)}
              >
                {/* gorhom sizes the sheet by this scroll view's content alone, so the
                    heading and every padding sit inside it. */}
                <BottomSheetScrollView
                  keyboardShouldPersistTaps="handled"
                  stickyHeaderIndices={hasHeading ? STICKY_HEADING : undefined}
                >
                  {hasHeading && (
                    <View className="bg-bg-overlay px-4 pb-3 pt-4" style={HEADING_INSET}>
                      <Heading level={2}>{label}</Heading>
                    </View>
                  )}
                  {/* Edge-to-edge draws under the nav bar; without the inset the
                      last option and the tail action sit behind it. */}
                  <View
                    className={cn('px-4 pb-4', !hasHeading && 'pt-4')}
                    style={sheetSafeBottomStyle(insets.bottom)}
                  >
                    <SelectBase.Viewport>{children}</SelectBase.Viewport>
                  </View>
                </BottomSheetScrollView>
              </SelectBase.Content>
            </TextClassContext.Provider>
          </BottomSheet>
        </View>
      </FullWindowOverlay>
    </SelectBase.Portal>
  )
}

const POPOVER_EDGE_GAP_PX = 8

function PopoverContent({
  className,
  children,
  position = 'popper',
  portalHost,
  ...props
}: ComponentProps<typeof SelectBase.Content> & {
  className?: string
  portalHost?: string
}) {
  // Radix gives web the trigger's width and the room round it as CSS variables;
  // native has no equivalent so we derive both from the measured trigger +
  // window + insets. avoidCollisions in the native
  // primitive only clamps the top against screen bounds, leaving content to
  // overflow without scrolling — drive maxHeight ourselves so the inner
  // ScrollView clamps and actually scrolls.
  const { open, triggerPosition } = SelectBase.useRootContext()
  // Radix's web listbox is modal: it traps focus and blocks pointer events outside it.
  useRegisteredOverlay(Platform.OS === 'web' && open)
  // Radix leaves a space typed in its search to the browser, which scrolls the list by a page. On
  // the document, after Radix: it takes no key that is already prevented.
  useEffect(() => {
    if (Platform.OS !== 'web' || !open) return
    const keepTheListStill = (event: KeyboardEvent) => {
      if (event.key === ' ') event.preventDefault()
    }
    document.addEventListener('keydown', keepTheListStill)
    return () => document.removeEventListener('keydown', keepTheListStill)
  }, [open])
  const { height: windowHeight } = useWindowDimensions()
  const insets = useSafeAreaInsets()

  const triggerBottom = (triggerPosition?.pageY ?? 0) + (triggerPosition?.height ?? 0)
  const spaceBelow = Math.max(windowHeight - insets.bottom - triggerBottom - POPOVER_EDGE_GAP_PX, 0)
  const spaceAbove = Math.max((triggerPosition?.pageY ?? 0) - insets.top - POPOVER_EDGE_GAP_PX, 0)
  const flipUp = spaceAbove > spaceBelow
  const nativeSide: 'top' | 'bottom' = flipUp ? 'top' : 'bottom'
  const nativeMaxHeight = Math.floor(Math.max(spaceBelow, spaceAbove))

  const contentStyle = useMemo<ViewStyle>(
    () => ({
      ...(Platform.OS === 'web' ? { zIndex: 100 } : null),
      ...(Platform.OS !== 'web' && triggerPosition?.width != null
        ? { width: triggerPosition.width, maxHeight: nativeMaxHeight }
        : null),
    }),
    [triggerPosition?.width, nativeMaxHeight],
  )
  return (
    <SelectBase.Portal hostName={portalHost}>
      <FullWindowOverlay>
        <SelectBase.Overlay
          style={Platform.select({
            native: StyleSheet.flatten([StyleSheet.absoluteFill, ABOVE_DIALOG]),
          })}
        >
          <TextClassContext.Provider value="text-fg-primary">
            {/* Full-size, as in PopoverContent: without a full-size layer between the
                pressable overlay and the positioned options, Android leaves them out of
                the accessibility tree. */}
            <NativeOnlyAnimatedView
              className="z-[100]"
              style={StyleSheet.absoluteFill}
              entering={FadeIn}
              exiting={FadeOut}
            >
              <SelectBase.Content
                style={contentStyle}
                className={cn(
                  'relative z-[100] min-w-[8rem] rounded-md border border-border bg-bg-overlay',
                  // At least the trigger's width; past 24rem and the window's edges a row wraps.
                  Platform.select({
                    web: 'max-h-[var(--radix-select-content-available-height)] min-w-[max(8rem,var(--radix-select-trigger-width))] max-w-[min(24rem,var(--radix-select-content-available-width))] animate-fade-in overflow-y-auto overflow-x-hidden',
                    native: 'p-1',
                  }),
                  className,
                )}
                position={position}
                side={Platform.OS !== 'web' ? nativeSide : undefined}
                {...props}
              >
                <ScrollUpButton />
                <SelectBase.Viewport
                  className={cn(
                    'p-1',
                    position === 'popper' &&
                      cn(
                        'w-full',
                        Platform.select({ web: 'h-[var(--radix-select-trigger-height)]' }),
                      ),
                  )}
                >
                  {Platform.OS === 'web' ? (
                    children
                  ) : (
                    <ScrollView
                      keyboardShouldPersistTaps="handled"
                      className="flex-1"
                      contentContainerClassName="flex-grow"
                      nestedScrollEnabled
                    >
                      {children}
                    </ScrollView>
                  )}
                </SelectBase.Viewport>
                <ScrollDownButton />
              </SelectBase.Content>
            </NativeOnlyAnimatedView>
          </TextClassContext.Provider>
        </SelectBase.Overlay>
      </FullWindowOverlay>
    </SelectBase.Portal>
  )
}

function Content({
  label,
  ...props
}: ComponentProps<typeof SelectBase.Content> & {
  className?: string
  portalHost?: string
  label?: string
}) {
  const tier = useTier()
  const usesSheet = Platform.OS !== 'web' && tier === 'phone'
  if (usesSheet) {
    return (
      <PhoneSheetContent className={props.className} portalHost={props.portalHost} label={label}>
        {props.children}
      </PhoneSheetContent>
    )
  }
  return <PopoverContent {...props} />
}

function Label({ className, ...props }: ComponentProps<typeof SelectBase.Label>) {
  return (
    <SelectBase.Label
      className={cn('px-2 py-2 text-xs text-fg-muted sm:py-1.5', className)}
      {...props}
    />
  )
}

function Item({
  className,
  children,
  customContent,
  ...props
}: ComponentProps<typeof SelectBase.Item> & {
  children?: ReactNode
  customContent?: boolean
}) {
  const tier = useTier()
  const isPhone = Platform.OS !== 'web' && tier === 'phone'
  return (
    <SelectBase.Item
      className={cn(
        'group relative flex w-full flex-row items-center gap-2 rounded-sm border-b border-b-border py-row-y-md active:bg-bg-sunken',
        customContent ? 'px-row-x-md' : 'pl-row-x-md pr-10',
        isPhone ? 'min-h-control-lg first:border-t first:border-t-border' : 'last:border-b-0',
        customContent && 'data-[state=checked]:bg-bg-sunken',
        Platform.select({
          web: 'cursor-default outline-none hover:bg-bg-sunken focus:bg-bg-sunken data-[disabled]:pointer-events-none [&_svg]:pointer-events-none',
        }),
        props.disabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      {customContent ? null : (
        <>
          <View className="absolute right-3 flex size-5 items-center justify-center">
            <SelectBase.ItemIndicator>
              <Icon as={Check} size="md" className="shrink-0" />
            </SelectBase.ItemIndicator>
          </View>
          {/* min-w-0: a word longer than the list breaks instead of running out of it. */}
          <SelectBase.ItemText className="min-w-0 select-none text-base text-fg-primary" />
        </>
      )}
      {children as ReactNode}
    </SelectBase.Item>
  )
}

function Separator({ className, ...props }: ComponentProps<typeof SelectBase.Separator>) {
  return (
    <SelectBase.Separator
      className={cn(
        '-mx-1 my-1 h-px bg-border',
        Platform.select({ web: 'pointer-events-none' }),
        className,
      )}
      {...props}
    />
  )
}

function ScrollUpButton({ className, ...props }: ComponentProps<typeof SelectBase.ScrollUpButton>) {
  if (Platform.OS !== 'web') return null
  return (
    <SelectBase.ScrollUpButton
      className={cn('flex cursor-default items-center justify-center py-1', className)}
      {...props}
    >
      <Icon as={ChevronUpIcon} size="sm" />
    </SelectBase.ScrollUpButton>
  )
}

function ScrollDownButton({
  className,
  ...props
}: ComponentProps<typeof SelectBase.ScrollDownButton>) {
  if (Platform.OS !== 'web') return null
  return (
    <SelectBase.ScrollDownButton
      className={cn('flex cursor-default items-center justify-center py-1', className)}
      {...props}
    >
      <Icon as={ChevronDownIcon} size="sm" />
    </SelectBase.ScrollDownButton>
  )
}

export const SelectPrimitive = {
  Root,
  Group,
  Value,
  Trigger,
  Content,
  Label,
  Item,
  ItemText: SelectBase.ItemText,
  ItemIndicator: SelectBase.ItemIndicator,
  Separator,
  ScrollUpButton,
  ScrollDownButton,
  Viewport: SelectBase.Viewport,
  useRootContext: SelectBase.useRootContext,
}

export type SelectOption = {
  value: string
  label: string
  /** Drawn under the label by `radio` and `segment`; `dropdown` leaves it to `renderRow`. */
  description?: string
  group?: string
  disabled?: boolean
}

export type SelectMode = 'segment' | 'radio' | 'dropdown'

export type SelectProps = {
  options: SelectOption[]
  value: string | undefined
  onValueChange: (value: string) => void
  /**
   * Override the auto-derivation cascade: by default Select picks `'radio'` when any option has a
   * description, else `'segment'` for up to 3 options (2 on phone), else `'dropdown'`.
   */
  mode?: SelectMode
  placeholder?: string
  /**
   * Field label. On phone (when `mode` resolves to `'dropdown'`),
   * it's a visible title at the top of the bottom Sheet.
   *
   * Also the control's `aria-label` in every mode, which on `dropdown`
   * REPLACES the trigger's text content as the accessible name — the
   * selected option is then announced only from the open listbox, not
   * from the closed trigger. Deliberate: identity is unrecoverable
   * otherwise (`FormRow` labels are plain `Text`, with no association),
   * whereas the value is one open away.
   */
  label?: string
  disabled?: boolean
  /** Why it's disabled: a web tooltip over the control and its accessibility hint, every mode. */
  disabledReason?: string
  className?: string

  /**
   * Trigger height tier: `'xs'` (dense controls), `'sm'` (compact form), `'md'` (default form
   * row). `segment` honours `'xs'` alone and keeps the `md` floor at any other; ignored for
   * `radio`.
   */
  size?: TriggerSize

  /**
   * Custom row renderer for `dropdown` mode.
   */
  renderRow?: (args: { option: SelectOption; selected: boolean }) => ReactNode

  /**
   * Custom trigger content for `dropdown` mode. Supplying it hands the
   * caller the trigger's accessible name — `label` is not applied as
   * `aria-label` — so icon-only content must carry its own.
   */
  renderTrigger?: (args: {
    selected: SelectOption | undefined
    placeholder: string | undefined
  }) => ReactNode

  /** The dropdown trigger, for a caller that focuses it (a landing). Ignored in segment/radio. */
  triggerRef?: Ref<View>
}

export function resolveMode(
  options: SelectOption[],
  explicit: SelectMode | undefined,
  tier: ReturnType<typeof useTier>,
): SelectMode {
  if (explicit) return explicit
  if (options.some((o) => o.description)) return 'radio'
  const segmentMax = tier === 'phone' ? 2 : 3
  if (options.length <= segmentMax) return 'segment'
  return 'dropdown'
}

function groupOptions(options: SelectOption[]): {
  name: string | null
  options: SelectOption[]
}[] {
  const groups: { name: string | null; options: SelectOption[] }[] = []
  const byName = new Map<string | null, SelectOption[]>()
  for (const opt of options) {
    const key = opt.group ?? null
    let bucket = byName.get(key)
    if (!bucket) {
      bucket = []
      byName.set(key, bucket)
      groups.push({ name: key, options: bucket })
    }
    bucket.push(opt)
  }
  return groups
}

// The radio Root must stay controlled too: Radix reads `undefined` as uncontrolled and warns on
// each switch. NUL is no option value, and '' is the dropdown's placeholder.
const NO_RADIO_VALUE = '\u0000'

// At `xs` a segment sits in a toolbar's wrapping cluster, at its content's width: equal cells would
// wrap its longer label, and the form row's padding would lift it past the chips beside it. A cell
// that grows takes the whole bar on native, and pushes the toolbar's other controls off it.
const SEGMENT_CLASS = {
  form: { root: 'min-h-control-md', cell: 'flex-1 px-3 py-1.5', described: 'gap-0.5 py-2.5' },
  xs: { root: 'min-h-control-xs', cell: 'flex-initial px-3 py-1', described: '' },
} as const

function SegmentBranch({
  options,
  value,
  onValueChange,
  disabled,
  disabledReason,
  className,
  label,
  size,
}: SelectProps) {
  const dense = size === 'xs'
  const sizing = SEGMENT_CLASS[dense ? 'xs' : 'form']
  const isPhone = useTier() === 'phone'
  const chipSlop = useChipHitSlop()
  return (
    <RadioGroupBase.Root
      value={value ?? NO_RADIO_VALUE}
      onValueChange={onValueChange}
      disabled={disabled}
      aria-label={label}
      accessibilityHint={disabled ? disabledReason : undefined}
      // Its hidden overflow would cut the cells' slop off at its own edge.
      hitSlop={dense ? chipSlop : undefined}
      className={cn(
        // A floor, not a height: a label that wraps grows the row instead of clipping.
        sizing.root,
        'flex-row overflow-hidden rounded-md border border-border-strong bg-bg-base',
        className,
      )}
    >
      {options.map((opt, i) => {
        const selected = opt.value === value
        const optDisabled = disabled || opt.disabled
        return (
          <RadioGroupBase.Item
            key={opt.value}
            value={opt.value}
            disabled={optDisabled ?? undefined}
            // Past the group's 1 px border. The cells touch: slop between two would hand the edge of
            // one to the next.
            hitSlop={
              dense
                ? {
                    top: chipSlop.top + 1,
                    bottom: chipSlop.bottom + 1,
                    left: i === 0 ? chipSlop.left : 0,
                    right: i === options.length - 1 ? chipSlop.right : 0,
                  }
                : undefined
            }
            className={cn(
              'items-center justify-center',
              sizing.cell,
              opt.description && sizing.described,
              // Not on the group, where it would replace `min-h-control-md`: 48 px at comfortable.
              isPhone && !dense && PHONE_FLOOR,
              i > 0 && 'border-l border-l-border-strong',
              selected ? 'bg-accent' : 'active:bg-tint-press',
              Platform.select({
                web: cn(
                  !selected && 'hover:bg-tint-hover',
                  'focus-visible:ring-focus-ring/50 cursor-pointer outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed',
                ),
              }),
              optDisabled && 'opacity-50',
            )}
          >
            <Text
              size="sm"
              className={cn(
                'text-center',
                opt.description && 'font-medium',
                selected && 'text-accent-fg',
              )}
            >
              {opt.label}
            </Text>
            {opt.description ? (
              <Text
                size="xs"
                className={cn(
                  'text-center',
                  selected ? 'text-accent-fg opacity-80' : 'text-fg-muted',
                )}
              >
                {opt.description}
              </Text>
            ) : null}
          </RadioGroupBase.Item>
        )
      })}
    </RadioGroupBase.Root>
  )
}

function RadioBranch({
  options,
  value,
  onValueChange,
  disabled,
  disabledReason,
  className,
  label,
}: SelectProps) {
  const isPhone = useTier() === 'phone'
  return (
    <RadioGroupBase.Root
      value={value ?? NO_RADIO_VALUE}
      onValueChange={onValueChange}
      disabled={disabled}
      aria-label={label}
      accessibilityHint={disabled ? disabledReason : undefined}
      className={cn('flex-col gap-2', className)}
    >
      {options.map((opt) => {
        const selected = opt.value === value
        const optDisabled = disabled || opt.disabled
        return (
          <RadioGroupBase.Item
            key={opt.value}
            value={opt.value}
            disabled={optDisabled ?? undefined}
            className={cn(
              'flex-row gap-3 rounded-md border bg-bg-base px-row-x-md py-row-y-md',
              opt.description ? 'items-start' : 'items-center',
              isPhone && PHONE_FLOOR,
              selected ? 'border-accent' : 'border-border active:bg-tint-press',
              Platform.select({
                web: cn(
                  !selected && 'hover:bg-tint-hover',
                  'focus-visible:ring-focus-ring/50 cursor-pointer outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed',
                ),
              }),
              optDisabled && 'opacity-50',
            )}
          >
            <View
              className={cn(
                'size-4 items-center justify-center rounded-full border-2',
                // On the label's line, not the row's middle.
                opt.description && 'mt-0.5',
                selected ? 'border-accent bg-accent' : 'border-border-strong bg-bg-base',
              )}
            >
              <RadioGroupBase.Indicator className="size-1.5 rounded-full bg-accent-fg" />
            </View>
            <View className="flex-1">
              <Text size="sm" className="font-medium">
                {opt.label}
              </Text>
              {opt.description ? (
                <Text size="xs" variant="muted" className="mt-1">
                  {opt.description}
                </Text>
              ) : null}
            </View>
          </RadioGroupBase.Item>
        )
      })}
    </RadioGroupBase.Root>
  )
}

// The Root must stay controlled: `undefined` flips it uncontrolled, so it keeps its own pick
// (shown as the raw option value on web) and Radix warns. Radix renders '' as the placeholder.
const EMPTY_VALUE = { value: '', label: '' }

function DropdownBranch({
  options,
  value,
  onValueChange,
  disabled,
  disabledReason,
  placeholder,
  label,
  className,
  size,
  renderRow,
  renderTrigger,
  triggerRef,
}: SelectProps) {
  const selected = options.find((o) => o.value === value)
  return (
    <Root
      // Root is a box of its own round the trigger, so the line's width caps it here.
      className="max-w-full"
      value={selected ? { value: selected.value, label: selected.label } : EMPTY_VALUE}
      onValueChange={(opt) => {
        if (opt) onValueChange(opt.value)
      }}
      disabled={disabled}
    >
      {/* Only the default Value trigger needs the static fallback name — its
          content is just the current value, which mutates as the user picks.
          A caller-supplied renderTrigger has already composed its own
          (often richer) accessible content and owns that name. */}
      <Trigger
        // The trigger is a View on both platforms; the primitive's handle only adds open and close.
        ref={triggerRef as Ref<SelectBase.TriggerRef> | undefined}
        className={className}
        disabled={disabled}
        size={size}
        aria-label={renderTrigger != null ? undefined : label}
        accessibilityHint={disabled ? disabledReason : undefined}
      >
        {renderTrigger != null ? (
          renderTrigger({ selected, placeholder })
        ) : (
          <Value placeholder={placeholder} />
        )}
      </Trigger>
      <Content label={label}>
        {groupOptions(options).map((group) => (
          <Group key={group.name ?? '__ungrouped__'}>
            {group.name != null ? <Label>{group.name}</Label> : null}
            {group.options.map((opt) =>
              renderRow != null ? (
                <Item
                  key={opt.value}
                  value={opt.value}
                  label={opt.label}
                  disabled={opt.disabled}
                  customContent
                  // The native option names itself from `label` alone, which would hide a
                  // description the row shows; web names it from the row's content.
                  {...(Platform.OS !== 'web' && opt.description != null
                    ? { 'aria-label': `${opt.label}, ${opt.description}` }
                    : null)}
                >
                  {renderRow({ option: opt, selected: opt.value === value })}
                </Item>
              ) : (
                <Item key={opt.value} value={opt.value} label={opt.label} disabled={opt.disabled} />
              ),
            )}
          </Group>
        ))}
      </Content>
    </Root>
  )
}

export function Select(props: SelectProps) {
  const tier = useTier()
  const mode = resolveMode(props.options, props.mode, tier)
  const branchProps = { ...props, onValueChange: changesOnly(props.value, props.onValueChange) }
  return (
    <ReasonTooltip reason={props.disabled ? props.disabledReason : undefined}>
      {mode === 'segment' ? (
        <SegmentBranch {...branchProps} />
      ) : mode === 'radio' ? (
        <RadioBranch {...branchProps} />
      ) : (
        <DropdownBranch {...branchProps} />
      )}
    </ReasonTooltip>
  )
}
