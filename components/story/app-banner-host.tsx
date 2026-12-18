import { useRouter } from 'expo-router'
import type { ReactElement } from 'react'

import { Banner } from '@/components/ui/banner'

import { useAppBanner } from './use-app-banner'

/** The story list's one app-level banner, in banners.md's priority; pushes its CTA's settings link. */
export function AppBannerHost(): ReactElement | null {
  const router = useRouter()
  const banner = useAppBanner()
  if (banner === null) return null
  return (
    <Banner
      message={banner.message}
      ctaLabel={banner.ctaLabel}
      onCta={() => router.push(banner.href)}
    />
  )
}
