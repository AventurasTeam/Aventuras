import type { ReactElement } from 'react'

import { Disclosure } from '@/components/compounds/disclosure'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'

import type { KeywordMatchLine } from './keyword-matches'

/** "2 seated · 1 cut", without a part that would say zero. */
function summaryOf(lines: readonly KeywordMatchLine[]): string {
  const seated = lines.filter((line) => line.seated).length
  const cut = lines.length - seated
  return [
    ...(seated === 0 ? [] : [t('diagnostics:probe.sections.keyword.seatedCount', { n: seated })]),
    ...(cut === 0 ? [] : [t('diagnostics:probe.sections.keyword.cutCount', { n: cut })]),
  ].join(' · ')
}

function MatchLine({ line }: { line: KeywordMatchLine }): ReactElement {
  const variant = line.seated ? 'default' : 'muted'
  const details = [
    line.seated
      ? t('diagnostics:probe.sections.keyword.seated')
      : t('diagnostics:probe.sections.keyword.cut'),
    t('diagnostics:probe.sections.keyword.tokens', { count: line.tokens }),
    t('diagnostics:probe.sections.keyword.priority', { n: line.priority }),
    ...(line.terms.length === 0 ? [] : [line.terms.join(', ')]),
  ]
  return (
    <Text size="xs" variant={variant}>
      <Text size="xs" variant={variant} className="font-medium">
        {line.name}
      </Text>
      {` · ${details.join(' · ')}`}
    </Text>
  )
}

/** The rows a keyword hit matched, seated or cut: no table row says either. Nothing with none. */
export function KeywordMatchesBlock({
  lines,
  inCapture = false,
  open,
  onToggle,
}: {
  lines: readonly KeywordMatchLine[]
  /** Says in the heading that the seats are the captured ones: a refused type has no result. */
  inCapture?: boolean
  open: boolean
  onToggle: () => void
}): ReactElement | null {
  const isPhone = useTier() === 'phone'
  if (lines.length === 0) return null
  return (
    <Disclosure
      label={
        inCapture
          ? t('diagnostics:probe.sections.keyword.titleInCapture')
          : t('diagnostics:probe.sections.keyword.title')
      }
      summary={summaryOf(lines)}
      open={open}
      onToggle={onToggle}
      isPhone={isPhone}
    >
      {lines.map((line) => (
        <MatchLine key={line.key} line={line} />
      ))}
    </Disclosure>
  )
}
