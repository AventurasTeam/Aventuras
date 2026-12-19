import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'

import { useInstalledModels } from '@/hooks/use-installed-models'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { bannerEmbedderGate, resolveAppBanner, type AppBanner, type BannerApp } from './app-banner'

export type AppBannerView = { message: string; ctaLabel: string; href: AppBanner['href'] }

function viewOf(banner: AppBanner): AppBannerView {
  switch (banner.kind) {
    case 'no-providers':
      return {
        message: t('landing:banner.aiNotConfigured'),
        ctaLabel: t('landing:banner.setUpProvider'),
        href: banner.href,
      }
    case 'no-embedder':
      return {
        message: t('landing:banner.memoryNotConfigured'),
        ctaLabel: t('landing:banner.openSettings'),
        href: banner.href,
      }
    case 'profile-errors':
      return {
        message: t('landing:banner.profileErrors', { count: banner.count }),
        ctaLabel: t('landing:banner.openSettings'),
        href: banner.href,
      }
  }
}

/** The resolved banner with its copy; rescans the installed models on every focus. */
export function useAppBanner(): AppBannerView | null {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const assignments = appSettingsStore.useAppSettings((s) => s.assignments)
  const embeddingModelId = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const embeddingProviderId = appSettingsStore.useAppSettings((s) => s.embeddingProviderId)
  const defaultStorySettings = appSettingsStore.useAppSettings((s) => s.defaultStorySettings)
  const { state: listing, refresh } = useInstalledModels()

  // A model installed in App Settings clears the banner on the way back.
  useFocusEffect(
    useCallback(() => {
      refresh()
    }, [refresh]),
  )

  const app: BannerApp = {
    providers,
    profiles,
    assignments,
    embeddingModelId,
    embeddingProviderId,
    defaultStorySettings,
  }
  const banner = resolveAppBanner(app, bannerEmbedderGate(app, listing))
  return banner === null ? null : viewOf(banner)
}
