import { useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import type { SettingsResetOutcome } from '@/lib/boot'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { getDatabaseFileRevealAction } from '@/lib/recovery'
import { cn } from '@/lib/utils'

type SettingsRecoveryScreenProps = {
  /** Resolves `ready` once the defaults read back, `still-unreadable` when they don't. */
  onReset: () => Promise<SettingsResetOutcome>
}

type ResetStatus = 'idle' | 'pending' | 'failed'

// Pre-Router boot surface (not a ScreenShell): rendered from app/_layout when
// app_settings config fails to parse. Reset is always available; Open file is
// desktop-only (feature-detected on the Electron bridge — no path on Android).
export function SettingsRecoveryScreen({ onReset }: SettingsRecoveryScreenProps) {
  const insets = useSafeAreaInsets()
  const revealDbFile = getDatabaseFileRevealAction()
  const [status, setStatus] = useState<ResetStatus>('idle')
  const pending = status === 'pending'

  const reset = () => {
    if (pending) return
    setStatus('pending')
    // A reset that reads back swaps this screen out from the root, so only a failure lands here.
    void onReset().then(
      (outcome) => {
        if (outcome === 'still-unreadable') setStatus('failed')
      },
      (error: unknown) => {
        logger.error('bootstrap.settings_reset_failed', {
          error: error instanceof Error ? error.message : String(error),
        })
        setStatus('failed')
      },
    )
  }

  return (
    <View
      className="flex-1 bg-bg-base"
      style={{
        paddingTop: insets.top,
        paddingRight: insets.right,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
      }}
    >
      <View className="flex-1 items-center justify-center gap-4 p-6">
        <Text size="lg" className="font-semibold">
          {t('recovery.title')}
        </Text>
        <Text variant="muted" className="max-w-[400px] text-center">
          {t('recovery.body')}
        </Text>
        <View className="w-full max-w-[320px] gap-3">
          {revealDbFile ? (
            <Button variant="secondary" onPress={() => void revealDbFile()}>
              <Text>{t('recovery.openFile')}</Text>
            </Button>
          ) : null}
          <Button variant="destructive" loading={pending} onPress={reset}>
            <Text>{pending ? t('recovery.resetting') : t('recovery.resetSettings')}</Text>
          </Button>
          {/* Mounted before a failure: Android announces a live region's change, not a new node,
              and maps role="alert" to no live region. Empty, it cancels the stack's gap. */}
          <View
            role="alert"
            aria-live="assertive"
            // Android may flatten a layout-only view away, and its live region with it.
            collapsable={false}
            className={cn(status !== 'failed' && '-mt-3')}
          >
            {status === 'failed' ? (
              <Text size="sm" className="text-center text-danger">
                {t('recovery.resetFailed')}
              </Text>
            ) : null}
          </View>
          <Text variant="muted" size="xs" className="text-center">
            {t('recovery.resetWarning')}
          </Text>
        </View>
      </View>
    </View>
  )
}

export type { SettingsRecoveryScreenProps }
