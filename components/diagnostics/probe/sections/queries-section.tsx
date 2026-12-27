import { CircleAlert } from 'lucide-react-native'
import type { ReactElement, ReactNode } from 'react'
import { ScrollView, View, type ViewStyle } from 'react-native'

import { Disclosure } from '@/components/compounds/disclosure'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Icon } from '@/components/ui/icon'
import { JSONBlock } from '@/components/ui/json-block'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTier } from '@/hooks/use-tier'
import { copyText } from '@/lib/clipboard'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { ProbeView } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { isExpanded, SCAN_KEY, toggleExpanded } from './expanded'
import {
  queriesModel,
  type BestMatch,
  type EmittedBlock,
  type FixedBlock,
  type QueriesModel,
  type RedundancyLine,
} from './queries-model'
import { SECTION_GAP } from './table-minimum'
import { formatScore } from '../../format'

type QueriesSectionProps = {
  payload: ProbeCapturePayload
  view: ProbeView
  onViewChange: (view: ProbeView) => void
  /** Drawn first, inside the scroll. */
  notice?: ReactNode
}

const GAP_ABOVE: ViewStyle = { paddingTop: SECTION_GAP }

// Never sunken: the tinted lines sit inside it, and over that surface primary text on the danger
// tint falls under 4.5:1 in Catppuccin Latte.
const BOX_CLASS = 'rounded-md border border-border bg-bg-raised px-3 py-2'

function bestLabel(best: BestMatch): string {
  switch (best.kind) {
    case 'match':
      return t('diagnostics:probe.sections.queries.best.match', {
        similarity: formatScore(best.similarity),
        name: best.name,
      })
    case 'none':
      return t('diagnostics:probe.sections.queries.best.none')
    case 'nothingToRank':
      return t('diagnostics:probe.sections.queries.best.nothingToRank')
    case 'notCaptured':
      return t('diagnostics:probe.sections.queries.best.notCaptured')
  }
}

/** Muted text, or primary text over the tone's 12% tint behind the tone's own mark. */
function RedundancyText({ line }: { line: RedundancyLine }): ReactElement {
  const { tone, text } = line
  if (tone === 'muted') {
    return (
      <Text size="xs" variant="muted">
        {text}
      </Text>
    )
  }
  return (
    <View
      accessible
      role="note"
      accessibilityLabel={t(`diagnostics:probe.sections.queries.view.marked.${tone}`, { text })}
      className="relative flex-row items-start gap-2 overflow-hidden rounded-sm px-2 py-1.5"
    >
      <View
        aria-hidden
        style={POINTER_EVENTS_NONE}
        className={cn(
          'absolute inset-0 opacity-[.12]',
          tone === 'warning' ? 'bg-warning' : 'bg-danger',
        )}
      />
      {tone === 'warning' ? (
        <Text aria-hidden size="xs" className="text-warning">
          {`⚠${LABEL_SLACK}`}
        </Text>
      ) : (
        <Icon as={CircleAlert} aria-hidden size="sm" className="shrink-0 text-danger" />
      )}
      <Text size="xs" className="min-w-0 flex-1">
        {text}
      </Text>
    </View>
  )
}

/** In quotation marks on screen alone: what `Copy` hands over is the bare text. */
function QueryText({ text }: { text: string }): ReactElement {
  return (
    <Text size="sm" selectable>
      {t('diagnostics:probe.sections.queries.view.text', { text })}
    </Text>
  )
}

/** A query's best match, and the button that copies the query. */
function BestAndCopy({
  best,
  name,
  text,
}: {
  best: BestMatch
  /** The slot's: `Q1`, `Q4·2`. */
  name: string
  text: string
}): ReactElement {
  const isPhone = useTier() === 'phone'
  return (
    <View className="flex-row items-center gap-2">
      <Text size="xs" variant="secondary" className="min-w-0 flex-1">
        {bestLabel(best)}
      </Text>
      <Button
        variant="secondary"
        size="sm"
        accessibilityLabel={t('diagnostics:probe.sections.queries.view.copy', { name })}
        onPress={() => void copyText(text)}
        className={isPhone ? 'min-h-touch' : undefined}
      >
        <Text>{t('common:clipboard.copy')}</Text>
      </Button>
    </View>
  )
}

function SlotHead({ heading, figures }: { heading: string; figures: string }): ReactElement {
  return (
    <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
      <Heading level={3} size="sm">
        {`${heading}${LABEL_SLACK}`}
      </Heading>
      <Text size="xs" variant="muted">
        {`${figures}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}

/** Drawn, not left out, so a slot that wasn't there is told from one the screen forgot. */
function EmptySlot({
  heading,
  state,
  redundancy,
}: {
  heading: string
  state: 'absent' | 'notBuilt'
  redundancy: RedundancyLine | null
}): ReactElement {
  return (
    <View className="gap-1">
      <View className="flex-row flex-wrap items-baseline gap-x-2">
        <Heading level={3} size="sm" variant="muted">
          {`${heading}${LABEL_SLACK}`}
        </Heading>
        <Text size="sm" variant="muted" className="italic">
          {`${t(`diagnostics:probe.sections.queries.view.${state}`)}${LABEL_SLACK}`}
        </Text>
      </View>
      {redundancy === null ? null : <RedundancyText line={redundancy} />}
    </View>
  )
}

function FixedSlot({ block }: { block: FixedBlock }): ReactElement {
  const name = t(`diagnostics:probe.sections.queries.view.names.${block.slot}`)
  const heading = t('diagnostics:probe.sections.queries.view.heading', {
    name,
    heading: block.heading,
  })
  if (block.state !== 'live') {
    return <EmptySlot heading={heading} state={block.state} redundancy={block.redundancy} />
  }
  return (
    <View className="gap-1">
      <SlotHead
        heading={heading}
        figures={t('diagnostics:probe.sections.queries.view.tokens', { tokens: block.tokens })}
      />
      <View className={BOX_CLASS}>
        <QueryText text={block.text} />
      </View>
      <BestAndCopy best={block.best} name={name} text={block.text} />
      {block.note === null ? null : (
        <Text size="xs" variant="muted">
          {block.note}
        </Text>
      )}
      {block.redundancy === null ? null : <RedundancyText line={block.redundancy} />}
    </View>
  )
}

function EmittedSlot({ block }: { block: EmittedBlock }): ReactElement {
  const heading = t('diagnostics:probe.sections.queries.view.heading', {
    name: t('diagnostics:probe.sections.queries.view.names.emitted'),
    heading: block.heading,
  })
  if (block.state !== 'live') {
    return <EmptySlot heading={heading} state={block.state} redundancy={null} />
  }
  return (
    <View className="gap-1">
      <SlotHead
        heading={heading}
        figures={t('diagnostics:probe.sections.queries.view.emittedFigures', {
          n: block.count,
          most: block.max,
          tokens: block.tokens,
        })}
      />
      <View className={cn(BOX_CLASS, 'gap-3')}>
        {block.queries.map((query) => (
          <View key={query.index} className="flex-row gap-2">
            <Text size="sm" variant="muted">
              {`${query.ordinal}${LABEL_SLACK}`}
            </Text>
            <View className="min-w-0 flex-1 gap-1">
              <QueryText text={query.text} />
              <BestAndCopy
                best={query.best}
                name={t('diagnostics:probe.sections.queries.view.names.query', {
                  n: query.ordinal,
                })}
                text={query.text}
              />
              {query.redundancy === null ? null : <RedundancyText line={query.redundancy} />}
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

function ScanText({
  scan,
  view,
  onViewChange,
}: { scan: QueriesModel['scan'] } & Pick<
  QueriesSectionProps,
  'view' | 'onViewChange'
>): ReactElement {
  const isPhone = useTier() === 'phone'
  const label = t('diagnostics:probe.sections.queries.view.scan.label')
  if (scan.state !== 'present') {
    return <EmptySlot heading={label} state={scan.state} redundancy={null} />
  }
  return (
    <Disclosure
      label={label}
      summary={t('diagnostics:probe.sections.queries.view.scan.summary')}
      open={isExpanded(view, SCAN_KEY)}
      onToggle={() => onViewChange(toggleExpanded(view, SCAN_KEY))}
      isPhone={isPhone}
    >
      <Text size="xs" variant="muted">
        {t('diagnostics:probe.sections.queries.view.scan.about')}
      </Text>
      <JSONBlock
        text={scan.text}
        copyLabel={t('diagnostics:probe.sections.queries.view.copyScan')}
      />
    </Disclosure>
  )
}

/** What the turn asked retrieval for, slot by slot, then the text its keywords were matched in. */
export function QueriesSection({
  payload,
  view,
  onViewChange,
  notice,
}: QueriesSectionProps): ReactElement {
  const model = queriesModel(payload)
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      <View className="px-3 pb-4" style={GAP_ABOVE}>
        {notice}
        <View className="gap-4" style={GAP_ABOVE}>
          {model.fixed.map((block) => (
            <FixedSlot key={block.slot} block={block} />
          ))}
          <EmittedSlot block={model.emitted} />
          <ScanText scan={model.scan} view={view} onViewChange={onViewChange} />
        </View>
      </View>
    </ScrollView>
  )
}
