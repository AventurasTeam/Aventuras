import { useDeferredValue, useMemo, type ReactElement, type ReactNode } from 'react'
import { ScrollView, View, type ViewStyle } from 'react-native'

import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'
import type { ProbeView } from '@/lib/stores'

import { isExpanded, toggleExpanded } from './expanded'
import { figureLine, type Line } from './figure'
import { FigureText } from './figure-text'
import { GroupRow, RowStandIn } from './group-row'
import {
  selectedModel,
  type FloorGroup,
  type RetrievedType,
  type SeatsOf,
  type SelectedModel,
} from './selected-model'
import { SECTION_GAP } from './table-minimum'
import { typeLabel, whatLabel } from './type-label'

type SelectedSectionProps = {
  payload: ProbeCapturePayload
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  /** A result's rows and funnel for a type, in place of the captured ones. */
  seats?: Partial<Record<RetrievalType, SeatsOf>>
  /** `seats` come of an edit. Only then may the last result stand until they are drawn. */
  edited?: boolean
  /** Drawn first, inside the scroll. */
  notice?: ReactNode
}

// Under the notice the two make one `SECTION_GAP`.
const TOTAL_INSET = 4
const SECTION: ViewStyle = { gap: SECTION_GAP - TOTAL_INSET, paddingTop: SECTION_GAP }
const CONTENT: ViewStyle = { paddingTop: TOTAL_INSET }

type OpenGroup = Extract<FloorGroup, { key: string }>

function SectionHeading({ children }: { children: string }): ReactElement {
  return (
    <Heading level={3} size="xs" variant="muted" className="px-3 pb-1 pt-4 uppercase tracking-wide">
      {children}
    </Heading>
  )
}

/** What a missing figure is spoken as; undefined leaves `figureLine` its own words. */
const missingWords = (refused: boolean): string | undefined =>
  refused ? t('diagnostics:probe.simulate.selected.notSimulated') : undefined

function TotalLine({ model }: { model: SelectedModel }): ReactElement {
  if (model.failed && !model.anyRanked) {
    return (
      <View className="gap-1 px-3">
        {/* Before the floor stood, the buffer alone or a 0 would pass for the whole. */}
        {model.floorBuilt ? (
          <Text size="sm" className="font-semibold">
            {t('diagnostics:probe.sections.selected.alwaysSentAlone', { count: model.alwaysSent })}
          </Text>
        ) : null}
        <Text size="sm" variant="secondary">
          {t('diagnostics:probe.sections.selected.nothingRetrieved')}
        </Text>
      </View>
    )
  }
  const { alwaysSent, retrieved } = model
  const missing = missingWords(model.types.some((type) => type.refused))
  const total = figureLine(
    { tokens: model.total },
    (worded) => t('diagnostics:probe.sections.selected.total', worded),
    missing,
  )
  const split = figureLine(
    { retrieved },
    (worded) => t('diagnostics:probe.sections.selected.split', { alwaysSent, ...worded }),
    missing,
  )
  return (
    <View className="flex-row flex-wrap items-baseline gap-x-4 gap-y-1 px-3">
      <FigureText size="sm" className="font-semibold" line={total} />
      <FigureText size="sm" variant="secondary" line={split} />
    </View>
  )
}

function groupLabel(group: OpenGroup): string {
  if (group.id !== 'items') {
    return t(`diagnostics:probe.sections.selected.groups.${group.id}`, { n: group.count })
  }
  const { held = 0, loose = 0 } = group
  const parts = [
    ...(held > 0 ? [t('diagnostics:probe.sections.selected.groups.held', { n: held })] : []),
    ...(loose > 0 ? [t('diagnostics:probe.sections.selected.groups.loose', { n: loose })] : []),
  ]
  return t('diagnostics:probe.sections.selected.groups.items', { parts: parts.join(' · ') })
}

function FloorLine({
  group,
  view,
  onViewChange,
}: { group: FloorGroup } & Pick<SelectedSectionProps, 'view' | 'onViewChange'>): ReactElement {
  if (group.id === 'buffer') {
    return (
      <GroupRow
        label={t('diagnostics:probe.sections.selected.groups.buffer')}
        tokens={group.tokens}
      />
    )
  }
  if (group.id === 'current_location') {
    return (
      <GroupRow
        label={t('diagnostics:probe.sections.selected.groups.current_location', {
          name: group.name,
        })}
        tokens={group.tokens}
      />
    )
  }
  return (
    <GroupRow
      label={groupLabel(group)}
      tokens={group.tokens}
      open={isExpanded(view, group.key)}
      onToggle={() => onViewChange(toggleExpanded(view, group.key))}
    >
      {group.rows.map((row) => (
        <GroupRow
          key={row.key}
          nested
          label={row.name}
          tokens={row.tokens}
          tag={
            row.tag === null ? undefined : t(`diagnostics:probe.sections.selected.tags.${row.tag}`)
          }
        />
      ))}
    </GroupRow>
  )
}

function KeywordMatches({ matches }: { matches: SelectedModel['keyword'] }): ReactElement | null {
  if (matches.length === 0) return null
  return (
    <View>
      <SectionHeading>{t('diagnostics:probe.sections.selected.headings.keyword')}</SectionHeading>
      {matches.map((match) => (
        <GroupRow
          key={match.key}
          label={match.name}
          tokens={match.tokens}
          tag={t(`diagnostics:probe.sections.selected.tags.${match.kind}`)}
          detail={t('diagnostics:probe.sections.selected.terms', { terms: match.terms.join(', ') })}
        />
      ))}
    </View>
  )
}

function rowLabel({ name, what }: RetrievedType['rows'][number]): string {
  const said = whatLabel(what)
  return said === null ? name : t('diagnostics:probe.sections.selected.row', { name, what: said })
}

function typeHeading({ type, refused, tokensUsed, budget, keywordTokens }: RetrievedType): Line {
  return figureLine(
    { used: tokensUsed, budget },
    (worded) => {
      const figures = { type: typeLabel(type), ...worded }
      return keywordTokens === 0
        ? t('diagnostics:probe.sections.selected.type', figures)
        : t('diagnostics:probe.sections.selected.typeWithKeyword', {
            ...figures,
            keyword: keywordTokens,
          })
    },
    missingWords(refused),
  )
}

/** What stands where a type's rows would. Null: it has rows. */
function standInFor({ refused, rows, keywordTokens }: RetrievedType): string | null {
  if (refused) return t('diagnostics:probe.simulate.selected.refused')
  if (rows.length > 0) return null
  // A type's keyword matches are seated too, though no ranked row stands for them.
  return keywordTokens === 0
    ? t('diagnostics:probe.sections.selected.nothingSeated')
    : t('diagnostics:probe.sections.selected.keywordAlone')
}

function RetrievedGroup({ group }: { group: RetrievedType }): ReactElement {
  const heading = typeHeading(group)
  const standIn = standInFor(group)
  return (
    <View className="pb-2">
      {/* Keyed as FigureText is: a dropped label needs a new view. */}
      <Heading
        key={heading.spoken === undefined ? 'drawn' : 'spoken'}
        level={4}
        size="sm"
        aria-label={heading.spoken}
        className="px-3 pt-1 font-semibold"
      >
        {heading.text}
      </Heading>
      {group.rows.map((row) => (
        <GroupRow key={row.key} label={rowLabel(row)} tokens={row.tokens} />
      ))}
      {standIn === null ? null : <RowStandIn>{standIn}</RowStandIn>}
    </View>
  )
}

/**
 * A result can seat hundreds of new rows, whose mount would block for most of a second: React draws
 * them in slices while the last result stands, whole. Only an edit's result waits, and only behind
 * one of its own run: over inspect, the captured values, a later step or another capture, the last
 * result's seats would be false.
 */
function useDrawnSeats({
  payload,
  seats,
  edited = false,
}: Pick<SelectedSectionProps, 'payload' | 'seats' | 'edited'>) {
  const simulating = seats !== undefined
  // An object, not its values: a step left and entered again has the same two.
  const run = useMemo(() => ({ payload, simulating }), [payload, simulating])
  const latest = useMemo(() => ({ run, seats }), [run, seats])
  const deferred = useDeferredValue(latest)
  return edited && deferred.run === run ? deferred.seats : seats
}

/** What went into the prompt, in injection order, each part with its token cost. */
export function SelectedSection({
  payload,
  view,
  onViewChange,
  seats,
  edited,
  notice,
}: SelectedSectionProps): ReactElement {
  const model = selectedModel(payload, useDrawnSeats({ payload, seats, edited }))
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      {/* The gap is this box's: a notice that draws nothing leaves none. */}
      <View className="px-3 pb-4" style={SECTION}>
        {notice}
        {/* Edge to edge, past the inset: a row's rule and its tint reach both sides. */}
        <View className="-mx-3" style={CONTENT}>
          <TotalLine model={model} />
          {model.floor.length === 0 ? null : (
            <View>
              <SectionHeading>
                {t('diagnostics:probe.sections.selected.headings.alwaysSent')}
              </SectionHeading>
              {model.floor.map((group) => (
                <FloorLine key={group.id} group={group} view={view} onViewChange={onViewChange} />
              ))}
            </View>
          )}
          <KeywordMatches matches={model.keyword} />
          {model.types.length === 0 ? null : (
            <View>
              <SectionHeading>
                {t('diagnostics:probe.sections.selected.headings.retrieved')}
              </SectionHeading>
              {model.types.map((group) => (
                <RetrievedGroup key={group.type} group={group} />
              ))}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  )
}
