import { Plus } from 'lucide-react-native'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { View } from 'react-native'

import type { OverflowMenuEntry } from '@/components/compounds/overflow-menu-entry'
import type { ModelRef } from '@/components/compounds/provider-model-picker'
import type { HeldEdits } from '@/components/settings/use-held-edits'
import {
  useSettingsPaneScroll,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import { Accordion } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { useSurfaceNavigate } from '@/hooks/use-surface-navigate'
import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleViewError,
  createProfile,
  deleteProfile,
  duplicateProfile,
  ProfileNameTakenError,
  resetProfiles,
  type CreateProfileInput,
  type DeleteProfileResult,
  type ResetProfilesResult,
} from '@/lib/actions'
import { PROVIDER_DEFAULTS, profileProblemsOf, type LiveAgentId } from '@/lib/ai'
import { db, runInTransaction, type DbCtx, type ModelProfile } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { AgentProfileCard } from './agent-profile-card'
import { AssignmentsZone, type AssignmentRowHandle } from './assignments-zone'
import { runImmediateWrite, type ImmediateWriteResult } from './immediate-write'
import { NarrativeProfileCard } from './narrative-profile-card'
import { NewProfileDialog, type CreateOutcome, type NewProfileInput } from './new-profile-dialog'
import { ProfileDeleteConfirm, type ProfileDeleteConfirmPhase } from './profile-delete-confirm'
import { ProfileDraftSection } from './profile-draft-section'
import { profilesLandingOf } from './profiles-landing'
import {
  assignmentsAfterDelete,
  deleteImpactOf,
  duplicateNameOf,
  storedAssignmentRows,
  type AssignmentsDraft,
  type DeleteImpact,
} from './profiles-panel-state'
import { resetDialogCopyOf, type ResetDialogCopy } from './reset-profiles-copy'
import { ResetProfilesDialog, type ResetProfilesDialogPhase } from './reset-profiles-dialog'
import { useAppSettingsSaveSession } from './save-session'
import { settingsWindowEditHref, type ProfilesLinkRequest } from './settings-links'
import type { AppSettingsRailTabId } from './tabs'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import { useHeldEdits } from './use-held-edits'
import { useMountRegistry } from './use-mount-registry'
import { profilesAsDrafted, useProfileDrafts } from './use-profile-drafts'

/** The tab's write-at-once controls' writers. */
export type ProfilesPanelWriters = {
  createProfile: (input: CreateProfileInput) => Promise<string>
  duplicateProfile: (profileId: string, opts: { name: string }) => Promise<string>
  /** `liveAgents`: the agents the confirm named, whose stored assignment the delete unsets. */
  deleteProfile: (
    profileId: string,
    confirmed: { liveAgents: readonly LiveAgentId[] },
  ) => Promise<DeleteProfileResult>
  /** `profileIds`: the profiles the confirm counted, which the reset discards. */
  resetProfiles: (confirmed: { profileIds: readonly string[] }) => Promise<ResetProfilesResult>
}

type ProfilesPanelProps = {
  /** Each new `seq` whose link is a Profiles one lands once. */
  linkRequest: SettingsLinkRequest
  /** Whether Profiles is the shown tab: a landing waits for it; leaving ends one under way. */
  active: boolean
  /** The guarded tab switch: an error state's `open Providers`. */
  requestTab: (id: AppSettingsRailTabId) => void
  ctx?: DbCtx
  /** Replaces any of the writers; the rest stay bound to `ctx`. */
  writers?: Partial<ProfilesPanelWriters>
}

const DEFAULT_CTX: DbCtx = { db, runInTransaction }

// The longest a landing waits for its card's anchor to mount.
const ANCHOR_WAIT_MS = 3000

function defaultWriters(ctx: DbCtx): ProfilesPanelWriters {
  return {
    createProfile: (input) => createProfile(input, ctx),
    duplicateProfile: (profileId, opts) => duplicateProfile(profileId, opts, ctx),
    deleteProfile: (profileId, confirmed) => deleteProfile(profileId, confirmed, ctx),
    resetProfiles: (confirmed) => resetProfiles(confirmed, ctx),
  }
}

const withCardOpen =
  (id: string) =>
  (current: string[]): string[] =>
    current.includes(id) ? current : [...current, id]

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

type CardLandingDeps = {
  isCurrent: () => boolean
  openCard: (profileId: string) => void
  anchor: (profileId: string) => Promise<View | null>
  paneScroll: SettingsPaneScroll | null
}

/** Opens the card and scrolls its head into view; a landing a newer one replaced stops. */
async function landOnCard(profileId: string, deps: CardLandingDeps): Promise<void> {
  deps.openCard(profileId)
  // The open renders first, so the pane measures the card where it now stands.
  await nextFrame()
  if (!deps.isCurrent()) return
  const anchor = await deps.anchor(profileId)
  if (anchor === null || !deps.isCurrent()) return
  deps.paneScroll?.scrollIntoView(anchor)
}

type RowLandingDeps = {
  isCurrent: () => boolean
  row: (agent: LiveAgentId) => Promise<AssignmentRowHandle | null>
}

/** Scrolls the agent's Assignments row into view and focuses its picker. */
async function landOnRow(agent: LiveAgentId, deps: RowLandingDeps): Promise<void> {
  const handle = await deps.row(agent)
  if (handle === null || !deps.isCurrent()) return
  handle.scrollIntoViewAndFocus()
}

function copyNameOf(base: string, n: number): string {
  return t('settings:profiles.duplicate.copyName', { name: base, count: n })
}

/** `+ New profile` and its dialog; the dialog mounts per open, so each open starts blank. */
function NewProfileControl({
  onCreate,
}: {
  onCreate: (input: NewProfileInput) => Promise<CreateOutcome>
}): ReactElement {
  const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" size="sm" onPress={() => setOpen(true)}>
        <Icon as={Plus} size="sm" />
        <Text>{t('settings:profiles.create.button')}</Text>
      </Button>
      {open ? (
        <NewProfileDialog
          open
          onOpenChange={setOpen}
          takenNames={profiles.map((profile) => profile.name)}
          onCreate={onCreate}
        />
      ) : null}
    </>
  )
}

type ProfileCreateAndCopy = {
  create: (input: NewProfileInput) => Promise<CreateOutcome>
  renameEntry: (profile: ModelProfile) => OverflowMenuEntry
  /** Off while the card is dirty, since the copy is of the saved profile, and while it runs. */
  duplicateEntry: (profile: ModelProfile, dirty: boolean) => OverflowMenuEntry
}

/** The writes at once that add an agent profile, and Rename; a landed add is revealed. */
function useProfileCreateAndCopy({
  write,
  revealCard,
  setOpenCards,
  setFocusRequests,
}: {
  write: ProfilesPanelWriters
  /** Opens the card and scrolls it into view, as a landing does. */
  revealCard: (profileId: string) => void
  setOpenCards: Dispatch<SetStateAction<string[]>>
  setFocusRequests: Dispatch<SetStateAction<Readonly<Record<string, number>>>>
}): ProfileCreateAndCopy {
  const [copying, setCopying] = useState<readonly string[]>([])

  const create = async (input: NewProfileInput): Promise<CreateOutcome> => {
    const result = await runImmediateWrite('create-profile', () => write.createProfile(input), {
      // The dialog says so on its name field.
      failureCopy: (error) => (error instanceof ProfileNameTakenError ? null : undefined),
    })
    // A stale create's id never came back, so no card opens; the stale toast covers it.
    if (result.status === 'ok') revealCard(result.value)
    if (result.status === 'failed' && result.error instanceof ProfileNameTakenError) {
      return 'name-taken'
    }
    return result.status
  }

  const duplicate = async (profile: ModelProfile) => {
    if (copying.includes(profile.id)) return
    setCopying((current) => [...current, profile.id])
    const taken = appSettingsStore.getAppSettings().profiles.map((stored) => stored.name)
    const name = duplicateNameOf(profile.name, taken, copyNameOf)
    const result = await runImmediateWrite(
      'duplicate-profile',
      () => write.duplicateProfile(profile.id, { name }),
      {
        profileId: profile.id,
        failureCopy: (error) =>
          error instanceof ProfileNameTakenError
            ? t('settings:immediate.failed.duplicateProfileNameTaken', { name })
            : undefined,
      },
    )
    setCopying((current) => current.filter((id) => id !== profile.id))
    if (result.status === 'ok') revealCard(result.value)
  }

  return {
    create,
    renameEntry: (profile) => ({
      key: 'rename',
      label: t('settings:profiles.rename.menu'),
      onPress: () => {
        setOpenCards(withCardOpen(profile.id))
        setFocusRequests((current) => ({
          ...current,
          [profile.id]: (current[profile.id] ?? 0) + 1,
        }))
      },
    }),
    duplicateEntry: (profile, dirty) => ({
      key: 'duplicate',
      label: t('settings:profiles.duplicate.menu'),
      disabled: dirty || copying.includes(profile.id),
      disabledReason: dirty ? t('settings:profiles.duplicate.dirtyReason') : undefined,
      onPress: () => void duplicate(profile),
    }),
  }
}

type DeleteTarget = {
  profileId: string
  name: string
  impact: DeleteImpact
  phase: ProfileDeleteConfirmPhase
}

// `missing`: another surface deleted it first. `refused-narrative` can't come from an agent card.
function deleteLanded(result: ImmediateWriteResult<DeleteProfileResult>): boolean {
  if (result.status === 'stale') return true
  return result.status === 'ok' && result.value.status !== 'refused-narrative'
}

// A refusal reads as one only if its store re-read landed, so the store can show why.
function deleteRefused(error: unknown): boolean {
  return error instanceof AppSettingsStaleViewError && error.storeReloaded
}

function resetRefused(error: unknown): boolean {
  return (
    (error instanceof AppSettingsStaleViewError ||
      error instanceof AppSettingsStaleReferenceError) &&
    error.storeReloaded
  )
}

/** `⋯ Delete` and its confirm. A landed delete drops the card's draft and the rows naming it. */
function useProfileDelete({
  write,
  dropDraft,
  assignmentsDraft,
  setAssignmentsDraft,
}: {
  write: ProfilesPanelWriters
  dropDraft: (profileId: string) => void
  assignmentsDraft: AssignmentsDraft
  setAssignmentsDraft: HeldEdits<AssignmentsDraft>['setEdits']
}): { entry: (profile: ModelProfile) => OverflowMenuEntry; confirmDialog: ReactNode } {
  const storedAssignments = appSettingsStore.useAppSettings((s) => s.assignments)
  const storedProfiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const [target, setTarget] = useState<DeleteTarget | null>(null)

  const runDelete = async () => {
    if (target === null || target.phase === 'pending') return
    const { profileId, impact } = target
    setTarget({ ...target, phase: 'pending' })
    const result = await runImmediateWrite(
      'delete-profile',
      () => write.deleteProfile(profileId, { liveAgents: impact.stored }),
      { profileId, toastFailure: false, outcomeOf: (value) => value.status },
    )
    const { assignments, profiles } = appSettingsStore.getAppSettings()
    // A profile the store no longer holds was deleted, here or by another surface first.
    if (!deleteLanded(result) && profiles.some((profile) => profile.id === profileId)) {
      // From the store, which a refusal re-read unless that re-read failed.
      const impact = deleteImpactOf(profileId, assignments, assignmentsDraft, profiles)
      const phase = result.status === 'failed' && deleteRefused(result.error) ? 'refused' : 'failed'
      setTarget((current) => (current === null ? null : { ...current, impact, phase }))
      return
    }
    dropDraft(profileId)
    setAssignmentsDraft((current) => assignmentsAfterDelete(current, profileId))
    setTarget(null)
  }

  return {
    entry: (profile) => ({
      key: 'delete',
      label: t('settings:profiles.delete.menu'),
      destructive: true,
      opensSheet: true,
      onPress: () => {
        const impact = deleteImpactOf(
          profile.id,
          storedAssignments,
          assignmentsDraft,
          storedProfiles,
        )
        setTarget({
          profileId: profile.id,
          name: profile.name,
          impact,
          phase: 'idle',
        })
      },
    }),
    confirmDialog:
      target === null ? null : (
        <ProfileDeleteConfirm
          open
          onOpenChange={(open) => {
            if (!open) setTarget(null)
          }}
          profileName={target.name}
          impact={target.impact}
          phase={target.phase}
          onDelete={() => void runDelete()}
        />
      ),
  }
}

type ResetDialogState =
  | { phase: Exclude<ResetProfilesDialogPhase, 'pending'> }
  | { phase: 'pending'; confirmedCopy: ResetDialogCopy }

/** `Reset to defaults` and its confirm; the copy follows the store except while a reset is pending. */
function ResetProfilesControl({
  resetProfiles,
  onLanded,
}: {
  resetProfiles: ProfilesPanelWriters['resetProfiles']
  onLanded: () => void
}): ReactElement {
  // One App Settings tab is dirty at a time: while Profiles shows, each dirty field is its own.
  const dirty = useAppSettingsSaveSession().snapshot.dirtyFields.length > 0
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const defaultProviderId = appSettingsStore.useAppSettings((s) => s.defaultProviderId)
  const liveCopy = resetDialogCopyOf({ providers, profiles, defaultProviderId }, PROVIDER_DEFAULTS)
  const [dialog, setDialog] = useState<ResetDialogState | null>(null)

  const ask = () => setDialog({ phase: 'idle' })

  const runReset = async () => {
    if (dialog === null || dialog.phase === 'pending') return
    setDialog({ phase: 'pending', confirmedCopy: liveCopy })
    // The profiles the copy counted, read in the same render.
    const confirmed = { profileIds: profiles.map((profile) => profile.id) }
    const result = await runImmediateWrite('reset-profiles', () => resetProfiles(confirmed), {
      toastFailure: false,
      outcomeOf: (value) => value.path,
    })
    if (result.status === 'failed') {
      const phase = resetRefused(result.error) ? 'refused' : 'failed'
      setDialog((current) => (current === null ? null : { phase }))
      return
    }
    onLanded()
    setDialog(null)
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={dirty}
        disabledReason={dirty ? t('settings:profiles.reset.dirtyReason') : undefined}
        onPress={ask}
      >
        <Text>{t('settings:profiles.reset.button')}</Text>
      </Button>
      {dialog === null ? null : (
        <ResetProfilesDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null)
          }}
          copy={dialog.phase === 'pending' ? dialog.confirmedCopy : liveCopy}
          phase={dialog.phase}
          onReset={() => void runReset()}
        />
      )}
    </>
  )
}

/** The Profiles tab: the narrative card, the agent profiles, Assignments, and their save sections. */
export function ProfilesPanel({
  linkRequest,
  active,
  requestTab,
  ctx = DEFAULT_CTX,
  writers,
}: ProfilesPanelProps): ReactElement {
  const storedProfiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const assignments = appSettingsStore.useAppSettings((s) => s.assignments)
  const drafts = useProfileDrafts(storedProfiles)
  const assignmentRows = useMemo(() => storedAssignmentRows(assignments), [assignments])
  const assignmentPicks = useHeldEdits(assignmentRows)
  const { edits: assignmentsDraft, setEdits: setAssignmentsDraft } = assignmentPicks
  const [openCards, setOpenCards] = useState<string[]>([])
  const [focusRequests, setFocusRequests] = useState<Readonly<Record<string, number>>>({})
  const [pendingLanding, setPendingLanding] = useState<{
    seq: number
    request: ProfilesLinkRequest
  } | null>(null)
  const paneScroll = useSettingsPaneScroll()
  const navigate = useSurfaceNavigate()
  const cardAnchors = useMountRegistry<View>(ANCHOR_WAIT_MS)
  const rows = useMountRegistry<AssignmentRowHandle>(ANCHOR_WAIT_MS)
  const rowDetach = useRef(new Map<LiveAgentId, () => void>())
  // The zone's rows hand over a handle and null on unmount; the registry keeps one per agent.
  const rowRef = useCallback(
    (agent: LiveAgentId) => (handle: AssignmentRowHandle | null) => {
      rowDetach.current.get(agent)?.()
      rowDetach.current.delete(agent)
      if (handle !== null) rowDetach.current.set(agent, rows.refFor(agent)(handle))
    },
    [rows],
  )
  const landingRun = useRef(0)
  const landedSeq = useRef<number | null>(null)
  const write: ProfilesPanelWriters = { ...defaultWriters(ctx), ...writers }

  // Applied once per arrival; the request the panel mounted with has been applied already.
  const seenSeq = useRef(linkRequest.seq)
  useEffect(() => {
    if (linkRequest.seq === seenSeq.current) return
    seenSeq.current = linkRequest.seq
    const { link } = linkRequest
    if (link.tab !== 'profiles' || link.request === null) return
    setPendingLanding({ seq: linkRequest.seq, request: link.request })
  }, [linkRequest])

  useEffect(() => {
    if (pendingLanding === null || !active || landedSeq.current === pendingLanding.seq) return
    landedSeq.current = pendingLanding.seq
    const run = ++landingRun.current
    const landing = profilesLandingOf(pendingLanding.request, appSettingsStore.getAppSettings())
    if (landing === null) return
    const isCurrent = () => run === landingRun.current
    if (landing.kind === 'card') {
      void landOnCard(landing.profileId, {
        isCurrent,
        // The narrative card is always open; only an agent card has an Accordion value.
        openCard: (id) => {
          const profile = appSettingsStore.getAppSettings().profiles.find((p) => p.id === id)
          if (profile?.kind === 'agent') setOpenCards(withCardOpen(id))
        },
        anchor: (id) => cardAnchors.waitFor(id),
        paneScroll,
      })
    } else {
      void landOnRow(landing.agent, { isCurrent, row: (agent) => rows.waitFor(agent) })
    }
  }, [pendingLanding, active, cardAnchors, paneScroll, rows])

  // Leaving the tab ends a landing still on its way.
  useEffect(() => {
    if (!active) landingRun.current++
  }, [active])

  // Keyed by profile id: a profile that leaves the store takes its keys with it.
  useEffect(() => {
    const ids = new Set(storedProfiles.map((profile) => profile.id))
    setOpenCards((current) => keepKnownIds(current, ids))
    setFocusRequests((current) => keepKnownKeys(current, ids))
  }, [storedProfiles])

  const narrative = storedProfiles.find((profile) => profile.kind === 'narrative')
  const agents = storedProfiles.filter((profile) => profile.kind === 'agent')
  const shown = narrative === undefined ? agents : [narrative, ...agents]
  const sectionIds = [...new Set([...shown.map((profile) => profile.id), ...drafts.held.keys()])]
  const draftedProfiles = profilesAsDrafted(storedProfiles, drafts.held)
  const openProviders = () => requestTab('providers')
  const setWindow = (ref: ModelRef) => navigate(settingsWindowEditHref(ref.providerId, ref.modelId))

  // Every profile id changes in a reset, so a held row would name a profile the reset removed.
  const headAction: ReactNode = (
    <ResetProfilesControl resetProfiles={write.resetProfiles} onLanded={assignmentPicks.reset} />
  )
  // Shares the landings' run counter: a newer landing, or leaving the tab, ends a reveal.
  const revealCard = (profileId: string) => {
    const run = ++landingRun.current
    void landOnCard(profileId, {
      isCurrent: () => run === landingRun.current,
      openCard: (id) => setOpenCards(withCardOpen(id)),
      anchor: (id) => cardAnchors.waitFor(id),
      paneScroll,
    })
  }
  const createAndCopy = useProfileCreateAndCopy({
    write,
    revealCard,
    setOpenCards,
    setFocusRequests,
  })
  const profileDelete = useProfileDelete({
    write,
    dropDraft: drafts.dropDraft,
    assignmentsDraft,
    setAssignmentsDraft,
  })
  // The confirm portals; this slot is only its mount point.
  const newProfileAction: ReactNode = (
    <>
      <NewProfileControl onCreate={createAndCopy.create} />
      {profileDelete.confirmDialog}
    </>
  )
  const menuFor = (profile: ModelProfile): readonly OverflowMenuEntry[] => [
    createAndCopy.renameEntry(profile),
    createAndCopy.duplicateEntry(profile, drafts.isDirty(profile.id)),
    profileDelete.entry(profile),
  ]
  const modelOf = (profileId: string): ModelRef | null => {
    const profile = storedProfiles.find((candidate) => candidate.id === profileId)
    return profile === undefined ? null : drafts.draftFor(profile).form.model
  }
  const assignmentsRegion: ReactNode = (
    <AssignmentsZone
      profiles={storedProfiles}
      stored={assignments}
      draft={assignmentsDraft}
      onPick={(agent, profileId) => assignmentPicks.edit(() => ({ [agent]: profileId }))}
      onReset={assignmentPicks.reset}
      modelOf={modelOf}
      providers={providers}
      rowRef={rowRef}
    />
  )

  return (
    <View testID="profiles-panel" className="gap-6">
      <View className="flex-row items-center gap-3">
        <Heading level={2} size="base" className="flex-1">
          {t('settings:profiles.title')}
        </Heading>
        {headAction}
      </View>

      {narrative === undefined ? null : (
        <View>
          <View
            ref={cardAnchors.refFor(narrative.id)}
            testID={`profile-anchor-${narrative.id}`}
            collapsable={false}
          />
          <NarrativeProfileCard
            draft={drafts.draftFor(narrative)}
            onDraftChange={(next) => drafts.setDraft(narrative, next)}
            problem={profileProblemsOf(narrative, providers)}
            onOpenProviders={openProviders}
            onSetWindow={setWindow}
          />
        </View>
      )}

      <View className="gap-3">
        <View className="flex-row items-center gap-2">
          <Heading level={3} size="sm" className="flex-1">
            {t('settings:profiles.agents.heading', { count: agents.length })}
          </Heading>
          {newProfileAction}
        </View>
        {agents.length === 0 ? (
          <Text size="sm" variant="muted">
            {t('settings:profiles.agents.empty')}
          </Text>
        ) : (
          <Accordion type="multiple" value={openCards} onValueChange={setOpenCards}>
            {agents.map((profile) => (
              <Fragment key={profile.id}>
                {/* Zero height: the pane centres a card's head here, whatever the card's height.
                    Android flattens a layout-only view away, and a measure needs a node. */}
                <View
                  ref={cardAnchors.refFor(profile.id)}
                  testID={`profile-anchor-${profile.id}`}
                  collapsable={false}
                />
                <AgentProfileCard
                  profile={profile}
                  draft={drafts.draftFor(profile)}
                  onDraftChange={(next) => drafts.setDraft(profile, next)}
                  problem={profileProblemsOf(profile, providers)}
                  draftedProfiles={draftedProfiles}
                  menu={menuFor(profile)}
                  focusNameRequest={focusRequests[profile.id] ?? 0}
                  onOpenProviders={openProviders}
                  onSetWindow={setWindow}
                />
              </Fragment>
            ))}
          </Accordion>
        )}
      </View>

      {assignmentsRegion}

      {sectionIds.map((id, rank) => {
        const profile = storedProfiles.find((candidate) => candidate.id === id)
        const held = drafts.held.get(id)
        if (profile !== undefined) {
          return (
            <ProfileDraftSection
              key={id}
              stored={profile}
              held={held}
              draftedProfiles={draftedProfiles}
              rank={rank}
              onReset={drafts.resetDraft}
            />
          )
        }
        return held === undefined ? null : (
          <ProfileDraftSection
            key={id}
            held={held}
            draftedProfiles={draftedProfiles}
            rank={rank}
            onReset={drafts.resetDraft}
          />
        )
      })}
    </View>
  )
}

function keepKnownIds(current: string[], ids: ReadonlySet<string>): string[] {
  const kept = current.filter((id) => ids.has(id))
  return kept.length === current.length ? current : kept
}

function keepKnownKeys(
  current: Readonly<Record<string, number>>,
  ids: ReadonlySet<string>,
): Readonly<Record<string, number>> {
  const entries = Object.entries(current)
  const kept = entries.filter(([id]) => ids.has(id))
  return kept.length === entries.length ? current : Object.fromEntries(kept)
}
