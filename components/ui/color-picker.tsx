import * as PopoverPrimitive from '@rn-primitives/popover'
import { Check } from 'lucide-react-native'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react'
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native'
import LibColorPicker, { HueSlider, Panel1 } from 'reanimated-color-picker'

import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Icon } from '@/components/ui/icon'
import { webSubmitOnEnter } from '@/components/ui/ime'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { swallowKeyRepeats } from '@/components/ui/swallow-key-repeats'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import { useDensity, type DensityValue } from '@/lib/density'
import { hexBytes, normalizeHexColor } from '@/lib/hex-color'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type ColorValue = string

/** A curated swatch: `label` is its accessible name and web tooltip, so hue isn't the only cue. */
type ColorSwatch = { color: ColorValue; label: string }

type ColorPickerProps = {
  swatches: readonly ColorSwatch[]
  value: ColorValue | null
  onChange: (next: ColorValue | null) => void
  fallbackColor: ColorValue
  fallbackLabel: string
  allowCustom?: boolean
  customWarning?: (hex: ColorValue) => ReactNode | null
  disabled?: boolean
  disabledReason?: string
  className?: string
  testID?: string
}

const DEFAULT_CUSTOM_HEX = '#3b82f6'

function eqColor(a: string | null, b: string | null): boolean {
  if (a == null || b == null) return a === b
  return a.toLowerCase() === b.toLowerCase()
}

// Dynamic per-swatch fill; pulled out so the style isn't an inline literal in JSX.
function fillStyle(color: string): ViewStyle {
  return { backgroundColor: color }
}

// YIQ contrast heuristic — converts the swatch background to perceived
// brightness and decides whether the overlaid Check should be dark or light.
function isLightColor(color: string): boolean {
  const hex = normalizeHexColor(color)
  if (hex === null) return false
  const [r, g, b] = hexBytes(hex)
  return (r * 299 + g * 587 + b * 114) / 1000 >= 128
}

// Slightly transparent so the Check reads as an overlay rather than a hard
// shape — keeps the swatch color legible while still clearly marking selection.
const CHECK_OVERLAY_OPACITY = 0.85

const SWATCH_SIZE_CLASSES: Record<DensityValue, string> = {
  compact: 'h-6 w-6',
  regular: 'h-7 w-7',
  comfortable: 'h-8 w-8',
}

const CHECK_ICON_PX: Record<DensityValue, number> = {
  compact: 12,
  regular: 14,
  comfortable: 16,
}

const STATIC_STYLES = StyleSheet.create({
  pickerWrapper: { width: '100%' },
  panel: { height: 160, borderRadius: 8 },
  hueSlider: { marginTop: 12 },
})

type SwatchKind = 'none' | 'curated' | 'custom-empty' | 'custom-filled'

type SwatchButtonProps = Omit<ComponentProps<typeof Pressable>, 'onPress' | 'aria-label'> & {
  color?: ColorValue
  selected: boolean
  kind: SwatchKind
  ariaLabel: string
  onPress?: () => void
}

function SwatchButton({
  color,
  selected,
  kind,
  ariaLabel,
  onPress,
  disabled,
  ...slotProps
}: SwatchButtonProps) {
  const { resolved: density } = useDensity()
  const ringClass = selected ? 'border-border-strong' : 'border-border'
  const dashed = kind === 'none' ? 'border-dashed' : ''
  const isEmpty = kind === 'custom-empty'
  const showCheck = selected && !isEmpty && color != null
  const checkStyle = {
    color: color != null && isLightColor(color) ? '#000000' : '#ffffff',
    opacity: CHECK_OVERLAY_OPACITY,
  }

  return (
    <Pressable
      role="button"
      aria-pressed={selected}
      aria-label={ariaLabel}
      onPress={onPress}
      disabled={disabled}
      style={isEmpty || !color ? undefined : fillStyle(color)}
      className={cn(
        'items-center justify-center rounded-full border-2',
        SWATCH_SIZE_CLASSES[density],
        ringClass,
        dashed,
      )}
      {...slotProps}
    >
      {isEmpty ? <Text size="sm">+</Text> : null}
      {showCheck ? <Icon as={Check} size={CHECK_ICON_PX[density]} style={checkStyle} /> : null}
    </Pressable>
  )
}

type CustomEditorProps = {
  initial: ColorValue
  customWarning?: (hex: ColorValue) => ReactNode | null
  renderActions: (hex: ColorValue, valid: boolean) => ReactNode
  /** Enter in the hex field over a valid color: closes the editor and applies it, as Apply does. */
  onEnter: (hex: ColorValue) => void
  disabled: boolean
  disabledReason?: string
  copy: CustomColorCopy
}

type CustomColorCopy = {
  title: string
  hexLabel: string
  invalidHex: string
  pickLabel: string
  valueLabel: (hex: ColorValue) => string
  cancel: string
  apply: string
}

function CustomEditor({
  initial,
  customWarning,
  renderActions,
  onEnter,
  disabled,
  disabledReason,
  copy,
}: CustomEditorProps) {
  const [localHex, setLocalHex] = useState<ColorValue>(initial.toLowerCase())
  const [hexInput, setHexInput] = useState<string>(initial.toLowerCase())

  useEffect(() => {
    const normalized = normalizeHexColor(hexInput)
    if (normalized && normalized !== localHex) {
      setLocalHex(normalized)
    }
  }, [hexInput, localHex])

  const inputValid = normalizeHexColor(hexInput) !== null
  const warning = customWarning?.(localHex) ?? null
  const previewStyle = inputValid ? fillStyle(localHex) : undefined
  const submit = () => {
    const hex = normalizeHexColor(hexInput)
    if (disabled || hex === null) return
    // Focus goes back to the chip, which a held Enter would press again.
    swallowKeyRepeats('Enter')
    onEnter(hex)
  }

  return (
    <View className="flex-col gap-3">
      <Heading level={4}>{copy.title}</Heading>
      {/* The editor is portaled out of ColorPicker's wrapper, so it never
          inherits the outer disabled dimming — it has to carry its own. */}
      <View
        style={disabled ? POINTER_EVENTS_NONE : undefined}
        className={cn(disabled && 'opacity-50')}
      >
        <LibColorPicker
          value={localHex}
          onChangeJS={({ hex }) => {
            setLocalHex(hex.toLowerCase())
            setHexInput(hex.toLowerCase())
          }}
          style={STATIC_STYLES.pickerWrapper}
        >
          <Panel1 style={STATIC_STYLES.panel} />
          <HueSlider style={STATIC_STYLES.hueSlider} thumbShape="circle" />
        </LibColorPicker>
      </View>
      <View className="flex-row items-center gap-2">
        <View
          aria-hidden
          className="h-7 w-7 rounded-full border border-border"
          style={previewStyle}
        />
        <Input
          value={hexInput}
          onChangeText={setHexInput}
          onSubmitEditing={submit}
          onKeyPress={(event) => webSubmitOnEnter(event, submit)}
          submitBehavior="submit"
          placeholder={DEFAULT_CUSTOM_HEX}
          autoCapitalize="none"
          autoCorrect={false}
          aria-invalid={!inputValid}
          aria-label={copy.hexLabel}
          editable={!disabled}
          accessibilityHint={disabled ? disabledReason : undefined}
          className="flex-1"
        />
      </View>
      {!inputValid ? (
        <Text size="xs" className="text-danger">
          {copy.invalidHex}
        </Text>
      ) : null}
      {warning != null ? <View>{warning}</View> : null}
      {renderActions(localHex, inputValid)}
    </View>
  )
}

type CustomChipProps = {
  customHex: ColorValue | null
  customWarning?: (hex: ColorValue) => ReactNode | null
  onCommit: (hex: ColorValue) => void
  copy: CustomColorCopy
  disabled?: boolean
  disabledReason?: string
}

function CustomPopoverApplyAction({
  disabled,
  disabledReason,
  valid,
  onPress,
  copy,
}: {
  disabled: boolean
  disabledReason?: string
  valid: boolean
  onPress: () => void
  copy: string
}) {
  return (
    <ReasonTooltip reason={disabled ? disabledReason : undefined}>
      <PopoverPrimitive.Close asChild>
        <Button
          disabled={disabled || !valid}
          accessibilityHint={disabled ? disabledReason : undefined}
          onPress={onPress}
        >
          <Text>{copy}</Text>
        </Button>
      </PopoverPrimitive.Close>
    </ReasonTooltip>
  )
}

/** Each tier's chip holds its own open state, so the editor closes as the width changes tier. */
function CustomChip(props: CustomChipProps): ReactElement {
  return useTier() === 'phone' ? <CustomSheetChip {...props} /> : <CustomPopoverChip {...props} />
}

/** The chip itself; under a popover's trigger the slot's ref and press handler land here. */
function CustomSwatch({
  customHex,
  copy,
  disabled,
  disabledReason,
  ...slotProps
}: Pick<CustomChipProps, 'customHex' | 'copy' | 'disabled' | 'disabledReason'> & {
  onPress?: () => void
}) {
  const filled = customHex != null
  return (
    <SwatchButton
      color={filled ? customHex : undefined}
      selected={filled}
      kind={filled ? 'custom-filled' : 'custom-empty'}
      ariaLabel={filled ? copy.valueLabel(customHex) : copy.pickLabel}
      disabled={disabled}
      accessibilityHint={disabled ? disabledReason : undefined}
      {...slotProps}
    />
  )
}

function CustomSheetChip({
  customHex,
  customWarning,
  onCommit,
  copy,
  disabled,
  disabledReason,
}: CustomChipProps) {
  const [open, setOpen] = useState(false)
  const apply = (hex: ColorValue) => {
    setOpen(false)
    onCommit(hex)
  }

  return (
    <>
      <CustomSwatch
        customHex={customHex}
        copy={copy}
        disabled={disabled}
        disabledReason={disabledReason}
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onOpenChange={setOpen} ariaLabel={copy.title}>
        <SheetContent anchor="bottom" size="auto">
          <CustomEditor
            initial={customHex ?? DEFAULT_CUSTOM_HEX}
            customWarning={customWarning}
            disabled={disabled === true}
            disabledReason={disabledReason}
            copy={copy}
            onEnter={apply}
            renderActions={(hex, valid) => (
              <View className="flex-row justify-end gap-2">
                <Button variant="ghost" onPress={() => setOpen(false)}>
                  <Text>{copy.cancel}</Text>
                </Button>
                <Button
                  disabled={disabled || !valid}
                  disabledReason={disabled ? disabledReason : undefined}
                  onPress={() => apply(hex)}
                >
                  <Text>{copy.apply}</Text>
                </Button>
              </View>
            )}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}

function CustomPopoverChip({
  customHex,
  customWarning,
  onCommit,
  copy,
  disabled,
  disabledReason,
}: CustomChipProps) {
  const trigger = useRef<PopoverPrimitive.TriggerRef>(null)

  return (
    <Popover ariaLabel={copy.title}>
      <PopoverTrigger ref={trigger} asChild>
        <CustomSwatch
          customHex={customHex}
          copy={copy}
          disabled={disabled}
          disabledReason={disabledReason}
        />
      </PopoverTrigger>
      <PopoverContent className="w-72">
        <CustomEditor
          initial={customHex ?? DEFAULT_CUSTOM_HEX}
          customWarning={customWarning}
          disabled={disabled === true}
          disabledReason={disabledReason}
          copy={copy}
          onEnter={(hex) => {
            trigger.current?.close()
            onCommit(hex)
          }}
          renderActions={(hex, valid) => (
            <View className="flex-row justify-end gap-2">
              <PopoverPrimitive.Close asChild>
                <Button variant="ghost">
                  <Text>{copy.cancel}</Text>
                </Button>
              </PopoverPrimitive.Close>
              <CustomPopoverApplyAction
                disabled={disabled === true}
                disabledReason={disabledReason}
                valid={valid}
                onPress={() => onCommit(hex)}
                copy={copy.apply}
              />
            </View>
          )}
        />
      </PopoverContent>
    </Popover>
  )
}

function ColorPicker({
  swatches,
  value,
  onChange,
  fallbackColor,
  fallbackLabel,
  allowCustom = false,
  customWarning,
  disabled,
  disabledReason,
  className,
  testID,
}: ColorPickerProps) {
  const customCopy: CustomColorCopy = {
    title: t('colorPicker.customColor'),
    hexLabel: t('colorPicker.hexColor'),
    invalidHex: t('colorPicker.invalidHex', { example: DEFAULT_CUSTOM_HEX }),
    pickLabel: t('colorPicker.pickCustomColor'),
    valueLabel: (hex) => t('colorPicker.customColorValue', { hex }),
    cancel: t('cancel'),
    apply: t('colorPicker.apply'),
  }

  const valueIsCurated = useMemo(
    () => value != null && swatches.some((s) => eqColor(s.color, value)),
    [swatches, value],
  )
  const customHex = value != null && !valueIsCurated ? value : null

  return (
    <View
      className={cn('flex-row flex-wrap items-center gap-2', disabled && 'opacity-50', className)}
      style={disabled ? POINTER_EVENTS_NONE : undefined}
      testID={testID}
    >
      <ReasonTooltip reason={fallbackLabel}>
        <SwatchButton
          color={fallbackColor}
          selected={value === null}
          kind="none"
          ariaLabel={fallbackLabel}
          onPress={() => onChange(null)}
          disabled={disabled}
          accessibilityHint={disabled ? disabledReason : undefined}
        />
      </ReasonTooltip>
      {swatches.map((swatch) => (
        <ReasonTooltip key={swatch.color} reason={swatch.label}>
          <SwatchButton
            color={swatch.color}
            selected={eqColor(value, swatch.color)}
            kind="curated"
            ariaLabel={swatch.label}
            onPress={() => onChange(swatch.color)}
            disabled={disabled}
            accessibilityHint={disabled ? disabledReason : undefined}
          />
        </ReasonTooltip>
      ))}
      {allowCustom ? (
        <CustomChip
          customHex={customHex}
          customWarning={customWarning}
          onCommit={(hex) => onChange(hex)}
          copy={customCopy}
          disabled={disabled}
          disabledReason={disabledReason}
        />
      ) : null}
    </View>
  )
}

export { ColorPicker }
export type { ColorPickerProps, ColorSwatch, ColorValue }
