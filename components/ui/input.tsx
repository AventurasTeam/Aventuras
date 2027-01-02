import {
  createContext,
  useContext,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react'
import { Platform, TextInput, View } from 'react-native'

import { cn } from '@/lib/utils'

import { useControlledTextSync } from './controlled-text-sync'
import { mergeRefs } from './merge-refs'
import { useClaimOverlayFieldFocus } from './overlay-field-claim'

// Lets a surrounding container (Sheet's gorhom-backed BottomSheetContent in particular)
// swap the underlying TextInput implementation without changing the consumer call site.
// Defaults to RN's TextInput; gorhom replaces with BottomSheetTextInput so its sheet
// keyboard-tracking system sees the focused field.
type InputComponent = ComponentType<ComponentProps<typeof TextInput> & { ref?: Ref<TextInput> }>
const InputComponentContext = createContext<InputComponent>(TextInput)

type InputSize = 'sm' | 'md' | 'lg'

const SIZE_HEIGHT: Record<InputSize, string> = {
  sm: 'h-control-sm',
  md: 'h-control-md',
  lg: 'h-control-lg',
}

const fieldSurfaceClasses = 'rounded-md border border-border bg-bg-base'

const webTransitionClasses = 'transition-[color,box-shadow] outline-none'

const textInputClasses = cn(
  'text-sm text-fg-primary',
  Platform.select({
    web: cn('placeholder:text-fg-muted outline-none'),
    native: 'placeholder:text-fg-muted',
  }),
)

function focusedClasses(invalid: boolean): string {
  return Platform.select({
    web: invalid
      ? 'border-danger ring-danger/20 ring-[3px]'
      : 'border-accent ring-focus-ring/50 ring-[3px]',
    default: invalid ? 'border-danger' : 'border-accent',
  })!
}

function invalidClasses(): string {
  return 'border-danger'
}

function disabledClasses(): string {
  return cn(
    'opacity-50',
    Platform.select({
      web: 'cursor-not-allowed select-none',
    }),
  )
}

type InputProps = ComponentProps<typeof TextInput> & {
  ref?: Ref<TextInput>
  size?: InputSize
  leading?: ReactNode
  trailing?: ReactNode
  className?: string
  /**
   * Drives the error-state border + ring. Read JS-side and applied
   * as `border-danger` rather than via the CSS `aria-invalid:`
   * Tailwind variant — RN-Web's TextInput doesn't reliably forward
   * arbitrary aria-\* attributes to the rendered DOM.
   */
  'aria-invalid'?: boolean | 'true' | 'false'
}

export function Input({
  ref,
  className,
  size = 'md',
  leading,
  trailing,
  editable,
  onFocus,
  onBlur,
  value,
  defaultValue,
  onChange,
  onSubmitEditing,
  ...props
}: InputProps) {
  const { hostRef, fieldProps } = useControlledTextSync({
    value,
    defaultValue,
    onChange,
    onSubmitEditing,
    onKeyPress: props.onKeyPress,
  })
  const fieldRef = mergeRefs(hostRef, ref)
  useClaimOverlayFieldFocus(props.autoFocus)
  const hasAdornment = leading != null || trailing != null
  const isDisabled = editable === false
  const ariaInvalidProp = props['aria-invalid']
  const isInvalid = ariaInvalidProp === true || ariaInvalidProp === 'true'

  const [focused, setFocused] = useState(false)
  const handleFocus: ComponentProps<typeof TextInput>['onFocus'] = (event) => {
    setFocused(true)
    onFocus?.(event)
  }
  const handleBlur: ComponentProps<typeof TextInput>['onBlur'] = (event) => {
    setFocused(false)
    onBlur?.(event)
  }

  const stateClasses = cn(
    isInvalid && invalidClasses(),
    focused && focusedClasses(isInvalid),
    isDisabled && disabledClasses(),
  )

  const TextInputComponent = useContext(InputComponentContext)

  if (!hasAdornment) {
    return (
      <TextInputComponent
        ref={fieldRef}
        editable={editable}
        onFocus={handleFocus}
        onBlur={handleBlur}
        className={cn(
          fieldSurfaceClasses,
          SIZE_HEIGHT[size],
          'w-full px-3 py-0',
          textInputClasses,
          Platform.select({ web: webTransitionClasses }),
          stateClasses,
          className,
        )}
        {...props}
        {...fieldProps}
      />
    )
  }

  return (
    <View
      className={cn(
        fieldSurfaceClasses,
        'flex-row items-center',
        SIZE_HEIGHT[size],
        Platform.select({ web: webTransitionClasses }),
        stateClasses,
        className,
      )}
    >
      {leading != null ? <View className="pl-3 pr-2">{leading}</View> : null}
      <TextInputComponent
        ref={fieldRef}
        editable={editable}
        onFocus={handleFocus}
        onBlur={handleBlur}
        className={cn(
          textInputClasses,
          // Without it a web input keeps the browser's width and pushes `trailing` out of the
          // field.
          'h-full min-w-0 flex-1 py-0',
          leading == null && 'pl-3',
          trailing == null && 'pr-3',
        )}
        {...props}
        {...fieldProps}
      />
      {trailing != null ? <View className="pl-2 pr-2">{trailing}</View> : null}
    </View>
  )
}

export { InputComponentContext }
export type { InputComponent, InputProps }
