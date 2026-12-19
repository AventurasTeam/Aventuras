import { useEffect, useRef, type ReactElement, type ReactNode } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { KeyboardInsetColumn } from '@/components/ui/keyboard-inset-column'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

const DOTS = [1, 2, 3, 4] as const

export type OnboardingShellProps = {
  step: 1 | 2 | 3 | 4
  children: ReactNode
  onPrimary: () => void
  primaryDisabled?: boolean
  /** The primary shows busy and takes no press. */
  pending?: boolean
  onSkip: () => void
  /** Absent on Step 1, which has no Back. */
  onBack?: () => void
  /** Holds Skip, Back and the primary. */
  exitsDisabled?: boolean
  error?: string | null
}

function dotClass(dot: number, step: number): string {
  if (dot === step) return 'border-fg-primary bg-fg-primary'
  if (dot < step) return 'border-fg-muted bg-fg-muted'
  return 'border-border-strong bg-transparent'
}

// A focused footer control that disables or unmounts drops focus on <body> (web): hand it to the
// card, which stays mounted. Focus anywhere else is left alone.
function reclaimLostFocus(card: View | null): void {
  if (Platform.OS !== 'web') return
  const active = document.activeElement
  const node = card as unknown as HTMLElement | null
  if (active === null || active === document.body) node?.focus()
}

export function OnboardingShell({
  step,
  children,
  onPrimary,
  primaryDisabled = false,
  pending = false,
  onSkip,
  onBack,
  exitsDisabled = false,
  error = null,
}: OnboardingShellProps): ReactElement {
  const insets = useSafeAreaInsets()
  const isPhone = useTier() === 'phone'
  const hasError = error !== null && error !== ''
  const cardRef = useRef<View>(null)
  const hasBack = onBack !== undefined
  const hadBack = useRef(hasBack)
  const primaryLabel = step === 4 ? t('onboarding:shell.finish') : t('onboarding:shell.next')

  useEffect(() => {
    if (pending || exitsDisabled) reclaimLostFocus(cardRef.current)
  }, [pending, exitsDisabled])

  // On Back's removal alone: a mount without Back has dropped no focus.
  useEffect(() => {
    const backRemoved = hadBack.current && !hasBack
    hadBack.current = hasBack
    if (backRemoved) reclaimLostFocus(cardRef.current)
  }, [hasBack])

  return (
    // Around the whole stack: the native column is flex-1, and a centred card has no fixed height.
    <KeyboardInsetColumn>
      <View
        className={cn('flex-1', isPhone ? 'bg-bg-base' : 'bg-bg-sunken')}
        style={{
          paddingTop: insets.top,
          paddingRight: insets.right,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
        }}
      >
        <View className={cn('flex-1', !isPhone && 'items-center justify-center p-6')}>
          <View
            ref={cardRef}
            testID="onboarding-card"
            tabIndex={Platform.OS === 'web' ? -1 : undefined}
            className={cn(
              'bg-bg-base web:outline-none',
              isPhone
                ? 'flex-1'
                : 'max-h-full w-full max-w-[560px] rounded-lg border border-border shadow-lg shadow-black/5',
            )}
          >
            <View
              className={cn(
                'items-center gap-2.5 border-b border-border',
                isPhone ? 'px-5 py-4' : 'px-9 py-7',
              )}
            >
              <Heading level={1} className="text-center">
                {t('onboarding:shell.title')}
              </Heading>
              <View className="flex-row items-center gap-2">
                <View aria-hidden className="flex-row gap-1.5">
                  {DOTS.map((dot) => (
                    <View
                      key={dot}
                      className={cn('size-2.5 rounded-full border', dotClass(dot, step))}
                    />
                  ))}
                </View>
                {/* Always mounted, its text swapped on a step change: a polite region announces the
                    new step, which no focus move does when Next stays mounted. */}
                <View
                  role="status"
                  aria-live="polite"
                  // Android may flatten a layout-only view away, and its live region with it.
                  collapsable={false}
                >
                  <Text size="xs" variant="muted">
                    {t('onboarding:shell.progress', { step })}
                  </Text>
                </View>
              </View>
            </View>
            <ScrollView
              className={isPhone ? 'flex-1' : undefined}
              contentContainerClassName={isPhone ? 'px-5 py-4' : 'px-9 py-7'}
              // Without this the first tap after typing is eaten closing the keyboard.
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
            {/* Mounted before an error: Android announces a live region's change, not a new node. */}
            <View
              role="alert"
              aria-live="assertive"
              // Android may flatten a layout-only view away, and its live region with it.
              collapsable={false}
              className={cn(hasError && (isPhone ? 'px-5 pb-3' : 'px-9 pb-3'))}
            >
              {hasError ? (
                <Text size="sm" className="text-danger">
                  {error}
                </Text>
              ) : null}
            </View>
            <View
              className={cn(
                'flex-row items-center border-t border-border',
                isPhone ? 'gap-2 px-4 py-3' : 'gap-2.5 px-6 py-3.5',
              )}
            >
              <Button variant="ghost" size="sm" onPress={onSkip} disabled={exitsDisabled}>
                <Text>{t('onboarding:shell.skip')}</Text>
              </Button>
              <View className="flex-1" />
              {onBack ? (
                <Button variant="secondary" size="sm" onPress={onBack} disabled={exitsDisabled}>
                  <Text>{t('onboarding:shell.back')}</Text>
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                onPress={onPrimary}
                disabled={primaryDisabled || exitsDisabled}
                loading={pending}
                // Unlabelled, Android keeps reading "busy" once the load ends.
                accessibilityLabel={primaryLabel}
              >
                <Text>{primaryLabel}</Text>
              </Button>
            </View>
          </View>
        </View>
      </View>
    </KeyboardInsetColumn>
  )
}
