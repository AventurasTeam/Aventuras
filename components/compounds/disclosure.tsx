import { ChevronDown, ChevronRight } from 'lucide-react-native'
import type { ReactElement, ReactNode } from 'react'
import { Pressable, View } from 'react-native'

import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { cn } from '@/lib/utils'

/** A bordered toggle row over a body that mounts only while open. */
export function Disclosure({
  label,
  summary,
  open,
  onToggle,
  isPhone,
  children,
}: {
  label: string
  /** One mono line beside the label, shown open or closed. */
  summary?: string
  open: boolean
  onToggle: () => void
  isPhone: boolean
  children: ReactNode
}): ReactElement {
  return (
    <View className="rounded-md border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={open}
        onPress={onToggle}
        className={cn(
          'flex-row items-center gap-2 px-3 py-2',
          isPhone ? 'min-h-touch' : 'min-h-control-md',
        )}
      >
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text size="sm" className="font-medium">
          {label}
        </Text>
        {summary !== undefined ? (
          <Text size="xs" variant="muted" numberOfLines={1} className="flex-1 font-mono">
            {summary}
          </Text>
        ) : null}
      </Pressable>
      {open ? <View className="gap-2 border-t border-border px-3 py-3">{children}</View> : null}
    </View>
  )
}
