import { useId, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { useTier } from '@/hooks/use-tier'
import type { StoredCapture } from '@/lib/probe'
import type { ProbeView } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { FailedNotice } from './failed-notice'
import { QueriesSection } from './queries-section'
import { rankedTypes } from './ranked'
import { sectionTabElementId, SectionStrip } from './section-strip'
import { SelectedSection } from './selected-section'
import { TypeSection } from './type-section'

type CaptureSectionsProps = {
  capture: StoredCapture
  view: ProbeView
  onViewChange: (view: ProbeView) => void
}

function OpenSection({ capture, view, onViewChange }: CaptureSectionsProps) {
  const { payload } = capture
  const { section } = view
  // None at all for a good capture: a section may leave room around a notice that draws nothing.
  const failed = payload.failure_reason !== null
  if (section === 'selected') {
    return (
      <SelectedSection
        payload={payload}
        view={view}
        onViewChange={onViewChange}
        notice={failed ? <FailedNotice payload={payload} /> : undefined}
      />
    )
  }
  if (section === 'queries') {
    return (
      <QueriesSection
        payload={payload}
        view={view}
        onViewChange={onViewChange}
        notice={failed ? <FailedNotice payload={payload} /> : undefined}
      />
    )
  }
  const overTable = rankedTypes(payload).has(section)
  return (
    <TypeSection
      capture={capture}
      type={section}
      view={view}
      onViewChange={onViewChange}
      notice={failed ? <FailedNotice payload={payload} capped={overTable} /> : undefined}
    />
  )
}

/**
 * An open capture's seven sections, in the box of bounded height the host gives them (C9). The box
 * never scrolls: a table scrolls its rows, `Selected` and `Queries` scroll whole. Controlled: each
 * change is a whole new view, and `expanded` keeps the keys no section knows.
 */
export function CaptureSections({
  capture,
  view,
  onViewChange,
}: CaptureSectionsProps): ReactElement {
  const tier = useTier()
  // Per mount: two hubs can be on the stack.
  const panelId = useId()
  // Not `TabsContent`, whose `Tabs` root would have to come and go with the tier, remounting the
  // body.
  const panel =
    Platform.OS === 'web' && tier === 'desktop'
      ? ({
          role: 'tabpanel',
          id: panelId,
          'aria-labelledby': sectionTabElementId(panelId, view.section),
        } as const)
      : undefined
  return (
    <View className="min-h-0 flex-1">
      {/* The Select form is a bordered box: a gap keeps it off the line above. */}
      <View className={cn('px-3', tier !== 'desktop' && 'py-2')}>
        <SectionStrip
          value={view.section}
          onValueChange={(section) => onViewChange({ ...view, section })}
          panelId={panelId}
        />
      </View>
      <View testID="capture-section-body" className="min-h-0 flex-1 overflow-hidden" {...panel}>
        {/* Keyed, so another type's table starts at its own origin. */}
        <OpenSection key={view.section} capture={capture} view={view} onViewChange={onViewChange} />
      </View>
    </View>
  )
}
