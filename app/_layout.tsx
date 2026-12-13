import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { PortalHost } from '@rn-primitives/portal'
import { QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { useEffect, type ReactElement, type ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider, useResizeMode } from 'react-native-keyboard-controller'
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context'

import { ChapterOverlaysHost } from '@/components/chapters/chapter-overlays-host'
import { EmbeddingUpgradeHost } from '@/components/embedder/embedding-upgrade-host'
import { SwapResumeHost } from '@/components/embedder/swap-resume-host'
import { RailViewportWatcher } from '@/components/reader/rail/rail-viewport-watcher'
import { SettingsRecoveryScreen } from '@/components/shells/settings-recovery-screen'
import { CrashRecoveryModalHost } from '@/components/story/crash-recovery-modal-host'
import { registerKeyRepeatGuard } from '@/components/ui/key-repeat-guard'
import { ABOVE_SHEETS_PORTAL_HOST } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/toast'
import '@/global.css'
import { useMemoryRunOutcomes } from '@/hooks/use-memory-run-outcomes'
import { useMouseHistoryButtons } from '@/hooks/use-mouse-history-buttons'
import { registerRejectionHandler, useBootstrap } from '@/lib/boot'
import { queryClient } from '@/lib/cache'
import { DrizzleStudioDevTools, db, ensureAppSettingsSingleton, useDbMigrations } from '@/lib/db'
import { DensityProvider } from '@/lib/density'
import { i18n } from '@/lib/i18n'
import '@/lib/polyfills'
import { appSettingsStore } from '@/lib/stores'
import { ThemeProvider, useReaderFontScaleRoot } from '@/lib/themes'

// `KeyboardProvider` on its own is inert on Android: the library only switches
// the window into its managed resize mode when a consumer hook asks for it, and
// nothing else here calls one. Under `edgeToEdgeEnabled` the OS ignores the
// manifest's own adjustResize, so without this claim the keyboard metrics every
// avoiding surface reads are never usable. Claiming it does not make the window
// shrink — gorhom still compensates itself. See
// lessons-learned/keyboard-resize-mode-must-be-claimed.md.
function AndroidResizeMode() {
  useResizeMode()
  return null
}

function MemoryRunToasts() {
  useMemoryRunOutcomes()
  return null
}

// Its own component so the store hooks render only in the hydrated branch, never after
// RootLayout's early returns.
function AppearanceProviders({ children }: { children: ReactNode }): ReactElement {
  const themeId = appSettingsStore.useAppSettings((s) => s.appearance.themeId)
  const accentOverride = appSettingsStore.useAppSettings((s) => s.appearance.accentOverride)
  const density = appSettingsStore.useAppSettings((s) => s.appearance.density)
  const readerFontScale = appSettingsStore.useAppSettings((s) => s.appearance.readerFontScale)
  useReaderFontScaleRoot(readerFontScale)
  return (
    <ThemeProvider themeId={themeId} accentOverride={accentOverride ?? null}>
      <DensityProvider setting={density}>{children}</DensityProvider>
    </ThemeProvider>
  )
}

export default function RootLayout() {
  const { success, error } = useDbMigrations()
  const { phase, resetSettings } = useBootstrap(success)

  // ALWAYS_RECORDED kinds bypass the diagnostics gate, so this doesn't depend
  // on app_settings being hydrated and can run before migrations finish.
  useEffect(() => registerRejectionHandler(), [])
  useEffect(() => registerKeyRepeatGuard(), [])
  useMouseHistoryButtons()

  // Seed the app_settings singleton (idempotent) once migrations are applied.
  useEffect(() => {
    if (success) void ensureAppSettingsSingleton(db)
  }, [success])

  if (error) throw error
  if (!success || phase === 'loading') return null

  // Corrupt app_settings: halt pre-Router. Wrapped only in the providers the
  // recovery surface needs (theme tokens + layout); copy uses the import-time
  // i18n instance, no I18nextProvider required.
  if (phase === 'config-corrupt') {
    return (
      // eslint-disable-next-line react-native/no-inline-styles -- GestureHandlerRootView isn't NativeWind-wrapped; documented full-screen root pattern.
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <ThemeProvider>
            <DensityProvider>
              <SettingsRecoveryScreen onReset={resetSettings} />
            </DensityProvider>
          </ThemeProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    )
  }

  return (
    <QueryClientProvider client={queryClient}>
      {/* eslint-disable-next-line react-native/no-inline-styles -- GestureHandlerRootView isn't NativeWind-wrapped; documented full-screen root pattern. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <KeyboardProvider>
            <AndroidResizeMode />
            <AppearanceProviders>
              <I18nextProvider i18n={i18n}>
                <BottomSheetModalProvider>
                  <RailViewportWatcher />
                  <Stack screenOptions={{ headerShown: false }} />
                  <CrashRecoveryModalHost />
                  <SwapResumeHost />
                  <EmbeddingUpgradeHost />
                  <Toaster />
                  <MemoryRunToasts />
                  <ChapterOverlaysHost />
                  <PortalHost />
                  <DrizzleStudioDevTools />
                </BottomSheetModalProvider>
                {/* gorhom mounts its sheets after its children, so this host comes after it. */}
                <PortalHost name={ABOVE_SHEETS_PORTAL_HOST} />
              </I18nextProvider>
            </AppearanceProviders>
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </QueryClientProvider>
  )
}
