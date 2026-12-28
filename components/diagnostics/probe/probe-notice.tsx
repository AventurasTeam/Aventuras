import { AlertCircle, AlertTriangle, type LucideIcon } from 'lucide-react-native'
import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Icon } from '@/components/ui/icon'
import { Text, TextClassContext } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { cn } from '@/lib/utils'

type NoticeTone = { edge: string; fill: string; glyph: LucideIcon; glyphClass: string }

// Each tone has a shape of its own: the two tints differ by colour alone.
const TONE = {
  warning: {
    edge: 'border-warning',
    fill: 'bg-warning',
    glyph: AlertTriangle,
    glyphClass: 'text-warning',
  },
  danger: {
    edge: 'border-danger',
    fill: 'bg-danger',
    glyph: AlertCircle,
    glyphClass: 'text-danger',
  },
} as const satisfies Record<'warning' | 'danger', NoticeTone>

/**
 * A tinted block with no button of its own. It goes on the base or the raised surface: over the
 * sunken one its text falls under 4.5:1 in one theme.
 */
export function ProbeNotice({
  tone,
  children,
}: {
  tone: 'warning' | 'danger'
  /** One string, or elements: text in pieces would stand bare in a `View`, which native doesn't draw. */
  children: string | ReactElement | readonly ReactElement[]
}): ReactElement {
  const { edge, fill, glyph, glyphClass } = TONE[tone]
  return (
    <View
      className={cn(
        'relative flex-row items-start gap-2 overflow-hidden rounded-md border px-3 py-2',
        edge,
      )}
    >
      <View
        aria-hidden
        style={POINTER_EVENTS_NONE}
        className={cn('absolute inset-0 opacity-[.12]', fill)}
      />
      <Icon as={glyph} aria-hidden size="sm" className={cn('mt-0.5', glyphClass)} />
      <TextClassContext.Provider value="text-sm text-fg-primary">
        <View className="min-w-0 flex-1 gap-1">
          {typeof children === 'string' ? <Text>{children}</Text> : children}
        </View>
      </TextClassContext.Provider>
    </View>
  )
}
