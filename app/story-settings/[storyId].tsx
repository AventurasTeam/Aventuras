import {
  useIsFocused,
  useNavigation,
  type NavigationProp,
  type ParamListBase,
} from '@react-navigation/native'
import { useQueryClient } from '@tanstack/react-query'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { AppActionsMenu } from '@/components/compounds/app-actions-menu'
import { Breadcrumb, type BreadcrumbSegment } from '@/components/compounds/breadcrumb'
import { StoryStatusPill } from '@/components/compounds/story-status-pill'
import { readerHref } from '@/components/reader/reader-href'
import { useSessionLeaveGuard } from '@/components/settings/use-session-leave-guard'
import { ScreenShell } from '@/components/shells/screen-shell'
import { SettingsShell } from '@/components/shells/settings-shell'
import { AboutPanel } from '@/components/story-settings/about-panel'
import { AdvancedPanel } from '@/components/story-settings/advanced-panel'
import { ClassifierStatusBlock } from '@/components/story-settings/classifier-status-block'
import { GenerationPanel } from '@/components/story-settings/generation-panel'
import { storyPillPhase, useStoryGenerationGate } from '@/components/story-settings/generation-run'
import { toastLandedWrite } from '@/components/story-settings/landed-write-toast'
import { MemoryHeadroomLine } from '@/components/story-settings/memory-headroom'
import { MemoryKnobsPanel } from '@/components/story-settings/memory-knobs-panel'
import { MemoryPanel } from '@/components/story-settings/memory-panel'
import { ModelsPanel } from '@/components/story-settings/models-panel'
import {
  storySettingsPanelData,
  type StorySettingsPanelData,
} from '@/components/story-settings/panel-data'
import { PiggybackRecord } from '@/components/story-settings/piggyback-record'
import { ProbeSection } from '@/components/story-settings/probe-section'
import { saveRejectionError } from '@/components/story-settings/save-rejection'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
} from '@/components/story-settings/save-session'
import {
  StorySettingsDialogs,
  StorySettingsSaveBar,
} from '@/components/story-settings/save-session-chrome'
import {
  STORY_SETTINGS_TAB_GROUPS,
  type StorySettingsTabId,
} from '@/components/story-settings/tabs'
import { useBranchLine } from '@/components/story-settings/use-branch-line'
import { useStorySettingsTabs } from '@/components/story-settings/use-story-settings-tabs'
import { EmptyState } from '@/components/ui/empty-state'
import { useChapterProgress } from '@/hooks/use-chapter-progress'
import { useMasterDetailBack } from '@/hooks/use-master-detail-back'
import { useOverlaySurface } from '@/hooks/use-overlay-surface'
import { useStoryLeaveGuard } from '@/hooks/use-story-leave-guard'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'
import { useTier } from '@/hooks/use-tier'
import {
  saveStorySettingsSession,
  storyHasTurns,
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  type StorySettingsSessionPatch,
} from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { singleParam } from '@/lib/route-param'
import { currentStoryStore, rehydrateStories, storiesStore } from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

const ctx = { db, runInTransaction }

// expo-router types params as strings but hands back `string[]` for a repeated
// query param.
export default function StorySettingsRoute() {
  const params = useLocalSearchParams<{ storyId?: string | string[] }>()
  const storyId = singleParam(params.storyId)
  const client = useQueryClient()
  // Null while the read is pending, blurred or failed, which fails closed: an unneeded confirm
  // costs a click, a skipped one costs consent, and a mode changed under a turn can't be undone.
  const [hasTurns, setHasTurns] = useState<boolean | null>(null)
  // All three are in the provider's `save` dep chain; inline arrows would give
  // every consumer a new context identity on each render.
  const onCommit = useCallback(
    async (patch: StorySettingsSessionPatch) => {
      if (storyId == null) return Promise.reject(new Error('Story not found'))
      const result = await saveStorySettingsSession(storyId, patch, ctx)
      if (result.status === 'rejected') {
        if (result.reason === 'mode locked') setHasTurns(true)
        throw saveRejectionError(result.reason, client)
      }
      return result.settings
    },
    [storyId, client],
  )
  const onSaved = useCallback(() => toast.success(t('storySettings:save.saved')), [])
  const onSaveFailed = useCallback(
    (error: unknown) => {
      // Both of these mean the write landed — telling the user it failed would send
      // them to re-enter values that are already persisted, on every retry.
      const stale = error instanceof StorySettingsStaleStoreError
      const unreadable = error instanceof StorySettingsUnreadableError
      logger.error('action_layer.story_settings_save_failed', {
        storyId,
        stale,
        unreadable,
        error: messageOf(error),
      })
      if (stale || unreadable) toastLandedWrite(stale ? 'stale' : 'unreadable')
      else toast.error(t('storySettings:save.failed'))
    },
    [storyId],
  )
  // Re-read on every focus: a reader pushed over this screen can add turns, or take them back.
  useFocusEffect(
    useCallback(() => {
      if (storyId == null) return undefined
      let cancelled = false
      void storyHasTurns(storyId, db)
        .then((value) => {
          if (!cancelled) setHasTurns(value)
        })
        .catch((error: unknown) => {
          logger.error('action_layer.story_has_turns_failed', {
            storyId,
            error: messageOf(error),
          })
        })
      return () => {
        cancelled = true
        setHasTurns(null)
      }
    }, [storyId]),
  )
  return (
    <StorySettingsSaveSessionProvider
      onCommit={onCommit}
      onSaved={onSaved}
      onSaveFailed={onSaveFailed}
      confirmFlagged={hasTurns !== false}
    >
      <StorySettingsSurface storyId={storyId} hasTurns={hasTurns} />
    </StorySettingsSaveSessionProvider>
  )
}

function StorySettingsSurface({
  storyId,
  hasTurns,
}: {
  storyId: string | undefined
  hasTurns: boolean | null
}) {
  const router = useRouter()
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  const surfaceNavigate = useSurfaceNavigate()
  const isPhone = useTier() === 'phone'
  const isFocused = useIsFocused()
  // The route carries no branch: the open story's, when it is this story. Runs, turns and
  // reversals all come from the open story, so another story's settings have none in flight.
  const openBranchId = currentStoryStore.useCurrentStory((open) =>
    open != null && open.storyId === storyId ? open.branchId : null,
  )
  const { guardLeave, dialog: storyLeaveDialog } = useStoryLeaveGuard(storyId ?? null, openBranchId)
  const params = useLocalSearchParams<{ tab?: string | string[]; slot?: string | string[] }>()
  const session = useStorySettingsSaveSession()
  useOverlaySurface(session.requestLeave)

  // `navigation.setParams`, not `router.setParams`: this handle is bound to this route, where the
  // global router targets whichever is focused.
  const { activeTab, selectedTab, requestTab, landingSlot, onLandingDone } = useStorySettingsTabs({
    params: { tab: singleParam(params.tab), slot: singleParam(params.slot) },
    setParams: navigation.setParams,
    isPhone,
    session,
  })

  // Only routes that open or list a story hydrate this store, so a deep link
  // straight here starts empty — the missing-story state has to wait for the
  // read or it flashes over a story that does exist.
  // rehydrateStories swallows its own read failures and reports them in its
  // return value, so a failed read has to be tracked apart from an empty one —
  // otherwise it renders as "this story is gone".
  const [hydration, setHydration] = useState<'pending' | 'ok' | 'failed'>('pending')
  useEffect(() => {
    void rehydrateStories(db).then((ok) => setHydration(ok ? 'ok' : 'failed'))
  }, [])
  // The route owns the source: `currentStoryStore` is null on any cold entry
  // here, and `saveStorySettingsSession` rehydrates this store, so a saved
  // section re-derives from the fresh row.
  const row = storiesStore.useStories((s) => s.rows.find((r) => r.id === storyId))
  const panelData = useMemo(
    () => storySettingsPanelData(storyId, hydration, row),
    [storyId, hydration, row],
  )
  const settings = panelData.status === 'ready' ? panelData.settings : null
  // Only while Models shows: every tab's panel stays mounted, so a hidden one must not land.
  const modelsLanding = activeTab === 'models' && panelData.status === 'ready' ? landingSlot : null
  const currentBranchId = row?.currentBranchId ?? null
  // Every tab's panel stays mounted, and an overlay outlives its screen's focus.
  const advancedShown = activeTab === 'advanced' && isFocused
  const generationShown = activeTab === 'generation' && isFocused
  const branchLine = useBranchLine({
    storyId,
    branchId: currentBranchId,
    active: advancedShown,
    db,
  })
  const {
    activeRunKind,
    editBlocked,
    gateReason: disabledReason,
    beforeTurn,
    cancelPillRun,
  } = useStoryGenerationGate(storyId)

  // Scoped to THIS route's story: the open story survives navigation, so an
  // unscoped read would show whichever story the session last opened in the
  // reader against that story's threshold.
  const chapterProgress = useChapterProgress(storyId)

  useSessionLeaveGuard(session)

  const leaveSurface = useCallback(() => router.back(), [router])

  // Phone is list-first, so a tab open there collapses back to the list, through the guard like
  // any tab change; every other back leaves the surface, through the dirty guard.
  const handleBack = useCallback(() => {
    if (isPhone && selectedTab != null) requestTab(null)
    else leaveSurface()
  }, [isPhone, selectedTab, requestTab, leaveSurface])

  // Constant true on every tier: Back (Android's, the mouse's) always runs handleBack, as ← does.
  // A false would leave from an open phone tab and, with nothing beneath, let Android exit past the
  // dirty guard.
  useMasterDetailBack(true, handleBack)

  const groups = STORY_SETTINGS_TAB_GROUPS.map((group) => ({
    id: group.id,
    header: t(`storySettings:groups.${group.id}`),
    tabs: group.tabs.map((id) => ({ id, label: t(`storySettings:tabs.${id}`) })),
  }))

  const renderPanel = (id: StorySettingsTabId, data: StorySettingsPanelData): ReactElement => {
    switch (data.status) {
      case 'loading':
        return <EmptyState title={t('storySettings:loading')} />
      case 'unavailable':
        return (
          <EmptyState
            title={t('storySettings:unavailable')}
            subtext={t('storySettings:unavailableBody')}
          />
        )
      case 'missing':
        return <EmptyState title={t('storySettings:missingStory')} />
      case 'uninitialized':
        return (
          <EmptyState
            title={t('storySettings:uninitialized')}
            subtext={t('storySettings:uninitializedBody')}
          />
        )
      case 'corrupt':
        return (
          <EmptyState title={t('storySettings:corrupt')} subtext={t('storySettings:corruptBody')} />
        )
      case 'ready':
        if (id === 'about')
          return (
            <AboutPanel
              story={data.story}
              definition={data.definition.status === 'ok' ? data.definition.definition : null}
              disabled={editBlocked}
              disabledReason={disabledReason}
            />
          )
        if (id === 'generation' && storyId != null)
          return (
            <GenerationPanel
              storyId={storyId}
              branchId={currentBranchId}
              settings={data.settings}
              definition={data.definition}
              storyStatus={data.story.status}
              hasTurns={hasTurns}
              active={generationShown}
              disabled={editBlocked}
              disabledReason={disabledReason}
            />
          )
        if (id === 'models')
          return (
            <ModelsPanel
              settings={data.settings}
              disabled={editBlocked}
              disabledReason={disabledReason}
              landingSlot={modelsLanding}
              onLandingDone={onLandingDone}
            />
          )
        if (id === 'memory' && storyId != null)
          return (
            <View className="gap-6">
              <MemoryKnobsPanel
                settings={data.settings}
                disabled={editBlocked}
                disabledReason={disabledReason}
                embedder={
                  <MemoryPanel
                    storyId={storyId}
                    settings={data.settings}
                    active={activeTab === 'memory'}
                    disabled={editBlocked}
                    disabledReason={disabledReason}
                  />
                }
                budgetsSummary={(draft) => (
                  <MemoryHeadroomLine
                    branchId={currentBranchId}
                    settings={data.settings}
                    definition={data.definition}
                    draft={draft}
                    // Focus too: a covered screen estimates nothing; a return to it estimates again.
                    active={activeTab === 'memory' && isFocused}
                  />
                )}
                recordSlot={
                  currentBranchId != null ? (
                    <PiggybackRecord
                      branchId={currentBranchId}
                      mode={data.settings.piggybackMode}
                      active={activeTab === 'memory'}
                      onOpenEntry={(entryId) =>
                        session.requestLeave(() =>
                          surfaceNavigate(readerHref(currentBranchId, entryId)),
                        )
                      }
                    />
                  ) : undefined
                }
                statusSlot={
                  currentBranchId != null ? (
                    <ClassifierStatusBlock
                      branchId={currentBranchId}
                      settings={data.settings}
                      active={activeTab === 'memory'}
                      openOnBranch={openBranchId === currentBranchId}
                      editBlocked={editBlocked}
                      gateReason={disabledReason}
                    />
                  ) : undefined
                }
              />
              <ProbeSection
                storyId={storyId}
                settings={data.settings}
                active={activeTab === 'memory'}
                disabled={editBlocked}
                disabledReason={disabledReason}
              />
            </View>
          )
        // The row itself, not `data`: its parsed settings carry defaults the column may lack.
        if (id === 'advanced' && row != null)
          return <AdvancedPanel story={row} branchLine={branchLine} active={advancedShown} />
        // Every tab has its panel; the types can't say that `ready` came with a story id and a row.
        return <EmptyState title={t('storySettings:missingStory')} />
    }
  }

  const titleSegments: BreadcrumbSegment[] = [
    // Leaves the surface, so it goes through the dirty guard like ←; pops to a
    // reader below, pushes one when none is.
    ...(row != null
      ? [
          {
            key: 'story',
            label: row.title,
            onPress:
              currentBranchId != null
                ? () => session.requestLeave(() => surfaceNavigate(readerHref(currentBranchId)))
                : undefined,
          },
        ]
      : []),
    {
      key: 'settings',
      label: t('storySettings:title'),
      onPress: isPhone && selectedTab != null ? () => requestTab(null) : undefined,
    },
    ...(isPhone && selectedTab != null
      ? [{ key: 'tab', label: t(`storySettings:tabs.${selectedTab}`) }]
      : []),
  ]

  return (
    <ScreenShell
      variant="in-story"
      title={<Breadcrumb segments={titleSegments} testID="story-settings-breadcrumb" />}
      chapterProgress={chapterProgress}
      hideSelfReferentialIcon
      onBack={handleBack}
      actions={
        <AppActionsMenu
          story={
            storyId != null && currentBranchId != null
              ? { storyId, branchId: currentBranchId, surface: 'story-settings' }
              : undefined
          }
          gateReason={disabledReason}
          closeChapter={
            openBranchId != null
              ? { branchId: openBranchId, canClose: chapterProgress.canClose }
              : undefined
          }
          beforeNavigate={session.requestLeave}
          beforeLeaveStory={guardLeave}
          blocked={session.pendingLeave || session.pendingConfirmation}
        />
      }
      statusSlot={
        <StoryStatusPill
          storyId={storyId ?? null}
          swapTarget={settings?.embedding_swap_target}
          activePhase={storyPillPhase(activeRunKind)}
          beforeTurn={beforeTurn}
          onCancel={cancelPillRun}
          onOpenMemory={() => requestTab('memory')}
        />
      }
    >
      <SettingsShell
        groups={groups}
        activeTab={activeTab}
        onSelectTab={requestTab}
        panelData={panelData}
        renderPanel={renderPanel}
        saveBar={
          <StorySettingsSaveBar
            enabled={isFocused}
            blocked={editBlocked}
            disabledReason={disabledReason}
          />
        }
      />
      <StorySettingsDialogs blocked={editBlocked} disabledReason={disabledReason} />
      {storyLeaveDialog}
    </ScreenShell>
  )
}
