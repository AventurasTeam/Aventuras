import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { useId, type ReactElement } from 'react'
import { Controller, type Control } from 'react-hook-form'
import { Platform, Pressable, View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { OverflowMenu } from '@/components/compounds/overflow-menu'
import {
  destructiveEntry,
  type OverflowMenuEntry,
} from '@/components/compounds/overflow-menu-entry'
import { ReasonButton } from '@/components/compounds/reason-button'
import { RowSaveBar } from '@/components/compounds/row-save-session-chrome'
import { TagInput } from '@/components/compounds/tag-input'
import { describedBy } from '@/components/ui/accessible-description'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { Textarea } from '@/components/ui/textarea'
import { useTier } from '@/hooks/use-tier'
import type { ChapterDraft } from '@/lib/chapters'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import {
  chapterFieldLabel,
  chapterHeading,
  chapterIssueText,
  closedAtLabel,
  compactTokenLabel,
  entryRangeLabel,
  fullTokenLabel,
} from './chapter-copy'
import type { ChapterCardData } from './chapter-timeline-data'
import type { ChapterRowSession } from './use-chapter-row-session'

export type ChapterCardProps = {
  data: ChapterCardData
  /** The head's press, on both states; the route guards it. */
  onToggle: () => void
  /** The route's session while open, else null; the body waits for its form to hold this row. */
  session: ChapterRowSession | null
  /**
   * Set while a run blocks edits (`generationGateReason`): fields, Save, Regenerate summary and
   * Delete… disable with it.
   */
  blockedReason?: string
  /** Route focus, for Cmd/Ctrl-S on the in-card bar. */
  hotkeysEnabled: boolean
  onJump: () => void
  /** `Regenerate summary`, on every closed chapter; the route guards it and opens the confirm. */
  onRegenerate: () => void
  /** `Review changes`, shown when the row has a close report. */
  onReview: () => void
  /** The latest card's `Re-run close…`, on a chapter a close wrote; the route opens the confirm. */
  onRerun: () => void
  /** Why `Re-run close…` is disabled: the gate's reason in flight, else a close owed. */
  rerunDisabledReason?: string
  /** The latest card's `Delete…`; the route guards it and opens the confirm. */
  onDelete: () => void
}

type Gate = { blockedReason?: string }

type TextFieldName = 'title' | 'theme' | 'summary'

function issueText(message: string | undefined): string | undefined {
  return message == null ? undefined : chapterIssueText(message)
}

/** The actions after `Jump to chapter →`, one list: inline at tablet and desktop, `⋯` on phone. */
function moreActions({
  latest,
  hasCloseReport,
  onRegenerate,
  onReview,
  onRerun,
  rerunDisabledReason,
  onDelete,
  blockedReason,
}: Gate & {
  latest: boolean
  hasCloseReport: boolean
  onRegenerate: () => void
  onReview: () => void
  onRerun: () => void
  rerunDisabledReason?: string
  onDelete: () => void
}): OverflowMenuEntry[] {
  // Review changes alone opens a Sheet; a confirm is an AlertDialog, which on phone opens over the
  // menu's dismissing Sheet.
  return [
    {
      key: 'regenerate',
      label: t('chapters:actions.regenerate'),
      disabled: blockedReason != null,
      disabledReason: blockedReason,
      onPress: onRegenerate,
    },
    // Hidden on a chapter no close wrote; never disabled, since the window writes nothing.
    ...(hasCloseReport
      ? [
          {
            key: 'review',
            label: t('chapters:actions.review'),
            opensSheet: true,
            onPress: onReview,
          },
        ]
      : []),
    ...(latest && hasCloseReport
      ? [
          {
            key: 'rerun',
            label: t('chapters:actions.rerun'),
            disabled: rerunDisabledReason != null,
            disabledReason: rerunDisabledReason,
            onPress: onRerun,
          },
        ]
      : []),
    ...(latest
      ? destructiveEntry('delete', t('chapters:actions.delete'), {
          onPress: onDelete,
          disabledReason: blockedReason,
        })
      : []),
  ]
}

/** A closed chapter's card: the head toggles the editor; the session and its guard are the route's. */
export function ChapterCard({
  data,
  onToggle,
  session,
  blockedReason,
  hotkeysEnabled,
  onJump,
  onRegenerate,
  onReview,
  onRerun,
  rerunDisabledReason,
  onDelete,
}: ChapterCardProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const padding = isPhone ? 'px-3' : 'px-5'
  const expanded = session != null
  // Fields mounted before the form holds this row show the previous row on native.
  const editing = session?.formRowId === data.row.id ? session : null
  return (
    <View
      testID={`chapter-card-${data.row.id}`}
      className="overflow-hidden rounded-md border border-border bg-bg-base"
    >
      <CardHead data={data} expanded={expanded} padding={padding} onToggle={onToggle} />
      {editing != null ? (
        <>
          <View className={cn('gap-4 border-t border-border pb-4 pt-3', padding)}>
            <ReadOnlyFacts data={data} />
            <View className="gap-3">
              <TextField
                control={editing.form.control}
                name="title"
                blockedReason={blockedReason}
              />
              <TextField
                control={editing.form.control}
                name="theme"
                blockedReason={blockedReason}
              />
              <TextField
                control={editing.form.control}
                name="summary"
                multiline
                blockedReason={blockedReason}
              />
              <KeywordsField control={editing.form.control} blockedReason={blockedReason} />
            </View>
            <ActionRow
              latest={data.latest}
              hasCloseReport={data.row.hasCloseReport}
              isPhone={isPhone}
              onJump={onJump}
              onRegenerate={onRegenerate}
              onReview={onReview}
              onRerun={onRerun}
              rerunDisabledReason={rerunDisabledReason}
              onDelete={onDelete}
              blockedReason={blockedReason}
            />
          </View>
          {/* touch.md → Save bar on phone: there the route holds it at the surface's bottom edge. */}
          {isPhone ? null : (
            <RowSaveBar
              session={editing}
              enabled={hotkeysEnabled}
              blocked={blockedReason != null}
              blockedReason={blockedReason}
            />
          )}
        </>
      ) : null}
    </View>
  )
}

function CardHead({
  data,
  expanded,
  padding,
  onToggle,
}: {
  data: ChapterCardData
  expanded: boolean
  padding: string
  onToggle: () => void
}) {
  const heading = chapterHeading(data.row.sequenceNumber, data.row.title)
  const meta = [data.timeLabel, compactTokenLabel(data.row.tokenCount), data.row.theme]
    .filter((part): part is string => part != null && part.trim() !== '')
    .join(' · ')
  const metaId = useId()
  return (
    <Pressable
      accessibilityRole="button"
      aria-expanded={expanded}
      aria-label={heading}
      // The label replaces the head's text, so the meta line rides as its description.
      {...describedBy([metaId], meta)}
      onPress={onToggle}
      className={cn(
        'flex-row items-start gap-3 py-3 active:bg-tint-press',
        padding,
        Platform.select({
          web: 'cursor-pointer outline-none hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
        }),
      )}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <Text size="sm" numberOfLines={1} className="font-semibold">
          {heading}
        </Text>
        <Text nativeID={metaId} size="xs" variant="muted">
          {meta}
        </Text>
      </View>
      <Icon as={expanded ? ChevronDown : ChevronRight} size="sm" className="mt-0.5 text-fg-muted" />
    </Pressable>
  )
}

function ReadOnlyFacts({ data }: { data: ChapterCardData }) {
  return (
    <View className="flex-row flex-wrap gap-x-4 gap-y-1">
      {data.timeLabel != null ? (
        <Text size="xs" variant="muted">
          {data.timeLabel}
        </Text>
      ) : null}
      <Text size="xs" variant="muted">
        {fullTokenLabel(data.row.tokenCount)}
      </Text>
      <Text size="xs" variant="muted">
        {closedAtLabel(data.row.closedAt)}
      </Text>
      {data.entryRange != null ? (
        <Text size="xs" variant="muted">
          {entryRangeLabel(data.entryRange)}
        </Text>
      ) : null}
    </View>
  )
}

function TextField({
  control,
  name,
  multiline = false,
  blockedReason,
}: Gate & { control: Control<ChapterDraft>; name: TextFieldName; multiline?: boolean }) {
  const label = chapterFieldLabel(name)
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const inputProps = {
          value: field.value,
          onChangeText: field.onChange,
          onBlur: field.onBlur,
          editable: blockedReason == null,
          accessibilityHint: blockedReason,
          'aria-label': label,
          'aria-invalid': fieldState.error != null,
        }
        return (
          <FormRow label={label} error={issueText(fieldState.error?.message)}>
            {multiline ? (
              <Textarea {...inputProps} rows={4} maxRows={6} />
            ) : (
              <Input {...inputProps} />
            )}
          </FormRow>
        )
      }}
    />
  )
}

function KeywordsField({ control, blockedReason }: Gate & { control: Control<ChapterDraft> }) {
  const label = chapterFieldLabel('keywords')
  return (
    <Controller
      control={control}
      name="keywords"
      render={({ field, fieldState }) => (
        <FormRow label={label} error={issueText(fieldState.error?.message)}>
          <TagInput
            value={field.value}
            onChange={field.onChange}
            label={label}
            placeholder={t('chapters:fields.keywordsPlaceholder')}
            disabled={blockedReason != null}
            disabledReason={blockedReason}
            aria-invalid={fieldState.error != null}
          />
        </FormRow>
      )}
    />
  )
}

function ActionRow({
  latest,
  hasCloseReport,
  isPhone,
  onJump,
  onRegenerate,
  onReview,
  onRerun,
  rerunDisabledReason,
  onDelete,
  blockedReason,
}: Gate & {
  latest: boolean
  hasCloseReport: boolean
  isPhone: boolean
  onJump: () => void
  onRegenerate: () => void
  onReview: () => void
  onRerun: () => void
  rerunDisabledReason?: string
  onDelete: () => void
}) {
  const more = moreActions({
    latest,
    hasCloseReport,
    onRegenerate,
    onReview,
    onRerun,
    rerunDisabledReason,
    onDelete,
    blockedReason,
  })
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        size="sm"
        onPress={onJump}
        className={isPhone ? 'flex-1' : undefined}
      >
        <Text>{t('chapters:actions.jump')}</Text>
      </Button>
      {isPhone ? (
        <OverflowMenu label={t('chapters:card.moreActions')} entries={more} />
      ) : (
        more.map((entry) => (
          // The wireframe's `.danger` sits at the row's far end.
          <ReasonButton
            key={entry.key}
            layout={entry.destructive ? 'end' : 'start'}
            variant={entry.destructive ? 'destructive' : 'secondary'}
            size="sm"
            disabled={entry.disabled}
            disabledReason={entry.disabledReason}
            onPress={entry.onPress}
          >
            <Text>{entry.label}</Text>
          </ReasonButton>
        ))
      )}
    </View>
  )
}
