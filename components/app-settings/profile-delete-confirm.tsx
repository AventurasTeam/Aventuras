import type { ReactElement } from 'react'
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

import type { DeleteDraftOnlyRow, DeleteKeptPick } from './profiles-panel-state'

export type ProfileDeleteConfirmPhase = 'idle' | 'pending' | 'failed'

const agentLabelOf = (agent: LiveAgentId) => t(`settings:profiles.assignments.agent.${agent}`)

function impactLines(
  agents: readonly LiveAgentId[],
  keptPicks: readonly DeleteKeptPick[],
  draftOnly: readonly DeleteDraftOnlyRow[],
): string[] {
  const lines: string[] = []
  if (agents.length > 0) {
    lines.push(
      t('settings:profiles.delete.agents', {
        count: agents.length,
        agents: agents.map(agentLabelOf).join(', '),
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

/** app-settings.md → Agent profiles: the delete's confirm-with-impact. Props only. */
export function ProfileDeleteConfirm({
  open,
  onOpenChange,
  profileName,
  agents,
  keptPicks,
  draftOnly,
  phase,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  profileName: string
  /** Agents whose stored assignment the delete unsets, already filtered to live agents. */
  agents: readonly LiveAgentId[]
  /** Stored rows whose unsaved pick of another profile stays through the delete. */
  keptPicks: readonly DeleteKeptPick[]
  /** Rows only the unsaved Assignments draft gives the profile; the delete drops that pick. */
  draftOnly: readonly DeleteDraftOnlyRow[]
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
            {impactLines(agents, keptPicks, draftOnly).map((line, index) => (
              <Text key={line} size="sm">
                {index === 0 ? line : `\n\n${line}`}
              </Text>
            ))}
            <Text size="sm">{`\n\n${t('settings:profiles.delete.consequence')}`}</Text>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {phase === 'failed' ? (
          <View role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
            <Text size="sm" className="text-danger">
              {t('settings:profiles.delete.failed')}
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
