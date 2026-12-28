import { useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { JSONViewer } from '@/components/compounds/json-viewer'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Heading } from '@/components/ui/heading'
import { JSONBlock } from '@/components/ui/json-block'
import type { AutoFocusHandler } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { RankerParams } from '@/lib/retrieval'
import { cn } from '@/lib/utils'

import { TONE_CLASS } from './score-cells'
import { resultLabel, resultTone } from './score-columns'
import type { ScoreRow } from './score-rows'
import { explainScore, type ScoreExplanation, type ScoreStep } from './score-steps'
import { whatOf } from './selected-model'
import { whatLabel } from './type-label'
import { formatScore } from '../../format'

type Opened = { row: ScoreRow; ranker: RankerParams; revived: boolean }

type RowSheetProps = {
  /** Null is closed. */
  row: ScoreRow | null
  ranker: RankerParams
  revived: boolean
  onClose: () => void
  onCloseAutoFocus?: AutoFocusHandler
}

// Two title lines hold this many of the widest characters on a 320 px phone; a longer name may be
// cut there, and is said again whole in the body.
const TITLE_HOLDS = 24

type LineProps = { words: string; effect?: string; value: string; strong?: boolean }

function Line({ words, effect, value, strong = false }: LineProps): ReactElement {
  const weight = strong && 'font-semibold'
  return (
    <View role="listitem" className="flex-row items-baseline gap-3">
      <Text size="sm" className={cn('min-w-0 flex-1', weight)}>
        {words}
      </Text>
      {effect !== undefined ? (
        <Text size="sm" variant="secondary" className="shrink-0">
          {`${effect}${LABEL_SLACK}`}
        </Text>
      ) : null}
      <Text size="sm" className={cn('min-w-14 shrink-0 text-right', weight)}>
        {`${value}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <View className="gap-2">
      <Heading level={3} size="xs" variant="muted" className="uppercase tracking-wide">
        {title}
      </Heading>
      {children}
    </View>
  )
}

function stepLine(step: ScoreStep): LineProps {
  const value = formatScore(step.running)
  switch (step.kind) {
    case 'blend':
      return { words: t('diagnostics:probe.sections.sheet.steps.blend'), value }
    case 'decay': {
      const count = step.chaptersOld
      const words =
        step.pinSignal > 0
          ? t('diagnostics:probe.sections.sheet.steps.decayPinned', {
              count,
              pin: formatScore(step.pinSignal),
            })
          : t('diagnostics:probe.sections.sheet.steps.decay', { count })
      return { words, effect: `× ${formatScore(step.factor)}`, value }
    }
    case 'pin':
      return {
        words: t('diagnostics:probe.sections.sheet.steps.pin', {
          pin: formatScore(step.pinSignal),
        }),
        effect: `× ${formatScore(step.factor)}`,
        value,
      }
    case 'keyword':
      return {
        words: t('diagnostics:probe.sections.sheet.steps.keyword'),
        effect: `+ ${formatScore(step.boost)}`,
        value,
      }
    case 'revivalFloor':
      return {
        words: t('diagnostics:probe.sections.sheet.steps.revivalFloor', {
          value: formatScore(step.tauRevive),
        }),
        effect: `≥ ${formatScore(step.floor)}`,
        value,
      }
    case 'chapterBoost':
      return {
        words: t('diagnostics:probe.sections.sheet.steps.chapterBoost'),
        effect: `× ${formatScore(step.factor)}`,
        value,
      }
  }
}

type Diversity = NonNullable<ScoreExplanation['diversity']>

/** Signed as it moves the score: a negative penalty raised it. */
function penaltyText(penalty: number): string {
  const size = formatScore(Math.abs(penalty))
  if (size === '0.00') return size
  return `${penalty > 0 ? '−' : '+'} ${size}`
}

/** Three digits, or up to six: a score that fell under the minimum never reads as the minimum. */
function besideMinimum({ after, minimum }: Diversity): { after: string; minimum: string } {
  for (const digits of after < minimum ? [3, 4, 5, 6] : []) {
    const worded = (value: number) => (digits === 3 ? formatScore(value, 3) : value.toFixed(digits))
    const cut = Math.floor(after * 10 ** digits) / 10 ** digits
    const told = [after, cut].map(worded).find((text) => text !== worded(minimum))
    if (told !== undefined) return { after: told, minimum: worded(minimum) }
  }
  return { after: formatScore(after, 3), minimum: formatScore(minimum, 3) }
}

function Steps({ why }: { why: ScoreExplanation }): ReactElement {
  const title = t('diagnostics:probe.sections.sheet.steps.title')
  return (
    <Part title={title}>
      <View role="list" aria-label={title} className="gap-1">
        {why.steps.map((step) => (
          <Line key={step.kind} {...stepLine(step)} />
        ))}
        <Line
          words={t('diagnostics:probe.sections.sheet.steps.score')}
          value={formatScore(why.finalScore)}
          strong
        />
      </View>
      {why.commonKnowledge ? (
        <Text size="sm" variant="secondary">
          {t('diagnostics:probe.sections.sheet.commonKnowledge')}
        </Text>
      ) : null}
    </Part>
  )
}

function DiversityPart({ diversity }: { diversity: Diversity | null }): ReactElement {
  const title = t('diagnostics:probe.sections.sheet.diversity.title')
  if (diversity === null) {
    return (
      <Part title={title}>
        <Text size="sm">{t('diagnostics:probe.sections.sheet.diversity.cut')}</Text>
      </Part>
    )
  }
  const { after, minimum } = besideMinimum(diversity)
  return (
    <Part title={title}>
      <View role="list" aria-label={title} className="gap-1">
        <Line
          words={t('diagnostics:probe.sections.sheet.diversity.scaling')}
          effect={`× ${formatScore(diversity.scale)}`}
          value={formatScore(diversity.scaled)}
        />
        <Line
          words={t('diagnostics:probe.sections.sheet.diversity.penalty')}
          value={penaltyText(diversity.penalty)}
        />
        <Line
          words={t('diagnostics:probe.sections.sheet.diversity.after')}
          effect={t('diagnostics:probe.sections.sheet.diversity.minimum', { value: minimum })}
          value={after}
          strong
        />
        <Line
          words={t('diagnostics:probe.sections.sheet.diversity.rank')}
          value={String(diversity.rank)}
        />
      </View>
    </Part>
  )
}

function Priced({ priced }: { priced: ScoreExplanation['priced'] }): ReactElement {
  return (
    <Part title={t('diagnostics:probe.sections.sheet.priced.title')}>
      {priced === null ? (
        <Text size="sm">{t('diagnostics:probe.sections.sheet.priced.never')}</Text>
      ) : (
        <View>
          <Text size="sm">
            {t('diagnostics:probe.sections.sheet.priced.tokens', { count: priced.tokens })}
          </Text>
          <JSONBlock text={priced.text} />
        </View>
      )}
    </Part>
  )
}

function RowSheetBody({ row, ranker, revived }: Opened): ReactElement {
  const why = explainScore(row, ranker, revived)
  const name = row.captured.display_name
  const longName = name.length > TITLE_HOLDS
  const what = whatLabel(whatOf(row))
  const tone = resultTone(why.result)
  return (
    <View className="gap-5 py-3">
      {longName || what !== null ? (
        <View className="gap-1">
          {longName ? <Text size="sm">{name}</Text> : null}
          {/* Under the title, not in it: the title names the dialog. */}
          {what === null ? null : (
            <Text size="sm" variant="secondary">
              {what}
            </Text>
          )}
        </View>
      ) : null}
      <Steps why={why} />
      <DiversityPart diversity={why.diversity} />
      <Part title={t('diagnostics:probe.sections.sheet.result')}>
        <Text size="sm" className={tone === null ? undefined : TONE_CLASS[tone]}>
          {resultLabel(why.result)}
        </Text>
        {why.exempted !== null ? (
          <Text size="sm">
            {t('diagnostics:probe.sections.sheet.exempted', {
              value: formatScore(why.exempted.tauRevive),
            })}
          </Text>
        ) : null}
        {why.behindOneUnder ? (
          <Text size="sm">{t('diagnostics:probe.sections.sheet.behindOneUnder')}</Text>
        ) : null}
      </Part>
      <Priced priced={why.priced} />
    </View>
  )
}

/** The row last opened: the Sheet is still on screen for its exit once the host's row is null. */
function useHeldThroughExit(opened: Opened | null): Opened | null {
  const [held, setHeld] = useState(opened)
  if (
    opened !== null &&
    (held === null ||
      held.row !== opened.row ||
      held.ranker !== opened.ranker ||
      held.revived !== opened.revived)
  ) {
    setHeld(opened)
  }
  return opened ?? held
}

/** A row's score worked step by step, and the text the ranker priced. */
export function RowSheet({
  row,
  ranker,
  revived,
  onClose,
  onCloseAutoFocus,
}: RowSheetProps): ReactElement {
  const held = useHeldThroughExit(row === null ? null : { row, ranker, revived })
  if (held === null) return <></>
  return (
    <JSONViewer
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={held.row.captured.display_name}
      editHint={false}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <RowSheetBody {...held} />
    </JSONViewer>
  )
}
