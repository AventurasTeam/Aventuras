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
import type { SwapPreflightState } from '@/hooks/use-swap-preflight'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { swapResumeDisabledReason } from './swap-preflight-copy'
import { SwapPreflightNotice } from './swap-preflight-notice'

type SwapResumeDialogProps = {
  open: boolean
  targetModelName: string
  /** The marker target's open-time check; `Resume` runs only once it reads resolvable. */
  preflight: SwapPreflightState
  /** The story's last staging failure, shown while the target is resolvable. */
  lastError: string | null
  onResume: () => void
  onCancelSwap: () => void
  /** Dismiss without deciding. Both other actions can fail, so the modal needs
   *  an exit that cannot — the memory state it reports stays visible on the pill. */
  onLater: () => void
}

export function SwapResumeDialog({
  open,
  targetModelName,
  preflight,
  lastError,
  onResume,
  onCancelSwap,
  onLater,
}: SwapResumeDialogProps) {
  const resumeBlockedBy = swapResumeDisabledReason(preflight)
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onLater()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('storySettings:swap.resumeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('storySettings:swap.resumeBody', { model: targetModelName })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <SwapPreflightNotice preflight={preflight} lastError={lastError} />
        <AlertDialogFooter className={Platform.select({ web: 'sm:justify-between' })}>
          <AlertDialogCancel asChild>
            <Button testID="swap-resume-later" variant="ghost">
              <Text>{t('storySettings:swap.resumeLater')}</Text>
            </Button>
          </AlertDialogCancel>
          <View
            className={cn('flex flex-col-reverse gap-2', Platform.select({ web: 'sm:flex-row' }))}
          >
            <Button testID="swap-cancel-swap" variant="destructive" onPress={onCancelSwap}>
              <Text>{t('storySettings:swap.cancelSwap')}</Text>
            </Button>
            <Button
              testID="swap-resume"
              variant="primary"
              disabled={resumeBlockedBy != null}
              disabledReason={resumeBlockedBy}
              onPress={onResume}
            >
              <Text>{t('storySettings:swap.resume')}</Text>
            </Button>
          </View>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export type { SwapResumeDialogProps }
