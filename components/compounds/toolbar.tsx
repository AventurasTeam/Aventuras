import { Info, Search as SearchIcon } from 'lucide-react-native'
import { Children, isValidElement, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, View, type LayoutChangeEvent } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, type SelectOption } from '@/components/ui/select'
import { hasSlot } from '@/components/ui/slot-marker'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

// Container threshold for the desktop-vs-narrow layout switch.
const NARROW_THRESHOLD_PX = 1024

const SEARCH_SLOT = 'Toolbar.Search'
const CHIPS_SLOT = 'Toolbar.FilterChips'
const SORT_SLOT = 'Toolbar.Sort'

type ToolbarSearchProps = {
  value: string
  onChange: (value: string) => void
  /**
   * Short, truncation-safe placeholder (≤ ~25 chars per
   * `lists.md → Search bar scope`). Names 1-2 most obvious fields;
   * the full scope list lives in the trailing ⓘ help.
   */
  placeholder: string
  /**
   * Searchable field names. Surfaces in the ⓘ help-popover content
   * as the canonical list. Empty array hides the ⓘ trigger entirely
   * (useful when a surface intentionally doesn't advertise scope).
   */
  scope: readonly string[]
  disabled?: boolean
  disabledReason?: string
  className?: string
}

function ScopeHelpTrigger({ scope, disabled }: { scope: readonly string[]; disabled?: boolean }) {
  const fieldList = scope.join(' · ')

  return (
    <Popover ariaLabel={t('toolbar.searchScope')}>
      <PopoverTrigger asChild>
        <Pressable
          disabled={disabled}
          accessibilityRole="button"
          aria-label={t('toolbar.searchScope')}
          hitSlop={12}
          className={cn(
            'p-1',
            Platform.select({
              web: 'cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
            }),
            disabled && 'opacity-50',
          )}
        >
          <Icon as={Info} size="sm" className="text-fg-muted" />
        </Pressable>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <View className="gap-1">
          <Text size="sm" className="font-medium">
            {t('toolbar.searchScope')}
          </Text>
          <Text size="xs" variant="muted">
            {t('toolbar.searchScopeFields', { fields: fieldList })}
          </Text>
        </View>
      </PopoverContent>
    </Popover>
  )
}

function ToolbarSearch({
  value,
  onChange,
  placeholder,
  scope,
  disabled,
  disabledReason,
  className,
}: ToolbarSearchProps) {
  const showScopeHelp = scope.length > 0
  const input = (
    <Input
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      editable={!disabled}
      leading={<Icon as={SearchIcon} size="sm" className="text-fg-muted" />}
      trailing={showScopeHelp ? <ScopeHelpTrigger scope={scope} disabled={disabled} /> : null}
      className={cn('w-full', className)}
    />
  )

  if (disabled && disabledReason && Platform.OS === 'web') {
    return (
      <div title={disabledReason} className="w-full">
        {input}
      </div>
    )
  }
  return input
}

type ToolbarFilterChipsProps = {
  className?: string
  children: ReactNode
}

function ToolbarFilterChips({ className, children }: ToolbarFilterChipsProps) {
  return <View className={cn('flex-row flex-wrap items-center gap-2', className)}>{children}</View>
}

type ToolbarSortProps = {
  value: string
  onChange: (value: string) => void
  options: readonly SelectOption[]
  /** Optional prefix label rendered muted before the selected value. */
  label?: string
  disabled?: boolean
  className?: string
}

function ToolbarSort({ value, onChange, options, label, disabled, className }: ToolbarSortProps) {
  return (
    <Select
      mode="dropdown"
      options={options as SelectOption[]}
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      size="xs"
      className={className}
      // The `label` prop also drives the phone Sheet title — gives
      // the bottom-sheet a meaningful header when sorting on phone.
      label={label}
      renderTrigger={({ selected, placeholder }) => (
        <View className="min-w-0 shrink flex-row items-center gap-1">
          {label != null ? (
            <Text size="sm" variant="muted">
              {`${label}:`}
            </Text>
          ) : null}
          <View className="min-w-0 shrink">
            {/* Every option, unseen, holds the widest one's width, so a pick resizes neither the
                trigger nor the popover that takes its width. */}
            <View aria-hidden className="h-0 overflow-hidden">
              {options.map((option) => (
                <Text key={option.value} size="sm" numberOfLines={1}>
                  {`${option.label}${LABEL_SLACK}`}
                </Text>
              ))}
            </View>
            <Text size="sm" numberOfLines={1} className="text-fg-primary">
              {selected?.label ?? placeholder ?? ''}
            </Text>
          </View>
        </View>
      )}
    />
  )
}

type ToolbarProps = {
  className?: string
  children: ReactNode
  /**
   * Pins the narrow layout for a host that is narrow by construction. Unpinned, the first
   * frame guesses from the viewport tier and a narrow container remounts search and chips.
   */
  narrow?: boolean
}

function ToolbarRoot({ className, children, narrow }: ToolbarProps) {
  const initialTier = useTier()
  const [containerWidth, setContainerWidth] = useState<number | null>(null)
  const isNarrow =
    narrow ??
    (containerWidth != null ? containerWidth < NARROW_THRESHOLD_PX : initialTier !== 'desktop')
  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    // A covered screen is laid out 0 px wide: the last width stands.
    if (nativeEvent.layout.width > 0) setContainerWidth(nativeEvent.layout.width)
  }

  let searchSlot: ReactNode = null
  let chipsSlot: ReactElement<{ children?: ReactNode }> | null = null
  let sortSlot: ReactNode = null
  const others: ReactNode[] = []

  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return
    if (hasSlot(child, SEARCH_SLOT)) searchSlot = child
    else if (hasSlot(child, CHIPS_SLOT)) {
      chipsSlot = child as ReactElement<{ children?: ReactNode }>
    } else if (hasSlot(child, SORT_SLOT)) sortSlot = child
    else others.push(child)
  })

  return (
    <View className={cn('w-full', className)} onLayout={narrow == null ? onLayout : undefined}>
      {isNarrow ? (
        <View className="gap-2">
          {searchSlot}
          {(chipsSlot != null || sortSlot != null) && (
            <View className="flex-row flex-wrap items-center gap-2">
              {(chipsSlot as ReactElement<{ children?: ReactNode }> | null)?.props.children ?? null}
              {sortSlot}
            </View>
          )}
          {others}
        </View>
      ) : (
        <View className="flex-row items-center gap-3">
          <View className="min-w-0 flex-1">{searchSlot}</View>
          {chipsSlot}
          {sortSlot}
          {others}
        </View>
      )}
    </View>
  )
}

ToolbarSearch.slot = SEARCH_SLOT
ToolbarFilterChips.slot = CHIPS_SLOT
ToolbarSort.slot = SORT_SLOT

const Toolbar = Object.assign(ToolbarRoot, {
  Search: ToolbarSearch,
  FilterChips: ToolbarFilterChips,
  Sort: ToolbarSort,
})

export { Toolbar }
export type { ToolbarFilterChipsProps, ToolbarSearchProps, ToolbarSortProps }
