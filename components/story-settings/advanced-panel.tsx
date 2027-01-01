import { useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { JSONViewer } from '@/components/compounds/json-viewer'
import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { Story } from '@/lib/db'
import { shownStoryTitle, t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import type { BranchLine } from './use-branch-line'

export type AdvancedPanelProps = {
  /** The stories row; settings and definition show as stored, not as the panels parse them. */
  story: Pick<Story, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'settings' | 'definition'>
  branchLine: BranchLine
  /** The tab is shown and the screen focused; the raw viewer closes when it turns false. */
  active: boolean
}

/** `at` is unix ms. */
function timeLabel(at: number): string {
  return t('relativeTime.dateWithYear', { date: new Date(at) })
}

function currentBranchLabel(current: Extract<BranchLine, { status: 'ready' }>['current']): string {
  if (current === null) return t('storySettings:advanced.noBranch')
  return t('storySettings:advanced.branchLine', {
    name: current.name,
    entries: t('storySettings:advanced.entries', { count: current.entries }),
    chapters: t('storySettings:advanced.chapters', { count: current.chapters }),
  })
}

/** Both branch rows' values: they come from one read, so they wait and fail together. */
function branchValues(line: BranchLine): { current: string; count: string } {
  switch (line.status) {
    case 'loading': {
      const reading = t('storySettings:advanced.branchLoading')
      return { current: reading, count: reading }
    }
    case 'failed': {
      const unavailable = t('storySettings:advanced.branchUnavailable')
      return { current: unavailable, count: unavailable }
    }
    case 'ready':
      return {
        current: currentBranchLabel(line.current),
        count: t('storySettings:advanced.branchCount', { count: line.branches }),
      }
  }
}

function ValueRow({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}) {
  return (
    <FormRow label={label}>
      <Text size="sm" selectable className={cn('py-2', className)}>
        {value}
      </Text>
    </FormRow>
  )
}

/** Story Settings → Advanced: what the story is, read-only. */
export function AdvancedPanel({ story, branchLine, active }: AdvancedPanelProps): ReactElement {
  const [viewing, setViewing] = useState(false)
  // Closed, not hidden with `active`: hidden, the viewer would come back by itself with the tab.
  if (viewing && !active) setViewing(false)
  // touch.md → Touch-target floor.
  const buttonClass = useTier() === 'phone' ? 'h-touch' : undefined
  const branch = branchValues(branchLine)

  return (
    // No gap here: the closed viewer's root still draws a View, which one would space out.
    <View testID="advanced-panel">
      <View className="gap-4">
        <View className="gap-0.5">
          <Heading level={3}>{t('storySettings:advanced.heading')}</Heading>
          <Text size="sm" variant="muted">
            {t('storySettings:advanced.intro')}
          </Text>
        </View>
        <ValueRow
          label={t('storySettings:advanced.storyId')}
          value={story.id}
          className="font-mono"
        />
        <ValueRow label={t('storySettings:advanced.created')} value={timeLabel(story.createdAt)} />
        <ValueRow
          label={t('storySettings:advanced.settingsChanged')}
          value={timeLabel(story.updatedAt)}
        />
        <ValueRow label={t('storySettings:advanced.currentBranch')} value={branch.current} />
        <ValueRow label={t('storySettings:advanced.branches')} value={branch.count} />
        <FormRow
          label={t('storySettings:advanced.diagnostics')}
          hint={t('storySettings:advanced.viewRawHint')}
        >
          <View className="flex-row flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              className={buttonClass}
              onPress={() => setViewing(true)}
            >
              <Text>{`${t('storySettings:advanced.viewRaw')}${LABEL_SLACK}`}</Text>
            </Button>
          </View>
        </FormRow>
      </View>
      <JSONViewer
        open={viewing}
        onOpenChange={setViewing}
        name={shownStoryTitle(story.title)}
        data={{ settings: story.settings, definition: story.definition }}
      />
    </View>
  )
}
