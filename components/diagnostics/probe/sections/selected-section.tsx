import type { ReactElement, ReactNode } from 'react'
import { ScrollView, View } from 'react-native'

import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'

import { isExpanded, toggleExpanded } from './expanded'
import { figureLine, type Line } from './figure'
import { FigureText } from './figure-text'
import { GroupRow } from './group-row'
import {
  selectedModel,
  type FloorGroup,
  type RetrievedType,
  type RetrievedWhat,
  type SelectedModel,
  type TypeSeats,
} from './selected-model'
import { entityKindLabel, typeLabel } from './type-label'
import type { ProbeView } from './view-types'

type SelectedSectionProps = {
  payload: ProbeCapturePayload
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  /** A result's rows and funnel for a type, in place of the captured ones. */
  seats?: Partial<Record<RetrievalType, TypeSeats>>
  /** Drawn first, inside the scroll. */
  notice?: ReactNode
}

type OpenGroup = Extract<FloorGroup, { key: string }>

function SectionHeading({ children }: { children: string }): ReactElement {
  return (
    <Heading
      level={3}
      size="xs"
      variant="muted"
      className="px-row-x-sm pb-1 pt-4 uppercase tracking-wide"
    >
      {children}
    </Heading>
  )
}

function TotalLine({ model }: { model: SelectedModel }): ReactElement {
  if (model.failed && !model.anyRanked) {
    return (
      <View className="gap-1 px-row-x-sm">
        <Text size="sm" className="font-medium">
          {t('diagnostics:probe.sections.selected.alwaysSentAlone', { tokens: model.alwaysSent })}
        </Text>
        <Text size="sm" variant="secondary">
          {t('diagnostics:probe.sections.selected.nothingRetrieved')}
        </Text>
      </View>
    )
  }
  const { alwaysSent, retrieved } = model
  const total = figureLine({ tokens: model.total }, (worded) =>
    t('diagnostics:probe.sections.selected.total', worded),
  )
  const split = figureLine({ retrieved }, (worded) =>
    t('diagnostics:probe.sections.selected.split', { alwaysSent, ...worded }),
  )
  return (
    <View className="flex-row flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-row-x-sm">
      <FigureText size="sm" className="font-medium" line={total} />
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
        <View key={match.key}>
          <GroupRow
            label={match.name}
            tokens={match.tokens}
            tag={t(`diagnostics:probe.sections.selected.tags.${match.kind}`)}
          />
          <View className="px-row-x-sm pb-1">
            {/* Under the label: past the row's chevron column and its gap. */}
            <Text size="xs" variant="muted" className="pl-[24px]">
              {t('diagnostics:probe.sections.selected.terms', { terms: match.terms.join(', ') })}
            </Text>
          </View>
        </View>
      ))}
    </View>
  )
}

function whatLabel(what: RetrievedWhat): string | null {
  switch (what.kind) {
    case 'entity':
      return t('diagnostics:probe.sections.selected.entityWhat', {
        kind: entityKindLabel(what.entityKind),
        status: t(`world:status.${what.status}`),
      })
    case 'lore':
      return t('diagnostics:probe.sections.selected.priority', { n: what.priority })
    case 'thread':
      return t(`plot:status.${what.status}`)
    case 'chapter':
      return t('diagnostics:probe.sections.selected.chapter', { n: what.number })
    case 'happening':
      return null
  }
}

function rowLabel({ name, what }: RetrievedType['rows'][number]): string {
  const said = whatLabel(what)
  return said === null ? name : t('diagnostics:probe.sections.selected.row', { name, what: said })
}

function typeHeading({ type, tokensUsed, budget, keywordTokens }: RetrievedType): Line {
  return figureLine({ used: tokensUsed, budget }, (worded) => {
    const figures = { type: typeLabel(type), ...worded }
    return keywordTokens === 0
      ? t('diagnostics:probe.sections.selected.type', figures)
      : t('diagnostics:probe.sections.selected.typeWithKeyword', {
          ...figures,
          keyword: keywordTokens,
        })
  })
}

function RetrievedGroup({ group }: { group: RetrievedType }): ReactElement {
  const heading = typeHeading(group)
  return (
    <View className="pb-2">
      {/* Keyed as FigureText is: a dropped label needs a new view. */}
      <Heading
        key={heading.spoken === undefined ? 'drawn' : 'spoken'}
        level={4}
        size="sm"
        aria-label={heading.spoken}
        className="px-row-x-sm pt-1"
      >
        {heading.text}
      </Heading>
      {group.rows.map((row) => (
        <GroupRow key={row.key} label={rowLabel(row)} tokens={row.tokens} />
      ))}
      {group.rows.length === 0 ? (
        <Text size="sm" variant="muted" className="px-row-x-sm py-row-y-sm italic">
          {/* A type's keyword matches are seated too, though no ranked row stands for them. */}
          {group.keywordTokens === 0
            ? t('diagnostics:probe.sections.selected.nothingSeated')
            : t('diagnostics:probe.sections.selected.keywordAlone')}
        </Text>
      ) : null}
    </View>
  )
}

/** What went into the prompt, in injection order, each part with its token cost. */
export function SelectedSection({
  payload,
  view,
  onViewChange,
  seats,
  notice,
}: SelectedSectionProps): ReactElement {
  const model = selectedModel(payload, seats)
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      {/* No gap between the parts: a notice may draw nothing, and would leave its gap behind. */}
      <View className="pb-4 pt-2">
        {notice === undefined ? null : <View className="px-row-x-sm">{notice}</View>}
        <View className="pt-2">
          <TotalLine model={model} />
        </View>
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
    </ScrollView>
  )
}
