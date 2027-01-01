import { ChevronRight } from 'lucide-react-native'
import { useMemo, useRef, type ReactElement, type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

import { MasterDetailLayout } from '@/components/shells/master-detail-layout'
import { Icon } from '@/components/ui/icon'
import { KeyboardInsetColumn } from '@/components/ui/keyboard-inset-column'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { cn } from '@/lib/utils'

import {
  centredPaneOffset,
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from './settings-pane-scroll'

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
  /** Everything the panels read, resolved by the owning surface, which can see store readiness. */
  panelData: TPanelData
  /**
   * Called for EVERY tab, not just the active one: inactive panels stay mounted (hidden) to keep
   * what they hold beside their drafts, such as open rows or an override with no model picked yet.
   * Returns an element, not `ReactNode`: a missed `switch` case would return `undefined`
   * and compile.
   */
  renderPanel: (id: TId, data: TPanelData) => ReactElement
  /** Below the panel scroller in the detail pane, so phone's tab list never shows it. */
  saveBar?: ReactNode
}

export function SettingsShell<TId extends string, TPanelData>({
  groups,
  activeTab,
  onSelectTab,
  panelData,
  renderPanel,
  saveBar,
}: SettingsShellProps<TId, TPanelData>): ReactElement {
  const tabIds = groups.flatMap((group) => group.tabs.map((tab) => tab.id))
  const isPhone = useTier() === 'phone'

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
          <PaneScroller>{renderPanel(id, panelData)}</PaneScroller>
        </View>
      ))}
      {/* Outside the scroller — see docs/ui/patterns/save-sessions.md#visual. */}
      {saveBar}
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
    </KeyboardInsetColumn>
  )
}

/** A tab's scroller, with the handle a panel's landing scrolls a row into view through. */
function PaneScroller({ children }: { children: ReactNode }) {
  const scrollRef = useRef<ScrollView>(null)
  const offset = useRef(0)
  const paneScroll = useMemo<SettingsPaneScroll>(
    () => ({
      scrollIntoView: (view) => {
        if (Platform.OS === 'web') {
          ;(view as unknown as Element).scrollIntoView({ block: 'center', behavior: 'instant' })
          return
        }
        // Window coordinates hold every scroller's offset, a nested list's included.
        const pane = scrollRef.current?.getNativeScrollRef()
        if (pane == null) return
        pane.measureInWindow((_paneX, paneY, _paneWidth, paneHeight) => {
          view.measureInWindow((_x, y, _width, height) => {
            const target = centredPaneOffset(
              offset.current,
              { y: paneY, height: paneHeight },
              { y, height },
            )
            scrollRef.current?.scrollTo({ y: target, animated: false })
          })
        })
      },
    }),
    [],
  )
  const trackOffset = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y
  }
  return (
    <SettingsPaneScrollContext.Provider value={paneScroll}>
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerClassName="gap-4 p-4"
        keyboardShouldPersistTaps="handled"
        onScroll={Platform.OS === 'web' ? undefined : trackOffset}
        scrollEventThrottle={16}
      >
        {children}
      </ScrollView>
    </SettingsPaneScrollContext.Provider>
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
