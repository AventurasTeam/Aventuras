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
import type { ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'

import type { ResetDialogCopy } from './reset-profiles-copy'

function typeName(type: ProviderInstance['type']): string {
  return t(`settings:providers.types.${type}`)
}

function bodyLines(copy: ResetDialogCopy): string[] {
  const discarded = t('settings:profiles.reset.discarded', { count: copy.profileCount })
  switch (copy.kind) {
    case 'with-defaults':
      return [
        discarded,
        t('settings:profiles.reset.assignmentsReplaced'),
        t('settings:profiles.reset.source', { type: typeName(copy.providerType) }),
        ...(copy.seedsWithoutModel
          ? [t('settings:profiles.reset.seedsWithoutModel', { type: typeName(copy.providerType) })]
          : []),
      ]
    case 'no-defaults':
      return [
        discarded,
        t('settings:profiles.reset.noDefaults', { type: typeName(copy.providerType) }),
        t('settings:profiles.reset.narrativeStartsOver'),
      ]
    case 'no-default-provider':
      return [
        discarded,
        t('settings:profiles.reset.noDefaultProvider'),
        t('settings:profiles.reset.narrativeStartsOver'),
      ]
  }
}

/** `refused`: nothing written, since the profiles or default provider changed; the copy is redone. */
export type ResetProfilesDialogPhase = 'idle' | 'pending' | 'failed' | 'refused'

const ALERT_COPY = {
  failed: 'settings:profiles.reset.failed',
  refused: 'settings:profiles.reset.refused',
} as const

/**
 * app-settings.md → Reset Profiles to defaults. Props only: the host passes the copy, live until a
 * reset starts.
 */
export function ResetProfilesDialog({
  open,
  onOpenChange,
  copy,
  phase,
  onReset,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  copy: ResetDialogCopy
  phase: ResetProfilesDialogPhase
  onReset: () => void
}): ReactElement {
  const pending = phase === 'pending'
  function handleOpenChange(next: boolean) {
    // Escape and Android back land here too; a running reset can't be called back.
    if (!next && pending) return
    onOpenChange(next)
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent busy={pending}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('settings:profiles.reset.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {bodyLines(copy).map((line, index) => (
              <Text key={line} size="sm">
                {index === 0 ? line : `\n\n${line}`}
              </Text>
            ))}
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
          {/* Plain button: AlertDialogAction also requests close, before the reset settles. */}
          <Button variant="destructive" loading={pending} onPress={onReset}>
            <Text>{t('settings:profiles.reset.confirm')}</Text>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
