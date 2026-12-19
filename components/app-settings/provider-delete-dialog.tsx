import type { ReactElement, RefObject } from 'react'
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
import { t } from '@/lib/i18n'

import { DescriptionLines } from './profile-delete-confirm'
import type { ProviderDeleteCopy } from './provider-delete-copy'

export type ProviderDeleteDialogPhase = 'idle' | 'pending' | 'failed'

// alert-dialog.md → Body text: several lines read as a list, one as a sentence.
function bodyLines(lines: readonly string[]): readonly string[] {
  return lines.length > 1 ? lines.map((line) => `• ${line}`) : lines
}

/** app-settings.md → Provider menu (⋯) → Remove: the blocker, or the confirm with impact. Props only. */
export function ProviderDeleteDialog({
  open,
  onOpenChange,
  copy,
  phase,
  returnFocusTo,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  copy: ProviderDeleteCopy
  phase: ProviderDeleteDialogPhase
  /** Where focus goes as the dialog closes, ahead of its opener (overlays.md → Close focus). */
  returnFocusTo?: RefObject<unknown>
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
      <AlertDialogContent busy={pending} returnFocusTo={returnFocusTo}>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>
            <DescriptionLines lines={bodyLines(copy.lines)} />
          </AlertDialogDescription>
        </AlertDialogHeader>
        {phase === 'failed' ? (
          <View role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
            <Text size="sm" className="text-danger">
              {t('settings:providers.delete.failed')}
            </Text>
          </View>
        ) : null}
        <AlertDialogFooter>
          {copy.kind === 'blocker' ? (
            // AlertDialogCancel: Radix focuses an AlertDialog through its Cancel as it opens.
            <AlertDialogCancel asChild>
              <Button disabled={pending}>
                <Text>{t('settings:providers.delete.ok')}</Text>
              </Button>
            </AlertDialogCancel>
          ) : (
            <>
              <AlertDialogCancel asChild>
                <Button variant="secondary" disabled={pending}>
                  <Text>{t('cancel')}</Text>
                </Button>
              </AlertDialogCancel>
              {/* Plain button: AlertDialogAction also requests close, before the delete settles. */}
              <Button variant="destructive" loading={pending} onPress={onDelete}>
                <Text>{t('settings:providers.delete.confirm')}</Text>
              </Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
