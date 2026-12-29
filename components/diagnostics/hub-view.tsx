import { useEffect, useId, useRef, type ReactElement, type ReactNode } from 'react'
import { Platform, View } from 'react-native'

import { settingsTabHref } from '@/components/app-settings/settings-links'
import { ScreenShell } from '@/components/shells/screen-shell'
import { EmptyState } from '@/components/ui/empty-state'
import { useReclaimLostFocus } from '@/components/ui/focus-hand-off'
import { KeyboardInsetColumn } from '@/components/ui/keyboard-inset-column'
import { Text } from '@/components/ui/text'
import type { AboveStoryHref } from '@/hooks/use-above-story-navigate'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, type HubTabId, type PendingArrival } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { FilterEmptyState } from './filter-empty-state'
import { hubTabElementId, HubTabStrip } from './hub-tab-strip'
import { HubSelectorStrip, useHasPickableStory } from './selector-strip'
import { activeTabOf, pushedBackOf, type HubTabEntry } from './tabs'
import { useHeldArrival } from './use-held-arrival'

type PushedBack = NonNullable<HubTabEntry['back']>

export type HubViewProps = {
  entries: readonly HubTabEntry[]
  /** The gate's `effectiveEnabled`; false shows the master-off state. */
  enabled: boolean
  onLeave: () => void
  /** The master-off link, given `settingsTabHref('diagnostics')`. */
  onOpenSettings: (href: AboveStoryHref<'/settings'>) => void
  /** The route's `AppActionsMenu`. */
  actions?: ReactNode
}

function HubTitle({ back }: { back: PushedBack | null }) {
  const Subtitle = back?.Subtitle
  return (
    <View testID="diagnostics-hub-title" className="min-w-0 shrink flex-row items-center">
      <Text className="shrink-0 font-semibold">
        {Subtitle == null ? t('diagnostics:hub.title') : t('diagnostics:hub.pushedTitlePrefix')}
      </Text>
      {Subtitle != null ? <Subtitle /> : null}
    </View>
  )
}

function MasterOff({ onOpenSettings }: Pick<HubViewProps, 'onOpenSettings'>) {
  return (
    <View className="flex-1 justify-center">
      <FilterEmptyState
        title={t('diagnostics:hub.masterOff.title')}
        actions={[
          {
            label: t('diagnostics:hub.masterOff.link'),
            onPress: () => onOpenSettings(settingsTabHref('diagnostics')),
          },
        ]}
      />
    </View>
  )
}

function LoadingLine() {
  return (
    <View className="flex-1 items-center justify-center px-6 py-12">
      <Text size="sm" variant="muted">
        {t('diagnostics:hub.loading')}
      </Text>
    </View>
  )
}

// In the words of the Story picker above it.
function NoStoryPicked() {
  const hasStory = useHasPickableStory()
  return (
    <EmptyState
      title={hasStory ? t('diagnostics:hub.pickStory') : t('diagnostics:selector.noStories')}
    />
  )
}

// C2: the shell draws the only loading line and the only prompt for a story; no tab body draws either.
function HubBody({ entry }: { entry: HubTabEntry }) {
  const status = diagnosticsHubStore.useHub((state) => state.selection.status)
  const held = useHeldArrival(entry.id)
  const Body = entry.Body
  if (entry.storyAnchored && status === 'resolving') return <LoadingLine />
  if (entry.storyAnchored && status === 'none' && held == null) {
    return <NoStoryPicked />
  }
  return <Body />
}

// An arrival this hub held goes with it, covered or not, or the next hub would act on it. Here and
// not in a tab: a body also goes under a screen that covers a hub with no story picked.
function useArrivalEndsWithHub(activeId: HubTabId): void {
  const held = useHeldArrival(activeId)
  const last = useRef<PendingArrival | null>(null)
  useEffect(() => {
    if (held !== null) last.current = held
  }, [held])
  useEffect(
    () => () => {
      if (last.current !== null) diagnosticsHubStore.consumeArrival(last.current)
    },
    [],
  )
}

/** The hub's screen: top bar, tab strip, story selector and the active tab's body (C2). */
export function HubView({
  entries,
  enabled,
  onLeave,
  onOpenSettings,
  actions,
}: HubViewProps): ReactElement {
  const tier = useTier()
  // Per hub: a second one can be mounted beneath this one.
  const panelId = useId()
  const activeId = diagnosticsHubStore.useHub(activeTabOf)
  const pushed = diagnosticsHubStore.useHub((state) => pushedBackOf(state, entries))
  const back = enabled ? pushed : null
  useArrivalEndsWithHub(activeId)
  const active = entries.find((entry) => entry.id === activeId)
  // A jump to another tab unmounts what was pressed.
  const bodyRef = useRef<View>(null)
  useReclaimLostFocus(bodyRef, activeId)
  // On phone a pushed detail hides the tab picker and the story row, for every tab.
  const showRows = !(tier === 'phone' && back != null)
  // Not `TabsContent`, whose `Tabs` root would have to come and go with the tier, remounting the body.
  const panel =
    Platform.OS === 'web' && tier === 'desktop'
      ? ({
          role: 'tabpanel',
          id: panelId,
          'aria-labelledby': hubTabElementId(panelId, activeId),
        } as const)
      : undefined
  return (
    <ScreenShell
      variant="app"
      title={<HubTitle back={back} />}
      onBack={back?.stepBack ?? onLeave}
      actions={actions}
    >
      {enabled ? (
        <View className="flex-1">
          {showRows ? (
            // The Select form is a bordered box: a gap keeps it off the top bar's border.
            <View className={cn('px-3', tier !== 'desktop' && 'pt-2')}>
              <HubTabStrip entries={entries} panelId={panelId} />
            </View>
          ) : null}
          {showRows && active?.storyAnchored === true ? <HubSelectorStrip /> : null}
          {/* A tab's search field brings up the soft keyboard, which would cover its last rows. */}
          <KeyboardInsetColumn className="min-h-0">
            <View
              ref={bodyRef}
              testID="diagnostics-hub-body"
              className="flex-1 web:outline-none"
              {...panel}
            >
              {active != null ? <HubBody key={active.id} entry={active} /> : null}
            </View>
          </KeyboardInsetColumn>
        </View>
      ) : (
        <MasterOff onOpenSettings={onOpenSettings} />
      )}
    </ScreenShell>
  )
}
