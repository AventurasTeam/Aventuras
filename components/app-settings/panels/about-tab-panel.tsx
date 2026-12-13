import Constants from 'expo-constants'
import { type ReactElement } from 'react'
import { Linking, Platform } from 'react-native'

import { AboutSettingsPanel } from '@/components/compounds/about-settings-panel'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'

const OS_NAME_KEYS = ['linux', 'win32', 'darwin', 'android', 'ios', 'web'] as const
type OsNameKey = (typeof OS_NAME_KEYS)[number]

function isOsNameKey(platform: string): platform is OsNameKey {
  return (OS_NAME_KEYS as readonly string[]).includes(platform)
}

// The app packages for three desktop platforms; any other shows as Node names it.
function osName(platform: string): string {
  return isOsNameKey(platform) ? t(`settings:about.osName.${platform}`) : platform
}

function currentOs(): { name: string; version: string | null } {
  const native = Platform.OS === 'web' && typeof window !== 'undefined' ? window.native : undefined
  if (native != null) return { name: osName(native.platform), version: native.osVersion }
  if (Platform.OS === 'android') {
    return { name: osName('android'), version: String(Platform.constants.Release) }
  }
  return { name: osName(Platform.OS), version: null }
}

function openUrl(url: string): void {
  Linking.openURL(url).catch((error: unknown) => {
    logger.error('app.about_link_open_failed', { url, error: messageOf(error) })
  })
}

export function AboutTabPanel(): ReactElement {
  const os = currentOs()
  return (
    <AboutSettingsPanel
      version={Constants.expoConfig?.version ?? t('settings:about.versionUnknown')}
      osName={os.name}
      osVersion={os.version}
      onOpenUrl={openUrl}
    />
  )
}
