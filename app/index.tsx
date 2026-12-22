import { useIsFocused } from '@react-navigation/native'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter, type Href } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'

import { storySettingsTabHref } from '@/components/app-settings/settings-links'
import { AppActionsMenu } from '@/components/compounds/app-actions-menu'
import { useOnboardingLanding } from '@/components/onboarding/use-onboarding-landing'
import { readerHref } from '@/components/reader/reader-href'
import { ScreenShell } from '@/components/shells/screen-shell'
import { AppBannerHost } from '@/components/story/app-banner-host'
import { DuplicateStoryDialog } from '@/components/story/duplicate-story-dialog'
import { StoryConfigRecoveryDialog } from '@/components/story/story-config-recovery-dialog'
import { StoryList, type StoryCardHandlers } from '@/components/story/story-list'
import { useDuplicateDoneToast } from '@/components/story/use-duplicate-done-toast'
import { useStoryDuplicate } from '@/components/story/use-story-duplicate'
import {
  ConcurrentStatePrompt,
  useWizardSessionExists,
} from '@/components/story/wizard-session-seam'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useStoryChapterNumbers } from '@/hooks/use-story-chapter-numbers'
import {
  checkStoryDuplicate,
  clearLiveSession,
  deleteStory,
  duplicateStory,
  loadDraft,
  loadLiveSession,
  openStory,
  resetStorySettings,
  setStoryArchived,
  setStoryFavorite,
  StorySettingsStaleStoreError,
} from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { t } from '@/lib/i18n'
import {
  createStoryRecoveryCoordinator,
  getDatabaseFileRevealAction,
  handleStoryRecoveryResetOutcome,
} from '@/lib/recovery'
import {
  readStoryBranches,
  readStoryCurrentBranchId,
  rehydrateStories,
  selectStoryCards,
  storiesStore,
  wizardStore,
  type OpenFailureKind,
  type StoryFilter,
  type StoryListQuery,
  type StorySort,
} from '@/lib/stores'
import { toast } from '@/lib/toast'
import { runAction } from '@/lib/utils'

const ctx = { db, runInTransaction }
const revealDatabaseFile = getDatabaseFileRevealAction()

type PromptState = { trigger: 'new-story' | 'draft'; storyId?: string }
type PendingStoryRecovery = {
  storyId: string
  kind: OpenFailureKind
  navigate: (branchId: string) => void
  failureMessage: string
}

export default function Index() {
  const router = useRouter()
  useOnboardingLanding()
  const rows = storiesStore.useStories((s) => s.rows)
  const openFailures = storiesStore.useStories((s) => s.openFailures)
  const [query, setQuery] = useState<StoryListQuery>({
    search: '',
    filter: 'all',
    sort: 'last-opened',
  })
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const [storyRecovery, setStoryRecovery] = useState<PendingStoryRecovery | null>(null)
  const [recoveryCoordinator] = useState(createStoryRecoveryCoordinator)
  const sessionExists = useWizardSessionExists()
  const isFocused = useIsFocused()
  const chapterNumbers = useStoryChapterNumbers(isFocused)

  useEffect(() => {
    void rehydrateStories(db)
  }, [])

  useEffect(
    () => () => {
      recoveryCoordinator.invalidate()
    },
    [recoveryCoordinator],
  )

  const cards = useMemo(
    () => selectStoryCards(rows, query, Date.now(), chapterNumbers),
    [rows, query, chapterNumbers],
  )

  const goWizard = (draftId?: string) =>
    router.push((draftId ? `/wizard?draftId=${draftId}` : '/wizard') as Href)

  const navigateToStory = (branchId: string) => router.push(readerHref(branchId))

  const navigateToAbout = (storyId: string) => () =>
    router.push(storySettingsTabHref(storyId, 'about'))

  const showStoryRecovery = (recovery: PendingStoryRecovery) => {
    recoveryCoordinator.invalidate()
    setStoryRecovery(recovery)
  }

  const dismissStoryRecovery = () => {
    recoveryCoordinator.invalidate()
    setStoryRecovery(null)
  }

  const onNewStory = () => {
    dismissStoryRecovery()
    if (sessionExists) {
      setPrompt({ trigger: 'new-story' })
      return
    }
    // No persisted session, but the in-memory store can hold stale state from an
    // instant-cancel inside the autosave debounce window — start from a clean slate.
    wizardStore.reset()
    goWizard()
  }

  // One expression, two entry points: openDraft and the discard prompt must resolve
  // the same target, or a corrupt draft overwrites itself from the second path.
  const wizardTargetFor = (
    draft: { sourceDraftId: string | null } | null,
    storyId: string,
  ): string | undefined => (draft ? draft.sourceDraftId : storyId) ?? undefined

  const openDraft = (storyId: string) => {
    dismissStoryRecovery()
    if (sessionExists) {
      setPrompt({ trigger: 'draft', storyId })
      return
    }
    runAction(
      loadDraft(storyId, ctx).then((draft) => {
        if (draft) wizardStore.hydrate(draft.state, draft.droppedRows)
        goWizard(wizardTargetFor(draft, storyId))
      }),
      {
        event: 'action_layer.wizard_draft_load_failed',
        toastMessage: t('landing:errors.draftLoadFailed'),
        context: { storyId },
      },
    )
  }

  const attemptOpenStory = (
    storyId: string,
    navigate: (branchId: string) => void = navigateToStory,
    failureMessage: string = t('landing:errors.openFailed'),
  ) => {
    const knownFailure = openFailures[storyId]
    if (knownFailure) {
      showStoryRecovery({ storyId, kind: knownFailure, navigate, failureMessage })
      return
    }

    setStoryRecovery(null)
    runAction(
      recoveryCoordinator.attemptOpen({
        open: (nav, isCurrentRequest) => openStory(storyId, ctx, nav, undefined, isCurrentRequest),
        navigate,
        onOpenFailed: (kind) => showStoryRecovery({ storyId, kind, navigate, failureMessage }),
      }),
      {
        event: 'action_layer.story_open_failed',
        toastMessage: failureMessage,
        context: { storyId },
      },
    )
  }

  const queryClient = useQueryClient()
  const otherOverlayUp = prompt != null || storyRecovery != null || pendingDelete != null
  const storyDuplicate = useStoryDuplicate({
    focused: isFocused,
    blocked: otherOverlayUp,
    readBranches: async (storyId) => {
      // Pointer first: a fork between the reads then adds a branch, not a pointer the list lacks.
      const currentBranchId = await readStoryCurrentBranchId(db, storyId)
      const rows = await readStoryBranches(db, storyId)
      return { branches: rows.map(({ id, name }) => ({ id, name })), currentBranchId }
    },
    check: (storyId, branch) => checkStoryDuplicate(storyId, branch, ctx),
    duplicate: (input) => duplicateStory(input, ctx),
    onDone: (copy) => {
      // The numbers' key doesn't move on a duplicate, so the copy's card would read Chapter 1.
      void queryClient.invalidateQueries({ queryKey: ['story-chapter-numbers'] })
      showDuplicated(copy)
    },
  })
  const duplicateDialog = storyDuplicate.dialog
  // A confirm to answer before navigating away.
  const listBlocked = otherOverlayUp || duplicateDialog != null
  const showDuplicated = useDuplicateDoneToast({
    focused: isFocused,
    blocked: listBlocked,
    open: (storyId) => attemptOpenStory(storyId),
  })

  const cardHandlers = (storyId: string): StoryCardHandlers => {
    const row = rows.find((r) => r.id === storyId)
    const isDraft = row?.status === 'draft'
    return {
      onOpen: () => {
        if (isDraft) {
          openDraft(storyId)
          return
        }
        attemptOpenStory(storyId)
      },
      onToggleFavorite: () => {
        runAction(setStoryFavorite(storyId, !(row?.favorite === 1), ctx), {
          event: 'action_layer.story_favorite_failed',
          toastMessage: t('landing:errors.favoriteFailed'),
          context: { storyId },
        })
      },
      onArchiveToggle: () => {
        runAction(setStoryArchived(storyId, row?.status !== 'archived', ctx), {
          event: 'action_layer.story_archive_failed',
          toastMessage: t('landing:errors.archiveFailed'),
          context: { storyId },
        })
      },
      onEditInfo: isDraft
        ? undefined
        : () =>
            attemptOpenStory(storyId, navigateToAbout(storyId), t('landing:errors.editInfoFailed')),
      onDuplicate: isDraft
        ? undefined
        : () => {
            void storyDuplicate.open(storyId, row?.title ?? '')
          },
      onDelete: () => setPendingDelete(storyId),
    }
  }

  const recoveryRow = storyRecovery
    ? rows.find((row) => row.id === storyRecovery.storyId)
    : undefined

  return (
    <ScreenShell
      variant="app-root"
      title={<Text className="font-semibold">{t('landing:title')}</Text>}
      onOpenAppSettings={() => router.push('/settings')}
      actions={<AppActionsMenu beforeLeaveStory={null} blocked={listBlocked} />}
    >
      <StoryList
        cards={cards}
        totalCount={rows.length}
        openFailures={openFailures}
        query={query}
        onSearch={(search) => setQuery((q) => ({ ...q, search }))}
        onFilter={(filter: StoryFilter) => setQuery((q) => ({ ...q, filter }))}
        onSort={(sort: StorySort) => setQuery((q) => ({ ...q, sort }))}
        onNewStory={onNewStory}
        cardHandlers={cardHandlers}
        banner={<AppBannerHost />}
      />

      <ConcurrentStatePrompt
        open={prompt != null}
        trigger={prompt?.trigger ?? 'new-story'}
        draftName={rows.find((r) => r.id === prompt?.storyId)?.title}
        onContinueSession={() => {
          // wizardStore is in-memory only, so it doesn't survive an app
          // restart — re-hydrate from the persisted live session before
          // opening the wizard, or a resumed session would render blank.
          runAction(
            loadLiveSession(ctx).then((session) => {
              if (session) wizardStore.hydrate(session.state, session.droppedRows)
              setPrompt(null)
              // Carry the draft pointer back into the wizard route so a
              // session that began as a resumed draft still promotes that
              // draft on Finish instead of minting a duplicate story.
              goWizard(session?.sourceStoryId ?? undefined)
            }),
            {
              event: 'action_layer.wizard_session_resume_failed',
              toastMessage: t('landing:errors.resumeSessionFailed'),
            },
          )
        }}
        onDiscard={() => {
          const target = prompt
          runAction(
            clearLiveSession(ctx).then(async () => {
              if (target?.trigger === 'draft' && target.storyId) {
                const draft = await loadDraft(target.storyId, ctx)
                if (draft) wizardStore.hydrate(draft.state, draft.droppedRows)
                else wizardStore.reset()
                setPrompt(null)
                goWizard(wizardTargetFor(draft, target.storyId))
                return
              }
              wizardStore.reset()
              setPrompt(null)
              goWizard()
            }),
            {
              event: 'action_layer.wizard_session_discard_failed',
              toastMessage: t('landing:errors.discardSessionFailed'),
              context: { storyId: target?.storyId },
            },
          )
        }}
        onDismiss={() => setPrompt(null)}
      />

      {storyRecovery && recoveryRow ? (
        <StoryConfigRecoveryDialog
          key={`${storyRecovery.storyId}:${storyRecovery.kind}`}
          open
          kind={storyRecovery.kind}
          storyName={recoveryRow.title}
          onOpenFile={
            revealDatabaseFile
              ? () => {
                  runAction(revealDatabaseFile(), {
                    event: 'action_layer.database_file_reveal_failed',
                    toastMessage: t('landing:errors.openDatabaseFileFailed'),
                    context: { storyId: storyRecovery.storyId },
                  })
                }
              : undefined
          }
          onReset={() => {
            const { storyId, navigate, failureMessage } = storyRecovery
            const operation = recoveryCoordinator.startReset({
              storyId,
              reset: () => resetStorySettings(storyId, ctx),
              open: (nav, isCurrentRequest) =>
                openStory(storyId, ctx, nav, undefined, isCurrentRequest),
              navigate,
              onOpened: () => setStoryRecovery(null),
              onOpenFailed: (kind) => showStoryRecovery({ ...storyRecovery, kind }),
            })
            if (operation) {
              void operation.then((outcome) => {
                handleStoryRecoveryResetOutcome(outcome, {
                  onResetFailure: (error) => {
                    // Stale-store is not a failed reset: the repair committed and
                    // only the mirror is behind, so "try again" would deny a landed write.
                    const stale = error instanceof StorySettingsStaleStoreError
                    runAction(Promise.reject(error), {
                      event: 'action_layer.story_settings_reset_failed',
                      toastMessage: t(
                        stale
                          ? 'landing:errors.resetStorySettingsStale'
                          : 'landing:errors.resetStorySettingsFailed',
                      ),
                      context: { storyId },
                    })
                  },
                  onReopenFailure: (error) => {
                    dismissStoryRecovery()
                    runAction(Promise.reject(error), {
                      event: 'action_layer.story_open_failed',
                      toastMessage: failureMessage,
                      context: { storyId },
                    })
                  },
                })
              })
            }
          }}
          onDismiss={dismissStoryRecovery}
        />
      ) : null}

      {/* Portaled: without the focus gate it would paint over a pushed reader. */}
      {duplicateDialog != null && isFocused ? (
        <DuplicateStoryDialog
          key={duplicateDialog.openSeq}
          open
          onOpenChange={(open) => {
            if (!open) storyDuplicate.dismiss()
          }}
          sourceTitle={duplicateDialog.sourceTitle}
          branches={duplicateDialog.branches}
          state={duplicateDialog.state}
          onBranchChange={storyDuplicate.setBranch}
          onDuplicate={(values) => {
            void storyDuplicate.submit(values)
          }}
        />
      ) : null}

      <AlertDialog
        open={pendingDelete != null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('landing:delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('landing:delete.body')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="secondary">
                <Text>{t('landing:delete.cancel')}</Text>
              </Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="destructive"
                onPress={() => {
                  const id = pendingDelete
                  if (id)
                    runAction(
                      deleteStory(id, ctx).then((result) => {
                        if (result.status !== 'rejected') return
                        toast.info(
                          t(
                            result.code === 'swap-pending'
                              ? 'landing:delete.reindexing'
                              : 'landing:delete.running',
                          ),
                        )
                      }),
                      {
                        event: 'action_layer.story_delete_failed',
                        toastMessage: t('landing:errors.deleteFailed'),
                        context: { storyId: id },
                      },
                    )
                }}
              >
                <Text>{t('landing:delete.confirm')}</Text>
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ScreenShell>
  )
}
