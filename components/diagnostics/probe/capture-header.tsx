import { Fragment, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { db } from '@/lib/db'
import { formatEntryRef } from '@/lib/entry-refs'
import { byteSizeLabel, t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import type { CaptureColumns } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureClosed,
  withSimulateEntered,
  withSimulateLeft,
  type ProbeOpenCapture,
} from '@/lib/stores'
import { cn } from '@/lib/utils'

import { DeleteCaptureConfirm } from './capture-confirms'
import { withViewOf } from './capture-view'
import { excerptLabel } from './excerpt-label'
import { ExportCaptureConfirm } from './export-capture-confirm'
import { isExpanded, toggleExpanded } from './sections'
import { settingsDrift } from './simulate/settings-drift'
import { SETTINGS_KEY, SettingsLine, type SettingsLineProps } from './simulate/settings-line'
import { entryStands, notInStoryNow } from './standing'
import type { OpenedCaptureRead } from './use-opened-capture'
import { useStandingFacts } from './use-standing-replies'
import { useStorySettings } from './use-story-settings'
import { useStorySettingsLink } from './use-story-settings-link'
import { ActionIdChip } from '../action-id-chip'
import { useEntryLink } from '../delta-log/use-entry-link'
import { EntryRef } from '../entry-ref'
import { formatCaptureDate } from '../format'

/** What an opened capture's header can say so far; null is left out. */
export type CaptureHeaderFields = {
  /** The slot's, always. */
  entryNumber: number
  chapterNumber: number | null
  excerpt: string | null
  capturedAt: number | null
  captureMode: CaptureColumns['captureMode'] | null
  storedSize: number | null
  actionId: string | null
  targetEntryId: string | null
}

/** The summary's, or the payload's where the summary is damaged; null where neither can say. */
function storedWords(
  read: OpenedCaptureRead,
): { chapter_number: number; action_excerpt: string } | null {
  if (!('columns' in read)) return null
  const { summary } = read.columns
  if (summary.state === 'readable') return summary.summary
  return read.status === 'ready' ? read.capture.payload : null
}

export function headerFields(
  { entryNumber }: ProbeOpenCapture,
  read: OpenedCaptureRead,
): CaptureHeaderFields {
  const columns = 'columns' in read ? read.columns : null
  const words = storedWords(read)
  return {
    entryNumber,
    chapterNumber: words?.chapter_number ?? null,
    excerpt: words?.action_excerpt ?? null,
    capturedAt: columns?.capturedAt ?? null,
    captureMode: columns?.captureMode ?? null,
    storedSize: columns?.storedSize ?? null,
    actionId: columns?.actionId ?? null,
    targetEntryId: columns?.targetEntryId ?? null,
  }
}

/** One field and the dot after it, which wrap as one. */
function Field({ last, children }: { last: boolean; children: ReactNode }): ReactElement {
  return (
    <View className="max-w-full shrink flex-row items-center gap-2">
      {children}
      {last ? null : (
        <Text aria-hidden size="sm" variant="muted">
          ·
        </Text>
      )}
    </View>
  )
}

function FieldText({ text }: { text: string }): ReactElement {
  return (
    // A branch's name has no length cap.
    <Text size="sm" variant="secondary" numberOfLines={1} className="shrink">
      {`${text}${LABEL_SLACK}`}
    </Text>
  )
}

function ModeField({ mode }: { mode: CaptureColumns['captureMode'] }): ReactElement {
  const label = t(`diagnostics:probe.capture.header.mode.${mode}`)
  if (mode === 'light') return <FieldText text={label} />
  return <Tag tone="info">{label}</Tag>
}

/** The header's buttons; a new one goes before `Delete`. */
export function CaptureActionRow({ children }: { children: ReactNode }): ReactElement {
  return <View className="flex-row flex-wrap items-center gap-2">{children}</View>
}

function SettingsLink({ onPress }: { onPress: () => void }): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      {...webEnterProps(onPress)}
      className={cn(
        'rounded-sm',
        // touch.md → Touch-target floor.
        phone && 'min-h-touch justify-center',
        Platform.select({
          web: 'cursor-pointer outline-none hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
      )}
    >
      <Text size="sm" className="underline">
        {`${t('diagnostics:probe.list.status.storySettings')}${LABEL_SLACK}`}
      </Text>
    </Pressable>
  )
}

export function CaptureHeaderView({
  fields,
  branchName,
  tagged,
  entryOpen,
  nowMs,
  onRunPress,
  simulate,
  simulating,
  onExport,
  onDelete,
  settings,
}: {
  fields: CaptureHeaderFields
  branchName: string | null
  tagged: boolean
  /** Null draws the entry as text. */
  entryOpen: (() => void) | null
  nowMs: number
  onRunPress: (actionId: string) => void
  /** Null draws no `Simulate`: the capture hasn't decoded, or a step stands. */
  simulate: { disabledReason: string | null; onPress: () => void } | null
  /**
   * Set while a step stands: the row is `Done`, with the link and (on phone) `Values ↑` once the
   * capture has decoded. `Export` and `Delete` aren't drawn.
   */
  simulating: {
    onDone: () => void
    ready: { onOpenSettings: () => void; onOpenValues: (() => void) | null } | null
  } | null
  /** Null draws no `Export`: the capture hasn't decoded. */
  onExport: (() => void) | null
  onDelete: () => void
  /** Null draws no settings line. */
  settings: SettingsLineProps | null
}): ReactElement {
  const phone = useTier() === 'phone'
  // touch.md → Touch-target floor.
  const actionClass = cn(phone && 'min-h-touch')
  const doneRef = useRef<View>(null)
  const simulateRef = useRef<View>(null)
  const deleteRef = useRef<View>(null)
  const swapPressed = useRef(false)
  const stepStands = simulating !== null
  useEffect(() => {
    if (!swapPressed.current) return
    swapPressed.current = false
    if (Platform.OS !== 'web') return
    // The pressed button is gone, and the focus with it: the new row's first one takes it.
    const first = doneRef.current ?? simulateRef.current ?? deleteRef.current
    first?.focus()
  }, [stepStands])
  const { chapterNumber, excerpt, capturedAt, captureMode, storedSize, actionId } = fields
  const pointer = [
    {
      name: 'chapter',
      field:
        chapterNumber === null ? null : (
          <FieldText text={t('diagnostics:probe.capture.header.chapter', { n: chapterNumber })} />
        ),
    },
    {
      name: 'entry',
      field: (
        // Keyed: Android would go on speaking a link's label over the text that took its place
        // (lessons-learned/android-keeps-a-dropped-label.md).
        <EntryRef
          key={entryOpen === null ? 'text' : 'link'}
          label={formatEntryRef(fields.entryNumber)}
          open={entryOpen}
          plainTone="secondary"
        />
      ),
    },
    { name: 'branch', field: branchName === null ? null : <FieldText text={branchName} /> },
    {
      name: 'date',
      field: capturedAt === null ? null : <FieldText text={formatCaptureDate(capturedAt, nowMs)} />,
    },
    { name: 'mode', field: captureMode === null ? null : <ModeField mode={captureMode} /> },
    {
      name: 'size',
      field: storedSize === null ? null : <FieldText text={byteSizeLabel(storedSize)} />,
    },
  ].filter(({ field }) => field !== null)
  const words = excerpt === null ? '' : excerptLabel(excerpt)
  return (
    <View testID="diagnostics-capture-header" className="gap-2 border-b border-border px-3 py-3">
      <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
        {pointer.map(({ name, field }, index) => (
          <Field key={name} last={index === pointer.length - 1}>
            {field}
          </Field>
        ))}
        {tagged ? <Tag>{t('diagnostics:probe.capture.header.notInStory')}</Tag> : null}
        {actionId === null ? null : (
          // Android clips the chip's hit slop to this box, so on phone the box itself takes the
          // touch floor: one on the pointer line wouldn't reach a chip that wrapped below.
          <View className={cn(phone && 'min-h-touch justify-center')}>
            <ActionIdChip actionId={actionId} onPress={() => onRunPress(actionId)} />
          </View>
        )}
      </View>
      {words === '' ? null : (
        <Text size="sm">{t('diagnostics:probe.capture.header.excerpt', { text: words })}</Text>
      )}
      {settings === null ? null : <SettingsLine {...settings} />}
      <CaptureActionRow>
        {simulating === null ? (
          // Keyed: a button never turns into another, whose label Android would go on speaking.
          <Fragment key="inspect">
            {simulate === null ? null : (
              <Button
                ref={simulateRef}
                size="sm"
                disabled={simulate.disabledReason !== null}
                disabledReason={simulate.disabledReason ?? undefined}
                onPress={() => {
                  if (simulate.disabledReason !== null) return
                  swapPressed.current = true
                  simulate.onPress()
                }}
                className={actionClass}
              >
                <Text>{`${t('diagnostics:probe.simulate.header.simulate')}${LABEL_SLACK}`}</Text>
              </Button>
            )}
            {onExport === null ? null : (
              <Button variant="secondary" size="sm" onPress={onExport} className={actionClass}>
                <Text>{`${t('diagnostics:probe.capture.header.export')}${LABEL_SLACK}`}</Text>
              </Button>
            )}
            <Button
              ref={deleteRef}
              variant="secondary"
              size="sm"
              onPress={onDelete}
              className={actionClass}
            >
              <Text className="text-danger">
                {`${t('diagnostics:probe.capture.header.delete')}${LABEL_SLACK}`}
              </Text>
            </Button>
            {/* Not `ReasonButton`: in a column with `Simulate` the sentence pushes the others off its
                line. On web it is the tooltip. */}
            {Platform.OS === 'web' || simulate?.disabledReason == null ? null : (
              <Text size="xs" variant="muted" className="w-full">
                {simulate.disabledReason}
              </Text>
            )}
          </Fragment>
        ) : (
          <Fragment key="simulate">
            <Button
              ref={doneRef}
              size="sm"
              onPress={() => {
                swapPressed.current = true
                simulating.onDone()
              }}
              className={actionClass}
            >
              <Text>{`${t('diagnostics:probe.simulate.header.done')}${LABEL_SLACK}`}</Text>
            </Button>
            {simulating.ready === null ? null : (
              <SettingsLink onPress={simulating.ready.onOpenSettings} />
            )}
            {phone && simulating.ready !== null && simulating.ready.onOpenValues !== null ? (
              <Button
                variant="secondary"
                size="sm"
                onPress={simulating.ready.onOpenValues}
                className={cn(actionClass, 'ml-auto')}
              >
                <Text>{`${t('diagnostics:probe.simulate.header.values')}${LABEL_SLACK}`}</Text>
              </Button>
            ) : null}
          </Fragment>
        )}
      </CaptureActionRow>
    </View>
  )
}

function openRun(actionId: string): void {
  void diagnosticsHubStore.arrive({ tab: 'turns', actionId }, db)
}

/** By id: a delete can commit after another capture was opened. */
function closeDeleted(captureId: string): void {
  diagnosticsHubStore.setSlot('probe', (slot) => withCaptureClosed(slot, captureId))
}

/** By id: a press can land once another capture is open. */
function enterSimulate(captureId: string): void {
  diagnosticsHubStore.setSlot('probe', (slot) => withSimulateEntered(slot, captureId))
}

function leaveSimulate(): void {
  diagnosticsHubStore.setSlot('probe', withSimulateLeft)
}

/** A drift with nothing to say isn't null here: `SettingsLine` draws nothing for it. */
function useSettingsLine(
  storyId: string,
  { branchId, captureId, simulate }: ProbeOpenCapture,
  read: OpenedCaptureRead,
): SettingsLineProps | null {
  const story = useStorySettings(storyId)
  const expanded = diagnosticsHubStore.useHub(({ slots }) =>
    isExpanded(slots.probe.view, SETTINGS_KEY),
  )
  if (simulate !== null || read.status !== 'ready' || story.status === 'pending') return null
  const { payload } = read.capture
  if (payload.failure_reason !== null) return null
  return {
    drift: settingsDrift(payload, story.status === 'ready' ? story.settings : null),
    open: expanded,
    onToggle: () =>
      diagnosticsHubStore.setSlot('probe', (slot) =>
        withViewOf(slot, { branchId, captureId }, toggleExpanded(slot.view, SETTINGS_KEY)),
      ),
  }
}

/** Stands from the slot's number alone, so through a read that is out, failed or found damage. */
export function CaptureHeader({
  open,
  read,
  onOpenValues,
}: {
  open: ProbeOpenCapture
  read: OpenedCaptureRead
  /** Opens the values Sheet. Without it no `Values ↑` is drawn; with it, on phone alone. */
  onOpenValues?: () => void
}): ReactElement {
  const { branchId, captureId, entryNumber } = open
  const selection = diagnosticsHubStore.useHub((state) => state.selection)
  // Ready for as long as a capture is open: the tab draws none over any other selection.
  const story = selection.status === 'ready' ? selection : null
  const storyId = story?.storyId ?? ''
  const branchName = story?.branches.find((branch) => branch.id === branchId)?.name ?? null
  const openStorySettings = useStorySettingsLink(storyId)
  const settings = useSettingsLine(storyId, open, read)
  // The list has read them as it mounted, and `ProbeTab`'s one refresh keeps them current.
  const facts = useStandingFacts({ refetchOnMount: false })
  const entryLink = useEntryLink()
  const [nowMs] = useState(() => Date.now())
  const [confirming, setConfirming] = useState<'export' | 'delete' | null>(null)

  const columns = 'columns' in read ? read.columns : null
  const decoded = read.status === 'ready' ? read.capture : null
  // An unreadable capture's step is on its way out, so its row is already inspect's.
  const unreadable = read.status === 'older-version' || read.status === 'damaged'
  const stepStands = open.simulate !== null && !unreadable
  // Both confirms are inspect's: one left open would come back with `Done`.
  if (stepStands && confirming !== null) setConfirming(null)
  // The link's own rule tests the reader and the open branch, never the entry.
  const entryOpen =
    columns !== null && entryStands(facts, branchId, columns.targetEntryId)
      ? entryLink(branchId, columns.targetEntryId)
      : null
  return (
    <>
      <CaptureHeaderView
        fields={headerFields(open, read)}
        branchName={branchName}
        tagged={columns !== null && notInStoryNow(columns, facts)}
        entryOpen={entryOpen}
        nowMs={nowMs}
        onRunPress={openRun}
        simulate={
          decoded === null || stepStands
            ? null
            : {
                disabledReason:
                  decoded.payload.failure_reason === null
                    ? null
                    : t('diagnostics:probe.simulate.header.failedReason'),
                onPress: () => enterSimulate(captureId),
              }
        }
        simulating={
          stepStands
            ? {
                onDone: leaveSimulate,
                ready:
                  decoded === null
                    ? null
                    : { onOpenSettings: openStorySettings, onOpenValues: onOpenValues ?? null },
              }
            : null
        }
        onExport={decoded === null ? null : () => setConfirming('export')}
        onDelete={() => setConfirming('delete')}
        settings={settings}
      />
      <ExportCaptureConfirm
        capture={confirming === 'export' ? decoded : null}
        onClose={() => setConfirming(null)}
      />
      <DeleteCaptureConfirm
        target={confirming === 'delete' ? { branchId, captureId, entryNumber } : null}
        onClose={() => setConfirming(null)}
        onDeleted={closeDeleted}
      />
    </>
  )
}
