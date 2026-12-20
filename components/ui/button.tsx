import { cva, type VariantProps } from 'class-variance-authority'
import { isValidElement, type ReactNode, type Ref } from 'react'
import { Platform, Pressable, type PressableProps, type View } from 'react-native'

import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Spinner } from '@/components/ui/spinner'
import { TextClassContext } from '@/components/ui/text'
import type { ThemeColorSlots } from '@/lib/themes'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  cn(
    'group shrink-0 flex-row items-center justify-center gap-2 rounded-md',
    Platform.select({
      web: 'outline-none transition-colors disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-focus-ring [&_svg]:pointer-events-none [&_svg]:shrink-0',
    }),
  ),
  {
    variants: {
      variant: {
        primary: cn(
          'bg-accent active:bg-accent-hover',
          Platform.select({ web: 'hover:bg-accent-hover' }),
        ),
        secondary: cn(
          'border border-border bg-bg-base active:bg-tint-press',
          Platform.select({ web: 'hover:border-border-strong' }),
        ),
        ghost: cn(
          'bg-transparent active:bg-tint-press',
          Platform.select({ web: 'hover:bg-tint-hover' }),
        ),
        destructive: cn(
          'bg-danger active:opacity-90',
          Platform.select({ web: 'hover:opacity-90' }),
        ),
      },
      size: {
        sm: cn(
          'h-control-sm gap-1.5 rounded-sm px-3',
          Platform.select({ web: 'has-[>svg]:px-2.5' }),
        ),
        md: cn('h-control-md px-4', Platform.select({ web: 'has-[>svg]:px-3' })),
        lg: cn('h-control-lg rounded-lg px-6', Platform.select({ web: 'has-[>svg]:px-4' })),
        icon: 'h-control-md w-control-md rounded-md',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

const buttonTextVariants = cva(
  cn('text-sm font-medium', Platform.select({ web: 'pointer-events-none transition-colors' })),
  {
    variants: {
      variant: {
        primary: 'text-accent-fg',
        secondary: 'text-fg-primary',
        ghost: 'text-fg-primary',
        destructive: 'text-danger-fg',
      },
      size: { sm: '', md: '', lg: 'text-base', icon: '' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive'

const SPINNER_SLOT_BY_VARIANT: Record<ButtonVariant, keyof ThemeColorSlots> = {
  primary: '--accent-fg',
  secondary: '--fg-primary',
  ghost: '--fg-primary',
  destructive: '--danger-fg',
}

type ButtonProps = Omit<PressableProps, 'children'> &
  VariantProps<typeof buttonVariants> & {
    loading?: boolean
    children?: ReactNode
    className?: string
    /** The pressable's element; the `unknown` is what triggers' slotted refs carry. */
    ref?: Ref<unknown>
    /** Explains a disabled action through accessibility hint and a web tooltip. */
    disabledReason?: string
  }

// The text a Button's children render, for a label Android can clear "busy" from.
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return ` ${textOf(node.props.children)} `
  return ''
}

function labelOf(children: ReactNode): string | undefined {
  const text = textOf(children).replace(/\s+/g, ' ').trim()
  return text === '' ? undefined : text
}

export function Button({
  className,
  variant,
  size,
  loading,
  disabled,
  disabledReason,
  children,
  ref,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading
  const spinnerSlot = SPINNER_SLOT_BY_VARIANT[(variant ?? 'primary') as ButtonVariant]
  // Android writes a content description only from a non-empty list, so an unlabelled Button
  // keeps announcing "busy" after it loads.
  const nativeLabel =
    Platform.OS === 'web' || props['aria-label'] != null ? undefined : labelOf(children)
  return (
    <ReasonTooltip reason={isDisabled ? disabledReason : undefined}>
      <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
        <Pressable
          ref={ref as Ref<View>}
          accessibilityRole="button"
          // Busy always set (native keeps a dropped key's last value); RN Web reads only aria-busy.
          accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
          aria-busy={loading ? true : undefined}
          accessibilityHint={isDisabled ? disabledReason : undefined}
          disabled={isDisabled ?? undefined}
          className={cn(isDisabled && 'opacity-50', buttonVariants({ variant, size }), className)}
          {...props}
          accessibilityLabel={props.accessibilityLabel ?? nativeLabel}
        >
          {loading ? <Spinner size="sm" colorSlot={spinnerSlot} /> : null}
          {children}
        </Pressable>
      </TextClassContext.Provider>
    </ReasonTooltip>
  )
}

export { buttonTextVariants, buttonVariants }
export type { ButtonProps }
