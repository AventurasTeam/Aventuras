import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { PortalHost } from '@rn-primitives/portal'
import { QueryClientProvider } from '@tanstack/react-query'
import { getLocales } from 'expo-localization'
import { useNavigationContainerRef, useRouter } from 'expo-router'
import { useEffect, type ReactElement, type ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { Platform } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider, useResizeMode } from 'react-native-keyboard-controller'
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context'

import { settingsWindowEditHref } from '@/components/app-settings/settings-links'
import { ChapterOverlaysHost } from '@/components/chapters/chapter-overlays-host'
import { EmbeddingUpgradeHost } from '@/components/embedder/embedding-upgrade-host'
import { SwapResumeHost } from '@/components/embedder/swap-resume-host'
import { LeadPickerHost } from '@/components/entity/lead-picker-host'
import { GatedStack } from '@/components/onboarding/gated-stack'
import { RailViewportWatcher } from '@/components/reader/rail/rail-viewport-watcher'
import { openSetWindow } from '@/components/reader/set-window'
import { SettingsRecoveryScreen } from '@/components/shells/settings-recovery-screen'
import { CrashRecoveryModalHost } from '@/components/story/crash-recovery-modal-host'
import { registerImeEscapeGuard } from '@/components/ui/ime-escape-guard'
import { registerKeyRepeatGuard } from '@/components/ui/key-repeat-guard'
import { commitPendingText } from '@/components/ui/pending-text'
import { ABOVE_SHEETS_PORTAL_HOST } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/toast'
import '@/global.css'
import { reusesAppSettings } from '@/hooks/story-stack'
import { useMemoryRunOutcomes } from '@/hooks/use-memory-run-outcomes'
import { useMouseHistoryButtons } from '@/hooks/use-mouse-history-buttons'
import { useOpenStoryLifetime } from '@/hooks/use-open-story-lifetime'
import { appStackOf, type StackContainer } from '@/hooks/use-replace-story-stack'
import { clearSharedFiles } from '@/lib/avts'
import {
  registerRejectionHandler,
  setTruncationSetWindowHandler,
  subscribeMainProcessLogs,
  useBootstrap,
} from '@/lib/boot'
import { queryClient } from '@/lib/cache'
import { DrizzleStudioDevTools, useDbMigrations } from '@/lib/db'
import { DensityProvider } from '@/lib/density'
import { HTTP_BODIES_BYTE_CEILING_NATIVE, setHttpBodyByteCeiling } from '@/lib/diagnostics'
import { i18n, resolveOsUiLanguage, UiLanguageRebuildRoot } from '@/lib/i18n'
import '@/lib/polyfills'
import {
  appSettingsStore,
  branchesStore,
  chapterOverlaysStore,
  currentStoryStore,
} from '@/lib/stores'
import { ThemeProvider, useReaderFontScaleRoot } from '@/lib/themes'

// Read here, never in lib/: no module the unit project loads may import expo-localization.
const OS_UI_LANGUAGE = resolveOsUiLanguage(getLocales().map((locale) => locale.languageTag))

// Here, before boot's first captured call: lib/diagnostics and lib/boot can't import react-native.
if (Platform.OS !== 'web') setHttpBodyByteCeiling(HTTP_BODIES_BYTE_CEILING_NATIVE)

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

const PROCEED_AT_ONCE = (proceed: () => void) => proceed()

function reusesStackAppSettings(container: Omit<StackContainer, 'dispatch'>): boolean {
  if (!container.isReady()) return false
  const stack = appStackOf(container.getRootState())
  if (stack == null) return false
  const open = currentStoryStore.getCurrentStory()
  return reusesAppSettings(
    stack.routes,
    stack.index,
    open == null ? null : { ...open, storyBranches: branchesStore.getBranches(open.storyId) },
  )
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
    <ThemeProvider themeId={themeId} accentOverride={accentOverride}>
      <DensityProvider setting={density}>{children}</DensityProvider>
    </ThemeProvider>
  )
}

export default function RootLayout() {
  const { success, error } = useDbMigrations()
  const { phase, resetSettings } = useBootstrap(success, OS_UI_LANGUAGE)
  const router = useRouter()
  const container = useNavigationContainerRef()

  // ALWAYS_RECORDED kinds bypass the diagnostics gate, so this doesn't depend
  // on app_settings being hydrated and can run before migrations finish.
  useEffect(() => registerRejectionHandler(), [])
  useEffect(() => registerKeyRepeatGuard(), [])
  useEffect(() => registerImeEscapeGuard(), [])
  // Not on mount: before the settings load, the gate drops main's buffered records and no key is
  // registered to scrub the always-recorded ones. Keyed on leaving loading: no reset resubscribes.
  const bootLeftLoading = phase !== 'loading'
  useEffect(() => (bootLeftLoading ? subscribeMainProcessLogs() : undefined), [bootLeftLoading])
  // Then too, so a failure is logged under the stored gate.
  useEffect(() => {
    if (bootLeftLoading) clearSharedFiles()
  }, [bootLeftLoading])
  // The truncation toast's `Set window` goes through the focused route's unsaved-edit guard. It
  // settles: the toast calls it with no catch, so a throw would skip the toast's dismiss.
  useEffect(() => {
    setTruncationSetWindowHandler(({ providerId, modelId }) => {
      const surface = chapterOverlaysStore.currentSurface()
      openSetWindow({
        href: () => settingsWindowEditHref(providerId, modelId),
        guard: surface?.guard ?? PROCEED_AT_ONCE,
        open: (href) => {
          if (surface != null && reusesStackAppSettings(container)) surface.navigate(href)
          else router.push(href)
        },
        fields: { providerId, modelId },
      })
    })
    return () => setTruncationSetWindowHandler(null)
  }, [router, container])
  useMouseHistoryButtons()
  useOpenStoryLifetime()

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
      <GestureHandlerRootView style={{ flex: 1 }} onTouchStart={commitPendingText}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <KeyboardProvider>
            <AndroidResizeMode />
            <AppearanceProviders>
              {/* A language rebuild remounts everything inside; what must survive one mounts above. */}
              <UiLanguageRebuildRoot>
                <I18nextProvider i18n={i18n}>
                  <BottomSheetModalProvider>
                    <RailViewportWatcher />
                    <GatedStack />
                    <CrashRecoveryModalHost />
                    <SwapResumeHost />
                    <EmbeddingUpgradeHost />
                    <Toaster />
                    <MemoryRunToasts />
                    <ChapterOverlaysHost />
                    <LeadPickerHost />
                    <PortalHost />
                    <DrizzleStudioDevTools />
                  </BottomSheetModalProvider>
                  {/* gorhom mounts its sheets after its children, so this host comes after it. */}
                  <PortalHost name={ABOVE_SHEETS_PORTAL_HOST} />
                </I18nextProvider>
              </UiLanguageRebuildRoot>
            </AppearanceProviders>
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </QueryClientProvider>
  )
}
