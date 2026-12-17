import { Fragment, type ReactElement } from 'react'
import { View } from 'react-native'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { LiveAgentId } from '@/lib/ai'
import { t } from '@/lib/i18n'

import type { DeleteImpact } from './profiles-panel-state'

/** `refused`: nothing written, since the stored assignments changed; the impact is redone. */
export type ProfileDeleteConfirmPhase = 'idle' | 'pending' | 'failed' | 'refused'

const ALERT_COPY = {
  failed: 'settings:profiles.delete.failed',
  refused: 'settings:profiles.delete.refused',
} as const

const agentLabelOf = (agent: LiveAgentId) => t(`settings:profiles.assignments.agent.${agent}`)

function impactLines({ stored, keptPicks, draftOnly }: DeleteImpact): string[] {
  const lines: string[] = []
  if (stored.length > 0) {
    lines.push(
      t('settings:profiles.delete.agents', {
        count: stored.length,
        agents: stored.map(agentLabelOf).join(', '),
      }),
    )
  }
  for (const { agent, profile } of keptPicks) {
    lines.push(t('settings:profiles.delete.keptPick', { agent: agentLabelOf(agent), profile }))
  }
  for (const { agent, backTo } of draftOnly) {
    lines.push(
      backTo === null
        ? t('settings:profiles.delete.draftOnlyUnset', { agent: agentLabelOf(agent) })
        : t('settings:profiles.delete.draftOnlyBack', {
            agent: agentLabelOf(agent),
            profile: backTo,
          }),
    )
  }
  if (lines.length === 0) lines.push(t('settings:profiles.delete.agentsNone'))
  return lines
}

/**
 * A line per Text, so each stays findable on its own, with bare breaks between: the accessible
 * description trims each Text's own text, which would run the lines together.
 */
export function DescriptionLines({ lines }: { lines: readonly string[] }): ReactElement {
  return (
    <>
      {lines.map((line, index) => (
        <Fragment key={line}>
          {index === 0 ? null : '\n\n'}
          <Text size="sm">{line}</Text>
        </Fragment>
      ))}
    </>
  )
}

/** app-settings.md → Agent profiles: the delete's confirm-with-impact. Props only. */
export function ProfileDeleteConfirm({
  open,
  onOpenChange,
  profileName,
  impact,
  phase,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  profileName: string
  /** `deleteImpactOf`'s: the stored rows it unsets, the unsaved picks it keeps and drops. */
  impact: DeleteImpact
  phase: ProfileDeleteConfirmPhase
  onDelete: () => void
}): ReactElement {
  const pending = phase === 'pending'
  function handleOpenChange(next: boolean) {
    // Escape and Android back land here too; a running delete can't be called back.
    if (!next && pending) return
    onOpenChange(next)
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent busy={pending}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('settings:profiles.delete.title', { name: profileName })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <DescriptionLines
              lines={[...impactLines(impact), t('settings:profiles.delete.consequence')]}
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        {phase === 'failed' || phase === 'refused' ? (
          <View role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
            <Text size="sm" className="text-danger">
              {t(ALERT_COPY[phase])}
            </Text>
          </View>
        ) : null}
        <AlertDialogFooter>
          {/* AlertDialogCancel: Radix focuses an AlertDialog through its Cancel as it opens. */}
          <AlertDialogCancel asChild>
            <Button variant="secondary" disabled={pending}>
              <Text>{t('cancel')}</Text>
            </Button>
          </AlertDialogCancel>
          {/* Plain button: AlertDialogAction also requests close, before the delete settles. */}
          <Button variant="destructive" loading={pending} onPress={onDelete}>
            <Text>{t('settings:profiles.delete.confirm')}</Text>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
