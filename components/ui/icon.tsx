import type { LucideIcon, LucideProps } from 'lucide-react-native'
import { cssInterop } from 'nativewind'
import { useContext } from 'react'

import { TextClassContext } from '@/components/ui/text'
import { cn } from '@/lib/utils'

const ICON_SIZE_PX = {
  sm: 16,
  md: 20,
  lg: 24,
} as const

type IconSizeVariant = keyof typeof ICON_SIZE_PX

type IconProps = Omit<LucideProps, 'size'> & {
  /**
   * The Lucide icon component to render. Pass the imported component
   * itself, not a string name: `<Icon as={Settings} />`.
   */
  as: LucideIcon
  /**
   * Sizing token: `'sm'` (16 px, inline with body text), `'md'` (20 px,
   * default chrome), `'lg'` (24 px, emphasis chrome). Numeric override
   * accepted.
   */
  size?: IconSizeVariant | number
}

const wired = new WeakSet<LucideIcon>()
function ensureWired(IconComponent: LucideIcon) {
  if (wired.has(IconComponent)) return
  cssInterop(IconComponent, {
    className: {
      target: 'style',
      nativeStyleToProp: {
        color: true,
        opacity: true,
        fill: true,
      },
    },
  })
  wired.add(IconComponent)
}

export function Icon({
  as: IconComponent,
  size = 'md',
  strokeWidth = 2,
  className,
  ...props
}: IconProps) {
  ensureWired(IconComponent)
  const textClass = useContext(TextClassContext)
  const resolvedSize = typeof size === 'number' ? size : ICON_SIZE_PX[size]
  return (
    <IconComponent
      size={resolvedSize}
      strokeWidth={strokeWidth}
      // Web lets a flex row squeeze an svg; native draws it at its size.
      className={cn('text-fg-primary web:shrink-0', textClass, className)}
      {...props}
    />
  )
}

export { ICON_SIZE_PX }
export type { IconProps, IconSizeVariant }
