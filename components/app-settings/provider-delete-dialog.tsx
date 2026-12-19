import {
  useLayoutEffect,
  useRef,
  type ComponentRef,
  type ReactElement,
  type RefObject,
} from 'react'
import { Platform, View } from 'react-native'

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

/**
 * A run and its failure belong to the confirm alone. `replacedConfirm`: a `blocked` result swapped
 * the blocker in, so it announces itself and takes focus, the pressed button gone with the confirm.
 */
export type ProviderDeleteDialogView =
  | (Extract<ProviderDeleteCopy, { kind: 'blocker' }> & { replacedConfirm: boolean })
  | (Extract<ProviderDeleteCopy, { kind: 'confirm' }> & { phase: ProviderDeleteDialogPhase })

// alert-dialog.md → Body text: several lines read as a list, one as a sentence.
function bodyLines(lines: readonly string[]): readonly string[] {
  return lines.length > 1 ? lines.map((line) => `• ${line}`) : lines
}

/** app-settings.md → Provider menu (⋯) → Remove: the blocker, or the confirm with impact. Props only. */
export function ProviderDeleteDialog({
  open,
  onOpenChange,
  view,
  returnFocusTo,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  view: ProviderDeleteDialogView
  /** Where focus goes as the dialog closes, ahead of its opener (overlays.md → Close focus). */
  returnFocusTo?: RefObject<unknown>
  onDelete: () => void
}): ReactElement {
  const pending = view.kind === 'confirm' && view.phase === 'pending'
  const replacedConfirm = view.kind === 'blocker' && view.replacedConfirm
  const okRef = useRef<ComponentRef<typeof AlertDialogCancel>>(null)
  // Native has no focus to move; the live region speaks there.
  useLayoutEffect(() => {
    if (Platform.OS === 'web' && replacedConfirm) okRef.current?.focus()
  }, [replacedConfirm])
  function handleOpenChange(next: boolean) {
    // Escape and Android back land here too; a running delete can't be called back.
    if (!next && pending) return
    onOpenChange(next)
  }

  const description = (
    <AlertDialogDescription>
      <DescriptionLines lines={bodyLines(view.lines)} />
    </AlertDialogDescription>
  )

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent busy={pending} returnFocusTo={returnFocusTo}>
        <AlertDialogHeader>
          <AlertDialogTitle>{view.title}</AlertDialogTitle>
          {replacedConfirm ? (
            <View role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
              {description}
            </View>
          ) : (
            description
          )}
        </AlertDialogHeader>
        {view.kind === 'confirm' && view.phase === 'failed' ? (
          <View role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
            <Text size="sm" className="text-danger">
              {t('settings:providers.delete.failed')}
            </Text>
          </View>
        ) : null}
        <AlertDialogFooter>
          {view.kind === 'blocker' ? (
            // AlertDialogCancel: Radix focuses an AlertDialog through its Cancel as it opens.
            <AlertDialogCancel asChild ref={okRef}>
              <Button>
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
