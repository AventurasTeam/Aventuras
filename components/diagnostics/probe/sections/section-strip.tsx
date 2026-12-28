import { type ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Select } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Text, TextClassContext } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'
import type { ProbeSectionId } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { typeLabel } from './type-label'

export type SectionMark = {
  kind: 'approximate' | 'refused'
  /** The mark's words, spoken on the strip and shown in the Select's option. */
  label: string
}
export type SectionMarks = Partial<Record<ProbeSectionId, SectionMark>>

export const SECTION_IDS: readonly ProbeSectionId[] = ['selected', 'queries', ...RETRIEVAL_TYPES]

const MARK_GLYPH: Readonly<Record<SectionMark['kind'], { glyph: string; className: string }>> = {
  approximate: { glyph: '≈', className: 'text-warning' },
  refused: { glyph: '✕', className: 'text-danger' },
}

export function sectionLabel(id: ProbeSectionId): string {
  if (id === 'selected') return t('diagnostics:probe.sections.strip.selected')
  if (id === 'queries') return t('diagnostics:probe.sections.strip.queries')
  return typeLabel(id)
}

/** The id of a section's trigger in the strip form, which names the panel. */
export function sectionTabElementId(panelId: string, id: ProbeSectionId): string {
  return `${panelId}-${id}`
}

function Mark({ mark }: { mark: SectionMark }) {
  const { glyph, className } = MARK_GLYPH[mark.kind]
  return (
    // Not flattened by Fabric, and no focus stop of its own: the tab's name reads the label.
    <View collapsable={false} role="img" aria-label={mark.label}>
      {/* A tab trigger's text class (its weight, its hover recolour) must not reach the mark. */}
      <TextClassContext.Provider value={undefined}>
        <Text aria-hidden size="sm" className={cn('font-bold', className)}>
          {glyph}
        </Text>
      </TextClassContext.Provider>
    </View>
  )
}

function optionLabel(id: ProbeSectionId, mark: SectionMark | undefined): string {
  return [sectionLabel(id), ...(mark === undefined ? [] : [mark.label])].join(' · ')
}

/**
 * An open capture's seven sections: a strip on desktop, a dropdown Select below it
 * (tabs.md → Tab-strip overflow rule). Controlled, and it draws no panel: the caller does, outside
 * this component, or a tier change would remount it.
 */
export function SectionStrip({
  value,
  onValueChange,
  marks,
  panelId,
}: {
  value: ProbeSectionId
  onValueChange: (id: ProbeSectionId) => void
  marks?: SectionMarks
  /** The id of the element the caller gives `role="tabpanel"`. */
  panelId: string
}): ReactElement {
  const tier = useTier()
  const label = t('diagnostics:probe.sections.strip.label')

  const open = (next: string) => {
    const id = SECTION_IDS.find((candidate) => candidate === next)
    if (id !== undefined) onValueChange(id)
  }

  if (tier !== 'desktop') {
    return (
      <Select
        mode="dropdown"
        size="sm"
        label={label}
        value={value}
        onValueChange={open}
        className={tier === 'phone' ? 'min-h-touch' : undefined}
        options={SECTION_IDS.map((id) => ({ value: id, label: optionLabel(id, marks?.[id]) }))}
      />
    )
  }

  return (
    <Tabs value={value} onValueChange={open}>
      <TabsList aria-label={label}>
        {SECTION_IDS.map((id) => {
          const mark = marks?.[id]
          return (
            <TabsTrigger
              key={id}
              value={id}
              id={sectionTabElementId(panelId, id)}
              aria-controls={panelId}
            >
              <Text>{`${sectionLabel(id)}${LABEL_SLACK}`}</Text>
              {mark !== undefined ? <Mark mark={mark} /> : null}
            </TabsTrigger>
          )
        })}
      </TabsList>
    </Tabs>
  )
}
