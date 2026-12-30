import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { useId, type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { describedBy } from '@/components/ui/accessible-description'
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
  const summaryId = useId()
  return (
    <View className="rounded-md border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        // The name replaces the row's text. The summary can change under it, so it is the description.
        {...describedBy(summary !== undefined ? [summaryId] : [], summary ?? '')}
        aria-expanded={open}
        onPress={onToggle}
        className={cn(
          'flex-row items-center gap-2 px-3 py-2',
          isPhone ? 'min-h-touch' : 'min-h-control-md',
          // Inset, on the box's own corners: a scroller clips a ring outside its rows.
          Platform.select({
            web: cn(
              'rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
              open && 'rounded-b-none',
            ),
          }),
        )}
      >
        <Icon as={open ? ChevronDown : ChevronRight} size="sm" className="text-fg-muted" />
        <Text size="sm" className="font-medium">
          {label}
        </Text>
        {summary !== undefined ? (
          <Text
            nativeID={summaryId}
            size="xs"
            variant="muted"
            numberOfLines={1}
            className="flex-1 font-mono"
          >
            {summary}
          </Text>
        ) : null}
      </Pressable>
      {open ? <View className="gap-2 border-t border-border px-3 py-3">{children}</View> : null}
    </View>
  )
}
