import { ChevronRight } from 'lucide-react-native'
import { type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'

import { MasterDetailLayout } from '@/components/shells/master-detail-layout'
import { Icon } from '@/components/ui/icon'
import { KeyboardInsetColumn } from '@/components/ui/keyboard-inset-column'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

const SETTINGS_RAIL_WIDTH = 240

type RailTab<TId extends string> = {
  id: TId
  label: string
  /** A current-value hint under the label on the phone tab list (`Appearance → <theme name>`). */
  secondary?: string
}
type RailGroup<TId extends string> = {
  id: string
  header: string
  tabs: readonly RailTab<TId>[]
}

type SettingsShellProps<TId extends string, TPanelData> = {
  groups: readonly RailGroup<TId>[]
  activeTab: TId | null
  onSelectTab: (id: TId) => void
  /**
   * Everything the panels read, resolved once by the owner. Threaded
   * through so a panel takes its data from the surface that owns the
   * screen rather than reaching into a store whose readiness it can't
   * see.
   */
  panelData: TPanelData
  /**
   * Renders one tab's panel. Called for EVERY tab in `groups`, not
   * just the active one — every panel stays mounted and inactive
   * ones are hidden, so a section's draft survives a tab switch.
   * Unmounting would unpublish the section's dirty fields and
   * silently discard its edits, which the save session forbids.
   *
   * Returns an element, not a `ReactNode`: a `switch` over the tab union that
   * misses a case would otherwise return `undefined` and compile.
   */
  renderPanel: (id: TId, data: TPanelData) => ReactElement
  /** Below the panel scroller in the detail pane, on every tier unless `barBelowPanes`. */
  saveBar?: ReactNode
  /**
   * Phone shows the bar below both panes, for a session that can be dirty on the tab list because
   * its collapse to the list isn't guarded: Story Settings alone, until its per-tab saves (M7c).
   */
  barBelowPanes?: boolean
}

export function SettingsShell<TId extends string, TPanelData>({
  groups,
  activeTab,
  onSelectTab,
  panelData,
  renderPanel,
  saveBar,
  barBelowPanes = false,
}: SettingsShellProps<TId, TPanelData>): ReactElement {
  const tabIds = groups.flatMap((group) => group.tabs.map((tab) => tab.id))
  const isPhone = useTier() === 'phone'
  // Phone shows one pane at a time: a bar in the detail pane is hidden with it on the tab list.
  const barBelow = isPhone && barBelowPanes

  const rail = (
    <ScrollView
      accessibilityRole="tablist"
      className="flex-1"
      contentContainerClassName={isPhone ? 'gap-6 p-3' : 'gap-3 p-3'}
      // Without this the first tap after typing is eaten closing the keyboard,
      // so every knob reads as dead until it is tapped twice.
      keyboardShouldPersistTaps="handled"
    >
      {groups.map((group) => (
        <View key={group.id} className="gap-1">
          <Text
            size="xs"
            variant={isPhone ? 'secondary' : 'muted'}
            className={cn('px-row-x-md', isPhone ? 'pb-1' : 'uppercase')}
          >
            {group.header}
          </Text>
          {group.tabs.map((tab) => (
            <RailRow
              key={tab.id}
              tab={tab}
              selected={tab.id === activeTab}
              isPhone={isPhone}
              onPress={() => onSelectTab(tab.id)}
            />
          ))}
        </View>
      ))}
    </ScrollView>
  )

  const detailPane = (
    <View testID="settings-detail-pane" className="min-h-0 flex-1">
      {tabIds.map((id) => (
        <View key={id} className={cn('min-h-0 flex-1', id !== activeTab && 'hidden')}>
          <ScrollView
            className="flex-1"
            contentContainerClassName="gap-4 p-4"
            keyboardShouldPersistTaps="handled"
          >
            {renderPanel(id, panelData)}
          </ScrollView>
        </View>
      ))}
      {/* Outside the scroller — see docs/ui/patterns/save-sessions.md#visual. */}
      {barBelow ? null : saveBar}
    </View>
  )

  return (
    // A bar at the window's bottom edge would sit under an open keyboard; the inset column
    // compresses the panes instead. No-op on web.
    <KeyboardInsetColumn className="min-h-0">
      <MasterDetailLayout
        isRowSelected={activeTab != null}
        listPaneWidth={SETTINGS_RAIL_WIDTH}
        listPane={rail}
        detailPane={detailPane}
      />
      {barBelow ? saveBar : null}
    </KeyboardInsetColumn>
  )
}

function RailRow<TId extends string>({
  tab,
  selected,
  isPhone,
  onPress,
}: {
  tab: RailTab<TId>
  selected: boolean
  isPhone: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      // RN-Web doesn't map accessibilityState.selected to
      // aria-selected, so AT reports every tab unselected without it.
      aria-selected={selected}
      onPress={onPress}
      className={
        isPhone
          ? cn(
              // touch.md: the phone tap floor holds whatever the density.
              'min-h-touch flex-row items-center gap-3 rounded-md px-row-x-md py-row-y-sm active:bg-tint-press',
              Platform.select({ web: 'hover:bg-tint-hover' }),
            )
          : cn(
              'rounded-md px-row-x-md py-row-y-md',
              selected ? 'bg-tint-press' : Platform.select({ web: 'hover:bg-tint-hover' }),
            )
      }
    >
      {isPhone ? (
        <>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text size="base" className="font-medium text-fg-primary">
              {tab.label}
            </Text>
            {tab.secondary != null ? (
              <Text size="sm" variant="muted">
                {tab.secondary}
              </Text>
            ) : null}
          </View>
          <Icon as={ChevronRight} aria-hidden size="sm" className="text-fg-muted" />
        </>
      ) : (
        <Text className={selected ? 'font-medium text-fg-primary' : 'text-fg-secondary'}>
          {tab.label}
        </Text>
      )}
    </Pressable>
  )
}

export { SETTINGS_RAIL_WIDTH }
export type { RailGroup, RailTab, SettingsShellProps }
